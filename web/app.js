import { decodeAnswer, recoverAnswer } from '/shared/chat-view.js'
import { gameplayViews, frameBoards, turnActions } from '/gameplay-view.js'
// Agent Tavern web UI. Plain DOM, no build step.
import { chatText, markdownHtml, pictureHtml, regexTrust, takePictures, blockShown, displayOf, fillFrameSlots, frameSlot, frameText, htmlFrame, listenForFrameHeights, perf, perfHeaders, perfReport, slotText, readableText, nameMacros, segments, streamingText, useBlockWords, usesStatusPlaceholder, withoutOwnStatus, useGameMarks } from '/render.js'
import { choiceList, statusBar, timeBox } from '/status.js'
import { cardRows, orderedGroups, recentStamp } from '/shared/card-sorting.js'
import { renderCardList } from '/cards-view.js'
import { createNavigation, createViewOrder } from '/navigation.js'
import { BASIC_ID, DIRECT_CARD, VN_ID, builtinBase, builtinKey, builtinOptions, cleanBuiltinOptions, isBuiltinCopy, choiceLetter, choicesByName, choicesOf, isBuiltinPreset, otherChoices, firstFrameFloor, quietMentions, timeBoxOf, foldReasoning, openReasoning, reasoningRegex, reasoningSpans } from '/shared/basic.js'
import { autoStatusSpec, withNewcomers } from '/shared/status.js'
import { SHARED_STATES_HEADER, getPath, hasUpdateBlock, splitPath, unshareStates, writablePath } from '/shared/vars.js'
import { pluginRunnable } from '/shared/plugin-state.js'
import { ABILITIES, ABILITY_TABLE, abilityWords, wordsOf } from '/shared/abilities.js'
import { apiLines } from '/shared/api-lines.js'
import { API_VERSION } from '/shared/plugin-api.js'
import { createChatEvents } from '/shared/frame-events.js'
import { KIT } from '/shared/kit-links.js'
import { cleanNotice, hearsNotice } from '/shared/plugin-notices.js'
import { fileKind, IMPORTED_HERE, notHere } from '/shared/file-kind.js'
import { basicField, fieldsOf } from '/basic-options.js'
import { askPage, notePress, takePress, setExtensionsHear, setOverlaysHear, setWritingNow, tellFrames, tellNotice, tellStream, broadcastEventWhere, allowLibraries, broadcastBusy, broadcastChat, broadcastChatVars, broadcastEvent, broadcastInput, cardAudio, broadcastNames, broadcastRelay, broadcastSheet, broadcastSim, broadcastState, stopAudioOf, floorsWithState, forgetScriptVariables, frameListens, frameStorageRoom, installFrameBridge, moveOldFrameStorage, storedFrameStorage, storedVariables, pressedFor } from '/compat.js'
import { forgetFrameData } from '/frame-idb.js'
import { initFrameUi } from '/frame-ui.js'
import { initInterop } from '/plugin-interop.js'
import { initSlashCommands } from '/slash-commands.js'
import { initSlashList } from '/slash-list.js'
import { TYPED_COMMANDS } from '/shared/slash-names.js'
import { API_NEEDS, LIBRARY_WRITES, SLASH_NEEDS, TAVERN_EVENTS, frameNeed, mayRunOnPage } from '/shared/th-api.js'
import { floorsIn, floorsOf, hiddenRuns, roundsOf } from '/shared/hide-floors.js'
import { renderUsage } from '/usage.js'
import { initPresets, presetCompatibilityNote } from '/presets.js'
import { initProviders } from '/providers.js'
import { showPlanNote } from '/chatgpt.js'
import { initMedia } from '/media.js'
import { initHistory } from '/history.js'
import { roundsToAdd, transcriptWindow } from '/history-window.js'
import { ACTION_ICONS, createMenu, MENU_ICONS, whoLine } from '/menu.js'
import { initForgeWatch } from '/forge-watch.js'
import { initUpdate } from '/update.js'
import { initWorkshop } from '/workshop.js'
import { initWhatsNew } from '/whatsnew.js'
import { connectionList, showPrivacyNotice } from '/privacy.js'
import { NEW_INK, currentReading, initTheme, pageZoom, zoomedQuery } from '/theme.js'
import { createReveal } from '/stream-reveal.js'
import { turnFrames } from '/turn-stream.js'
import { createDisplayQueue } from '/display-queue.js'
import { byGroup, findSettings, markPlace, markWords, markedParts, pageItems, snippetOf } from '/settings-search.js'
import { initRegex, rebuildTrustMarks, unreviewedTrustQuestion } from '/regex.js'
import { countText, initBooks, matchesTerms, searchBox, searchTerms } from '/books.js'
import { initTalkDialog } from '/talk-dialog.js'
import { REFERENCE_FILES, referenceBody, referenceChips } from '/talk.js'
import { initDrawChoice } from '/draw-choice.js'
import { initCardPermissions } from '/card-permissions.js'
import { createRequestScripts } from '/request-scripts.js'
import { initFrameApi } from '/frame-api.js'
import { cleanEntry, createFramePermissions, decideEntry, entryDecision } from '/shared/frame-permissions.js'
import { currentLook, hoverPlay, isVideoCg, playCg, videoThumb } from '/game-look.js'
import { initVn } from '/vn.js'
import { initNovelVn } from '/novel-vn.js'
import { initCardArt } from '/card-art.js'
import { bubbleAt, bubbleHtml, bubblesIn, paintFaces, readingBubbles, withBubbles } from '/group-chat.js'
import { coverPage } from '/cover.js'
import { crisp } from '/crisp.js'
import { initChatPictures, turnPictures } from '/chat-pictures.js'
import { pickedOpening } from '/shared/cover.js'
import { itemPictureOf } from '/shared/card-images.js'
import { faceNames, sceneNames } from '/shared/sim/look.js'
import { seasonOfDay } from '/shared/sim/effects.js'
import { FIGHT_GROUP, FOLD_TAG, MOMENT_GROUP, backdropFor, fightCgsFor, heldGroup, holdCgFor, markSpeakers, matchScene, momentGroup, plainValue, saidSex } from '/shared/vn.js'
import { stylesOn } from '/shared/art-styles.js'
import { PLACEMENT, chatScriptList, depthWindow, scriptsInFile } from '/shared/regex.js'
import { lang, locale, t, zh } from '/i18n.js'
import { catalog, loadCatalog, watchModels } from '/model-catalog.js'
import { pickLanguage } from '/shared/i18n.js'
import { MANUAL_PLACE, settingsPlace } from '/shared/manual.js'
import { startSteps } from '/start.js'
import { connectManual, fixLink, guideMark } from '/manual-links.js'

const $ = id => document.getElementById(id)
const EMPTY = $('empty')
// What the empty page says, kept for when 直连对话 has said its own.
const EMPTY_WORDS = [EMPTY.querySelector('.empty-title').textContent, EMPTY.querySelector('.muted').textContent]

// The subscription's parts of the page (/subscription.js), where the server has the subscription.
let subscriptionPage = null

const ui = {
  // 工坊: the cards installed from it, by card id → { id, status, revoked } (web/workshop.js onListed).
  workshopCards: new Map(),
  // 工坊: cards imported by hand that are, unchanged, a version it reviewed: card id → { id, name, version }.
  workshopSame: new Map(),
  cards: [],
  directFiles: [], // 直连对话: what goes with the next message, as the server read it
  directReading: '', // which of them is open
  directTipClosed: false, // 目前还没有角色卡 closed for this chat
  archiveOpen: false, // the card list's 已归档 section, folded until opened
  books: [],
  chats: [],
  cardId: null,
  chat: null,
  // A done was received but even the read-back failed. Never continue
  // from this pre-save tip, or offer to send the committed draft again.
  turnNeedsRefresh: false,
  settings: null,
  globalRegex: [], // 正则 → 全局: run before every chat's preset and card scripts
  globalScripts: null, // 酒馆助手脚本 → 全局脚本 (server/global-scripts.mjs): { helperList, helperReadAt, scriptPermissions }
  regexSets: [], // 正则集: run after the card's own scripts in the chats of the cards ticked for them
  blockWords: [], // 屏蔽词: taken out of what is sent and shown (web/shared/blockwords.js)
  persona: null, // the default persona (你的角色), for names before a chat is open
  personas: null, // 你的角色 and 文风 as lists (web/shared/personas.js), loaded with the settings
  styles: null,
  // Work in progress per chat: chatId → { kind: 'turn'|'compact'|'server', text, note, echo }.
  // A turn keeps streaming when you switch chats; switching back redraws it.
  // A change tells the card frames whether a reply is being written (busyChanged: Tavern Helper's isGenerating).
  busy: new (class extends Map {
    set(key, value) {
      super.set(key, value)
      busyChanged()
      return this
    }
    delete(key) {
      const had = super.delete(key)
      busyChanged()
      return had
    }
  })(),
  /** The open chat is busy (input, swipes and the like wait). Other chats are unaffected. */
  get generating() {
    return Boolean(this.chat && this.busy.has(this.chat.id))
  },
  branchFrom: null, // { parentId, label } — send from this node instead of the tip
  cardDetails: new Map(), // cardId → card detail incl. regexScriptList
  presetDetails: new Map(), // presetId → preset detail incl. regexScriptList
  get models() { return catalog.choices },
  get defaultModel() { return catalog.defaultModel },
  get reasoning() { return catalog.reasoning },
  usageDays: 7,
  rateLimit: null,
}

// ─── Models ─────────────────────────────────────────────────────────────
const labelOf = id => ui.models.find(m => id && (m.id === id || String(id).startsWith(`${m.id}-`)))?.label ?? id ?? '—'
const MANAGE_PROVIDERS = '__providers'
// How far under the top of the transcript a reply starts, read from its first line.
const REPLY_MARGIN = 8

function modelOption(m, selected) {
  return el('option', { value: m.id, selected: selected === m.id, title: m.note || undefined, text: m.extraCredits ? t`${m.label}（需额外用量额度）` : m.label })
}

/** Options grouped by source (one group per provider). */
function modelOptions(selected) {
  const groups = new Map()
  for (const m of ui.models) {
    const group = m.group ?? t`其他`
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(modelOption(m, selected))
  }
  return [...groups].map(([label, options]) => el('optgroup', { label }, options))
}

async function loadModels(fresh = false) {
  try {
    await loadCatalog(api, fresh)
  } catch (error) {
    toast(error.message, 8000, { action: { text: t`重试`, run: () => loadModels(true) } })
  }
}

function refreshModelControls() {
  renderModelSelect()
  // 接上模型 ticked as soon as there is one.
  if (EMPTY.isConnected || $('transcript').querySelector('.start')) showEmpty()
  renderSearchButton()
  const form = $('settings-form')
  if ($('settings-dialog').open) {
    const selected = form.model.value
    const keep = selected && selected !== ui.settings?.model ? selected : ui.defaultModel
    form.model.replaceChildren(...settingsModelOptions(keep))
    form.memoryModel.replaceChildren(...memoryModelOptions(form.memoryModel.value || 'helper'))
    settingsMenu?.refresh()
  }
  const memory = $('memory-model')
  if (memory.value) memory.replaceChildren(...memoryModelOptions(memory.value))
}

function settingsModelOptions(selected) {
  const options = modelOptions(selected)
  if (selected && !ui.models.some(m => m.id === selected)) {
    options.unshift(el('option', { value: selected, selected: true, disabled: true, text: t`${selected}（不可用）` }))
  }
  return options
}

function renderModelSelect() {
  const select = $('chat-model')
  const chat = ui.chat
  select.hidden = !chat
  if (select.hidden) return
  const known = ui.models.some(m => m.id === ui.defaultModel)
  select.replaceChildren(...[
    el('option', { value: '', selected: !chat.model, text: known ? t`默认（${labelOf(ui.defaultModel)}）` : t`默认（未选，去设置里选一个）` }),
    ...modelOptions(chat.model),
    // A chat model that is gone (provider deleted, subscription off) still shows as selected.
    chat.model && !ui.models.some(m => m.id === chat.model) ? el('option', { value: chat.model, selected: true, disabled: true, text: t`${chat.model}（不可用）` }) : null,
    el('option', { value: MANAGE_PROVIDERS, text: t`管理模型供应商…` }),
  ].filter(Boolean))
  select.disabled = ui.generating
  renderThinkingSelect()
  fadePills()
}

/** On a phone, and in 琉璃, the pills scroll sideways in their row: it fades at an edge while there are more that way. */
function fadePills() {
  requestAnimationFrame(() => {
    const row = document.querySelector('.topbar-pills')
    row?.classList.toggle('more', row.scrollWidth - row.scrollLeft - row.clientWidth > 4)
    row?.classList.toggle('less', row.scrollLeft > 4)
  })
}

// ─── 全屏 on a phone: the top bar tucked away above the window, more of the story in view ───────────
// The tab hanging under the bar pulls it down over the text and back; a tap anywhere else tucks it away again. The
// 全屏 button in the bar turns it on and off, remembered on this device.
const BAR_KEY = 'cicatavern.barTucked'
function tuckBar(on) {
  const stage = document.querySelector('.stage')
  stage.classList.toggle('bar-tucked', on)
  pullBar(false)
  const button = $('topbar-full')
  button.setAttribute('aria-pressed', String(on))
  button.title = on ? t`退出全屏：顶栏回到原处` : t`全屏：收起顶栏，正文多占一些地方；点上面的小箭头再拉出来`
  button.setAttribute('aria-label', on ? t`退出全屏` : t`全屏`)
  try {
    localStorage.setItem(BAR_KEY, on ? '1' : '0')
  } catch {
    // Not remembered: this visit only.
  }
}
function pullBar(out) {
  document.querySelector('.stage').classList.toggle('bar-out', out)
  const tab = $('topbar-pull')
  tab.setAttribute('aria-expanded', String(out))
  tab.title = out ? t`收起顶栏` : t`拉出顶栏`
  tab.setAttribute('aria-label', tab.title)
}
function initBar() {
  let tucked = false
  try {
    tucked = localStorage.getItem(BAR_KEY) === '1'
  } catch {
    // As the page starts: the bar in place.
  }
  if (tucked) tuckBar(true)
  $('topbar-full').addEventListener('click', () => tuckBar(!document.querySelector('.stage').classList.contains('bar-tucked')))
  $('topbar-pull').addEventListener('click', () => pullBar(!document.querySelector('.stage').classList.contains('bar-out')))
  document.addEventListener('pointerdown', event => {
    if (document.querySelector('.stage.bar-out') && !event.target.closest?.('.topbar')) pullBar(false)
  }, true)
  const row = document.querySelector('.topbar-pills')
  row.addEventListener('scroll', fadePills, { passive: true })
  addEventListener('resize', fadePills)
  initPillOrder(row)
}

// ─── The top bar's pills in the player's order ───
// Right-click the row (a long press on a phone) and the pills can be dragged; 完成, Esc or a click elsewhere keeps the
// order (this device's). Alt + ← / → moves the pill in focus. Pills the page shows later take their place in it too.
const PILL_ORDER_KEY = 'cicatavern.pillOrder'
const LONG_PRESS = 500

function initPillOrder(row) {
  const defaults = [...row.children].map(pill => pill.id)
  const pills = () => [...row.children].filter(pill => pill.id && pill.id !== 'pill-order-done')
  const save = () => {
    try {
      localStorage.setItem(PILL_ORDER_KEY, JSON.stringify(pills().map(pill => pill.id)))
    } catch {
      // Not remembered: this visit only.
    }
  }
  const arrange = ids => {
    const rank = id => (ids.includes(id) ? ids.indexOf(id) : ids.length + defaults.indexOf(id))
    for (const pill of pills().sort((a, b) => rank(a.id) - rank(b.id))) row.appendChild(pill)
  }
  try {
    const saved = JSON.parse(localStorage.getItem(PILL_ORDER_KEY))
    if (Array.isArray(saved)) arrange(saved.filter(id => typeof id === 'string'))
  } catch {
    // The order as the page has it.
  }

  let ordering = false
  let dragged = null
  // The pill held: where in it the finger took it (dx), the pointer holding it.
  let grab = null
  let swallowClick = false
  const done = el('button', { type: 'button', class: 'pill pill-order-done', id: 'pill-order-done', text: t`完成`, title: t`保存这个顺序` })
  const shown = () => pills().filter(pill => !pill.hidden && pill.getClientRects().length)
  const pillAt = x => shown().find(pill => {
    const box = pill.getBoundingClientRect()
    return x >= box.left && x <= box.right
  })
  const inRow = (x, y) => shown().some(pill => {
    const box = pill.getBoundingClientRect()
    return y >= box.top - 6 && y <= box.bottom + 6 && x >= box.left - 6 && x <= box.right + 6
  })
  // Where a pill sits, without the moves drawn over it (the held one's, the others' sliding): its layout box on screen.
  const home = pill => pill.offsetParent.getBoundingClientRect().left + pill.offsetLeft - (row.scrollWidth > row.clientWidth ? row.scrollLeft : 0)
  const leave = () => {
    if (!ordering) return
    drop()
    ordering = false
    row.classList.remove('ordering')
    document.querySelector('.topbar').classList.remove('pills-ordering')
    done.remove()
    save()
  }
  const enter = ({ quiet = false } = {}) => {
    if (ordering) return
    ordering = true
    row.classList.add('ordering')
    document.querySelector('.topbar').classList.add('pills-ordering')
    // Beside the row, not in it: on a phone the row scrolls, and the end of it may be out of sight.
    row.after(done)
    told()
    if (!quiet) toast(t`拖动按钮调整顺序，点「完成」保存；也可以选中一个按 Alt + ← / →`, 5000)
  }
  done.addEventListener('click', leave)

  // ─── Dragging: the pill held goes with the finger; the others slide out of its way ───
  const follow = x => {
    dragged.style.transform = `translateX(${Math.round(x - grab.dx - home(dragged))}px)`
  }
  function take(pill, event) {
    dragged = pill
    grab = { dx: event.clientX - pill.getBoundingClientRect().left, pointerId: event.pointerId }
    pill.classList.add('dragging')
    try {
      bar.setPointerCapture(event.pointerId)
    } catch {
      // A pointer already gone: the drag ends with the next up.
    }
    follow(event.clientX)
  }
  function moveTo(x) {
    // A phone's row scrolls: held near its edge, it scrolls on, so a pill out of sight can be reached.
    const box = row.getBoundingClientRect()
    if (row.scrollWidth > row.clientWidth) {
      if (x < box.left + 36) row.scrollLeft -= 10
      else if (x > box.right - 36) row.scrollLeft += 10
    }
    const others = shown().filter(pill => pill !== dragged)
    // Its middle against theirs, where they sit (not where they are sliding).
    const middle = x - grab.dx + dragged.offsetWidth / 2
    const before = others.find(pill => middle < home(pill) + pill.offsetWidth / 2) ?? null
    const list = shown()
    const next = list[list.indexOf(dragged) + 1] ?? null
    if (before !== next) {
      const from = new Map(others.map(pill => [pill, home(pill)]))
      row.insertBefore(dragged, before ?? others.at(-1)?.nextSibling ?? null)
      for (const pill of others) {
        const by = from.get(pill) - home(pill)
        if (by) pill.animate?.([{ transform: `translateX(${by}px)` }, { transform: 'none' }], { duration: 160, easing: 'ease-out' })
      }
    }
    follow(x)
  }
  function drop() {
    if (!dragged) return
    const pill = dragged
    const by = pill.style.transform
    pill.style.transform = ''
    pill.classList.remove('dragging')
    if (by) pill.animate?.([{ transform: by }, { transform: 'none' }], { duration: 140, easing: 'ease-out' })
    dragged = null
    grab = null
  }

  row.addEventListener('contextmenu', event => {
    event.preventDefault()
    if (!ordering) enter()
  })
  // A long press on a phone (iOS has no contextmenu for it): the pill under the finger is taken at once, and moved
  // without lifting it; the tap it ends in opens nothing.
  let press = null
  row.addEventListener('pointerdown', event => {
    if (ordering || event.pointerType === 'mouse') return
    const start = { x: event.clientX, y: event.clientY }
    const pill = event.target.closest?.('.topbar-pills > [id]')
    clearTimeout(press?.timer)
    press = {
      start,
      timer: setTimeout(() => {
        press = null
        swallowClick = true
        enter({ quiet: true })
        if (pill && pill !== done) {
          take(pill, event)
          navigator.vibrate?.(15)
        }
      }, LONG_PRESS),
    }
  })
  const cancelPress = event => {
    if (!press) return
    if (event.type === 'pointermove' && Math.hypot(event.clientX - press.start.x, event.clientY - press.start.y) < 10) return
    clearTimeout(press.timer)
    press = null
  }
  for (const type of ['pointermove', 'pointerup', 'pointercancel']) row.addEventListener(type, cancelPress)
  // While a pill is held the row does not scroll under the finger (it scrolls by itself near its edges).
  row.addEventListener('touchmove', event => {
    if (dragged && event.cancelable) event.preventDefault()
  }, { passive: false })
  row.addEventListener('click', event => {
    if (!swallowClick) return
    swallowClick = false
    event.preventDefault()
    event.stopPropagation()
  }, true)

  // While ordering the pills take no pointer (CSS), so the press lands on the bar: it is found by where it is.
  const bar = document.querySelector('.topbar')
  bar.addEventListener('pointerdown', event => {
    if (!ordering || dragged) return
    if (event.target.closest('#pill-order-done')) return
    const pill = inRow(event.clientX, event.clientY) ? pillAt(event.clientX) : null
    if (!pill) return
    event.preventDefault()
    take(pill, event)
  })
  bar.addEventListener('pointermove', event => {
    if (!ordering || !dragged || event.pointerId !== grab.pointerId) return
    moveTo(event.clientX)
  })
  const release = event => {
    if (grab && event.pointerId !== grab.pointerId) return
    drop()
  }
  bar.addEventListener('pointerup', release)
  bar.addEventListener('pointercancel', release)
  // The held pill's own pointer (a long press's) lands on it, not on the bar: let go there too.
  row.addEventListener('pointerup', release)
  row.addEventListener('pointercancel', release)
  // A press outside the row, or Esc, ends it; so does leaving the chat.
  document.addEventListener('pointerdown', event => {
    if (ordering && !dragged && !inRow(event.clientX, event.clientY) && !event.target.closest?.('#pill-order-done')) leave()
  }, true)

  // Told once on each device that the row can be put in order: a while after the first chat with it is open.
  const TOLD_KEY = 'cicatavern.pillOrderTold'
  function told() {
    try {
      localStorage.setItem(TOLD_KEY, '1')
    } catch {
      // Told again next time.
    }
  }
  setTimeout(function tell() {
    try {
      if (localStorage.getItem(TOLD_KEY)) return
    } catch {
      return
    }
    if (!shown().length) return void setTimeout(tell, 30_000)
    told()
    const how = matchMedia('(pointer: coarse)').matches ? t`长按` : t`右键`
    toast(t`顶栏的这排按钮可以调顺序：${how}其中一个，拖到想要的位置。`, 9000, { action: { text: t`现在排`, run: () => enter() } })
  }, 20_000)
  document.addEventListener('keydown', event => {
    if (ordering && event.key === 'Escape') leave()
  })
  row.addEventListener('keydown', event => {
    if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
    const pill = event.target.closest('.topbar-pills > [id]')
    if (!pill || pill === done) return
    event.preventDefault()
    const list = shown()
    const at = list.indexOf(pill)
    const next = list[at + (event.key === 'ArrowLeft' ? -1 : 1)]
    if (!next) return
    row.insertBefore(pill, event.key === 'ArrowLeft' ? next : next.nextSibling)
    pill.focus()
    save()
  })
}

/**
 * The chat's own 思考 beside its model: 默认 follows the provider (思考: 关闭) and 设置 → 模型, and says what that comes
 * to for this model; 关 or an effort holds for this chat's replies from the next one, over both.
 */
function renderThinkingSelect() {
  const select = $('chat-thinking')
  const chat = ui.chat
  const model = chat && ui.models.find(m => m.id === (chat.model || ui.defaultModel))
  // Haiku 4.5 takes none of it: nothing to pick.
  select.hidden = !model || Boolean(model.subscription) || Boolean(model.noThinking)
  if (select.hidden) return
  const { thinking, effort } = ui.reasoning ?? {}
  // As providers.mjs sends it: Claude by 设置's 思考 (a provider's 关闭 does not reach it), the rest by the provider's 关闭.
  const off = !model.alwaysThinks && (model.claude ? thinking !== 'adaptive' : Boolean(model.thinkingOff))
  // The effort it comes to, and from where: the chat's preset's 努力程度 over the settings' (engine.mjs generateApi).
  const presetEffort = ui.presetDetails.get(chat.presetId)?.effort || ''
  const follows = off ? t`关` : presetEffort ? t`预设：${presetEffort}` : t`设置：${effort || 'low'}`
  const choices = [
    ['', t`思考：默认（${follows}）`],
    ['off', model.alwaysThinks ? t`思考：关（这个模型关不掉）` : t`思考：关`],
    ...['low', 'medium', 'high', 'xhigh', 'max'].map(level => [level, t`思考：${level}`]),
  ]
  select.replaceChildren(...choices.map(([value, text]) => el('option', { value, text, selected: (chat.thinking ?? '') === value })))
}

const changeChatThinking = guard(async () => {
  const chat = ui.chat
  const thinking = $('chat-thinking').value
  const view = await api(`/api/chats/${chat.id}`, { method: 'PUT', body: { thinking } })
  if (ui.chat?.id !== chat.id) return
  ui.chat = { ...ui.chat, thinking: view.thinking, updatedAt: view.updatedAt }
  viewOrder.touch()
  renderThinkingSelect()
})

const changeChatModel = guard(async () => {
  const model = $('chat-model').value
  if (model === MANAGE_PROVIDERS) {
    renderModelSelect()
    providersUi.open()
    return
  }
  const chosen = ui.models.find(m => m.id === model)
  if (subscriptionPage && !subscriptionPage.confirmModel(chosen)) {
    renderModelSelect()
    return
  }
  // The chat it was picked in: another may be open by the time compacting is done.
  const chat = ui.chat
  if (chat.compactable >= SUGGEST_COMPACT && model !== (chat.model ?? '')) {
    const choice = await askSwitch(chat.compactable)
    const go = choice === 'switch' || (choice === 'compact' && (await runCompaction()))
    if (!go) {
      renderModelSelect()
      return
    }
  }
  const view = await api(`/api/chats/${chat.id}`, { method: 'PUT', body: { model } })
  if (ui.chat?.id !== chat.id) return toast(t`「${chat.title}」改用 ${labelOf(view.model || ui.defaultModel)}。`)
  ui.chat = { ...ui.chat, model: view.model, updatedAt: view.updatedAt }
  viewOrder.touch()
  renderModelSelect()
  renderSearchButton()
  toast(t`这个对话改用 ${labelOf(view.model || ui.defaultModel)}。缓存按模型区分，下一轮会重新写入一次缓存。`)
})

// ─── Usage dashboard ────────────────────────────────────────────────────
const loadUsage = guard(async () => {
  const [data, status] = await Promise.all([api(`/api/usage?days=${ui.usageDays}`), api('/api/status').catch(() => null)])
  if (status?.rateLimit) ui.rateLimit = status.rateLimit
  renderUsage($('usage-body'), data, ui.rateLimit, labelOf, { subscription: ui.features?.subscription !== false })
})

function openUsage() {
  for (const b of $('usage-range').querySelectorAll('button')) b.setAttribute('aria-pressed', String(Number(b.dataset.days) === ui.usageDays))
  $('usage-dialog').showModal()
  loadUsage()
}

// ─── API ────────────────────────────────────────────────────────────────
const viewOrder = createViewOrder()

// CicaTavern.events (shared/frame-events.js): what the open chat became since the frames were last told, whoever
// changed it. Asked after each view shown, and as a turn begins and is over.
const chatEvents = createChatEvents((kind, detail) => {
  if (kind === 'generation.end') tellStream(null)
  tellFrames(kind, detail)
})
setWritingNow(() => (isWriting() ? { chatId: ui.chat.id, resumed: true } : null))
// The turns whose stream is over and whose reply is not shown yet: still being written, to the frames.
const turnsClosing = new Set()
const isWriting = () => Boolean(ui.chat) && (['turn', 'server'].includes(ui.busy.get(ui.chat.id)?.kind) || turnsClosing.has(ui.chat.id))
const lookAtChat = () => {
  chatEvents.look({ chat: ui.chat, writing: isWriting() })
  tellReplyDue()
}

// The turn this page sent and has not heard the end of (its connection went: a phone locked): { chatId, view: the chat as
// it was sent from, known: its messages' ids }. Its reply is told to the frames once, from the first view read after it is
// over, with the page in front. A turn another device sent is never due here: the page that sent it tells its own frames.
let replyDue = null
function tellReplyDue() {
  if (!replyDue) return
  const chat = ui.chat
  if (chat?.id !== replyDue.chatId) return void (replyDue = null)
  if (chat === replyDue.view || chat.running || isWriting() || visibleGeneration || document.hidden) return
  const { known } = replyDue
  replyDue = null
  const received = chat.path.findIndex(node => node.role === 'assistant' && !known.has(node.id))
  if (received >= 0) tellReceived(received)
}
function tellReceived(at) {
  broadcastEvent(TAVERN_EVENTS.MESSAGE_RECEIVED, at, 'normal')
  broadcastEvent(TAVERN_EVENTS.CHARACTER_MESSAGE_RENDERED, at)
}

// A committed POST must not be retried because the view in its response was
// unreadable. Re-read just the view and keep the original operation's ticket.
const viewFailure = () => new Error(t`对话内容没能刷新，请重新打开对话确认结果，不要重复发送。`)
async function receiveView(answer, ticket) {
  try {
    return decodeAnswer(answer)
  } catch {
    return recoverAnswer(answer, ticket?.creates ? null : ticket?.id, async id => {
      // No capability header. Restore the projection requested, not what
      // happens to remain in a corrupt response.
      const response = await fetch('/api/chats/' + id + (ticket?.key === 'open' ? '?frameInfo=1' : ''))
      return response.ok ? response.json() : null
    }).catch(() => { throw viewFailure() })
  }
}
async function api(path, { method = 'GET', body } = {}) {
  const ticket = viewOrder.begin(path, method, ui.chat)
  const timing = perf.start('fetch')
  const res = await fetch(path, {
    method,
    // A chat view's states each once (web/shared/vars.js shareStates), put back here for everything that reads it.
    headers: { ...(method === 'GET' ? {} : { 'content-type': 'application/json', 'x-agent-tavern': '1' }), [SHARED_STATES_HEADER]: '2', ...perfHeaders() },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const encoded = res.headers.get(SHARED_STATES_HEADER) === '2'
  const payload = encoded ? await res.json().catch(() => { throw viewFailure() }) : await res.json().catch(() => ({}))
  const data = encoded ? await receiveView(payload, ticket) : unshareStates(payload)
  if (perf.on) {
    timing()
    const report = res.headers.get('x-perf-trace')
    if (report) try { perf.server(path, JSON.parse(decodeURIComponent(report))) } catch {}
  }
  if (!res.ok) throw Object.assign(new Error(data.error || t`请求失败（${res.status}）`), { status: res.status, syncFailure: data.syncFailure, contextFull: data.contextFull === true, needsChoice: data.needsChoice === true, needsConfirm: data.needsConfirm === true, more: data.more ?? null, modsOnly: data.modsOnly === true, needsAdult: data.needsAdult === true, cancelled: data.cancelled === true, ...(Array.isArray(data.conflicts) ? { conflicts: data.conflicts } : {}), ...(data.withdrawn ? { withdrawn: String(data.withdrawn) } : {}), ...(typeof data.code === 'string' ? { code: data.code } : {}) })
  viewOrder.tag(ticket, data)
  viewOrder.tag(ticket, data?.chat)
  return data
}

/** POST that answers with server-sent events; calls onEvent per event. */
async function stream(path, body, onEvent) {
  const ticket = viewOrder.begin(path, 'POST', ui.chat)
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-agent-tavern': '1', [SHARED_STATES_HEADER]: '2', ...perfHeaders() },
    body: JSON.stringify(body),
  })
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}))
    throw Object.assign(new Error(data.error || t`请求失败（${res.status}）`), { status: res.status })
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let completed = false
  const feed = turnFrames()
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      for (let event of feed(value)) {
        if (event.type === 'done') {
          completed = true
          try {
            if (event.sharedStates === 2) {
              event = await receiveView(event, ticket)
              delete event.sharedStates
            } else unshareStates(event)
            if (event.chat?.id !== ticket.id || !Array.isArray(event.chat.path)) throw viewFailure()
          } catch (error) {
            // A done confirms the write even if the new view cannot be shown.
            throw Object.assign(error, { savedTurn: true, nodeId: event.nodeId, warnings: event.warnings })
          }
          viewOrder.tag(ticket, event.chat)
        }
        onEvent(event)
        if (completed) return // done is terminal; diagnostics and HTTP close may lag or be lost
      }
    }
  } finally {
    if (completed) void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

// The toast is a popover: shown again each time, it goes on top of whatever window is open
// (a modal dialog would otherwise cover it until it closes). `log`: an error, with a way to its log.
// A toast is in the top layer, but a dialog opened after it goes above it: shown again on top of that dialog.
// Held here, not looked up: it may sit in a dialog that is then taken out of the page.
const toastBox = $('toast')
// With a modal dialog open, all outside it is inert, the top layer too: the toast showed there but
// its 错误日志 could not be clicked. Inside the dialog it can (and back in the page once none is open).
// An old WebView (Android phones whose system WebView is before Chrome 105) throws on `:modal`: any open dialog there.
const modalDialog = CSS.supports('selector(:modal)') ? 'dialog:modal' : 'dialog[open]'
// The one opened last is on top: only it takes clicks (配图与朗读 over 设置). The page order says nothing of
// which opened when, so they are kept in the order they opened.
let openedDialogs = [...document.querySelectorAll('dialog[open]')]
const topDialog = () => {
  openedDialogs = openedDialogs.filter(dialog => dialog.isConnected && dialog.open)
  for (const dialog of document.querySelectorAll('dialog[open]')) if (!openedDialogs.includes(dialog)) openedDialogs.push(dialog)
  // Not findLast: old WebViews (before Chrome 97) have none.
  return [...openedDialogs].reverse().find(dialog => dialog.matches(modalDialog)) ?? null
}
const toastHost = () => topDialog() ?? document.body
new MutationObserver(records => {
  for (const { target } of records) {
    if (target.localName !== 'dialog' || !target.open) continue
    openedDialogs = [...openedDialogs.filter(dialog => dialog !== target), target]
  }
  const box = toastBox
  if (!box?.showPopover || box.hidden) return
  // Its dialog closed or went away while it showed: on to the page (or the dialog under it), still showing.
  const moved = box.parentElement !== toastHost()
  if (!moved && !records.some(record => record.type === 'attributes' && record.target !== box && record.target.open)) return
  if (moved) {
    toastHost().append(box)
    placeToast()
  }
  if (box.matches(':popover-open')) box.hidePopover()
  box.showPopover()
}).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] })

// Above the input, not over what is being written and 发送 for as long as it shows (on a phone it is as wide as the input,
// on a computer one of two lines reaches it), also as the keyboard comes or goes and the input grows meanwhile.
function placeToast() {
  if (toastBox.hidden) return
  const input = toastBox.parentElement === document.body ? $('composer').getBoundingClientRect() : null
  toastBox.style.bottom = input?.height && input.top > innerHeight / 3 && input.top < innerHeight ? `${Math.round((innerHeight - input.top) / pageZoom()) + 8}px` : ''
}
// Its padding changes too (the phone's home bar, kept clear of only without the keyboard).
new ResizeObserver(placeToast).observe($('composer'), { box: 'border-box' })
addEventListener('resize', placeToast)

function hideToast() {
  const box = toastBox
  clearTimeout(toast.timer)
  // `:popover-open` throws where there are no popovers (before Chrome 114).
  if (box.hidePopover && box.matches(':popover-open')) box.hidePopover()
  box.hidden = true
}

/**
 * A message long enough on screen to act on (an error, mostly) gets 怎么解决 when the guide knows it.
 * @param options.action - { text, run }: a button after the message that runs `run` and closes it; `actions`: several.
 */
function toast(message, ms = 4000, { log = false, action = null, actions = action ? [action] : [] } = {}) {
  const box = toastBox
  const hide = hideToast
  box.textContent = message
  for (const one of actions) {
    box.append(' ', el('button', {
      type: 'button', class: 'toast-link', text: one.text,
      onclick: event => { event.stopPropagation(); hide(); one.run() },
    }))
  }
  if (log) {
    box.append(' ', el('button', {
      type: 'button', class: 'toast-link', text: t`错误日志`,
      // Only the log opens: a click on the toast itself has its own meaning.
      onclick: event => { event.stopPropagation(); hide(); openErrorLog() },
    }))
  }
  box.hidden = false
  const host = toastHost()
  if (box.parentElement !== host) host.append(box)
  placeToast()
  if (box.showPopover) {
    if (box.matches(':popover-open')) box.hidePopover()
    box.showPopover()
  }
  clearTimeout(toast.timer)
  const timer = toast.timer = setTimeout(hide, ms)
  if (log || ms >= 6000) {
    fixLink(message, { className: 'toast-link', before: hide }).then(button => {
      if (button && toast.timer === timer && !box.hidden) box.append(' ', button)
    })
  }
}

function guard(fn) {
  return async (...args) => {
    try {
      await fn(...args)
    } catch (error) {
      // An answer from the server is in its log already; anything else went wrong in this page.
      if (!error?.status) reportError('action', error)
      toast(error.message, 6000, { log: true })
    }
  }
}

// ─── 错误日志 (server/diagnostics.mjs) ──────────────────────────────────
// The server logs the errors it answers with; mistakes in this page's own code are sent to it here.
let reports = 0
function reportError(kind, error) {
  // The same mistake over and over: the first ones say enough.
  if (reports >= 20) return
  reports++
  setTimeout(() => reports--, 60_000)
  // An extension's code runs in this page too: said whose it is (web/extensions.js).
  const extension = kind !== 'extension' && extensionsUi?.blame(error)
  if (extension) error = { message: t`扩展「${extension}」：${String(error?.message ?? error)}`, stack: error?.stack }
  fetch('/api/diagnostics/page', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' },
    body: JSON.stringify({ kind, message: String(error?.message ?? error ?? '').slice(0, 2000), stack: String(error?.stack ?? '').slice(0, 4000) }),
  }).catch(() => {})
}
addEventListener('error', event => {
  // This page's own scripts: a card's frame is a window of its own, a browser extension's script is not ours,
  // and a ResizeObserver running late is the browser's notice, not a mistake.
  if ((event.filename && !event.filename.startsWith(location.origin)) || (!event.error && /^Script error\.?$|ResizeObserver loop/.test(event.message ?? ''))) return
  reportError('error', event.error ?? { message: event.message, stack: `${event.filename}:${event.lineno}:${event.colno}` })
})
addEventListener('unhandledrejection', event => {
  if (event.reason?.status) return
  reportError('promise', event.reason)
})

/** 设置 → 更多 → 错误日志 (web/diagnostics.js, loaded when first opened). */
const openErrorLog = guard(async () => {
  const { openDiagnostics } = await import('/diagnostics.js').catch(() => {
    throw Object.assign(new Error(t`错误日志要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
  })
  openDiagnostics({ api, el, toast, saveFile, getChat: () => ui.chat, device: readingDevice })
})

/** 设置 → 更多 → 使用空间 (web/storage.js, loaded when first opened): what each card and chat takes on disk. */
const openStorage = guard(async () => {
  const { openStorage: open } = await import('/storage.js').catch(() => {
    throw Object.assign(new Error(t`使用空间要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
  })
  await open({ api, el, guard, toast, openChat: async (cardId, chatId) => {
    if (ui.cardId !== cardId) await selectCard(cardId, { chatId })
    else await openChat(chatId)
  } })
})

/** 设置 → 更多 → 性能记录 (web/perf-panel.js, loaded when first opened; the timing itself is render.js perf). */
const openPerfLog = guard(async () => {
  const { openPerf } = await import('/perf-panel.js').catch(() => {
    throw Object.assign(new Error(t`性能记录要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
  })
  openPerf({ el, toast, perf, perfReport, saveFile, about: () => ({ version: ui.appVersion ?? '', edition: document.documentElement.dataset.edition ?? '', zoom: pageZoom(), messages: ui.chat?.path.length ?? 0 }) })
})

/** 屏蔽词 for what the page shows (render.js), with their matcher once there are any. */
async function showBlockWords(words) {
  ui.blockWords = words
  const matcher = words.length ? await import('/shared/blockwords.js').catch(() => null) : null
  useBlockWords(words, matcher?.blockText ?? null)
}

/** 设置 → 写作 → 内置功能的附加提示词 (web/tool-prompts.js, loaded when first opened); `group` the one to go to. */
const openToolPrompts = guard(async (group = '') => {
  const { openToolPrompts: open } = await import('/tool-prompts.js').catch(() => {
    throw Object.assign(new Error(t`附加提示词要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
  })
  await open({ api, el, toast, guard, onSaved: settings => { ui.settings = settings; settingsMenu?.refresh() } }, group)
})

// The import is shared, but only the latest request may open a window. A card's ⋯ can
// target a different card from the current chat, so track both independently.
let pendingEditor = null
function deferredEditor(path, init, target = () => null) {
  let instance, loading, retries = 0
  function load() {
    // Browsers also remember a failed module URL. A new request must use a fresh one.
    if (loading) return loading
    loading = import(retries ? `${path}?retry=${retries}` : path).then(module => {
      instance = init(module)
      return instance
    }).catch(error => {
      loading = null
      retries++
      throw error
    })
    return loading
  }

  async function open(...args) {
    pendingEditor?.cancel()
    const cardId = target(...args)
    const selected = ui.cardId
    const valid = () => selected === ui.cardId && (!cardId || ui.cards.some(card => card.id === cardId))
    if (!valid()) return
    // The window would belong to the card being left: say so, do not drop the click.
    const switching = () => toast(t`正在切换角色卡，稍后再试`)
    if (navigation.pending && navigation.pending.cardId !== selected) return switching()

    // Hold the same ticket through both import and the editor's initial reads,
    // even for cached modules. Release Escape before handing focus to the dialog.
    let notice
    const request = {
      cardId, cancel,
      interrupt() {
        if (pendingEditor !== request) return
        cancel()
        switching()
      },
      current: () => pendingEditor === request && valid(),
      claim() {
        if (!request.current()) return false
        cancel()
        return true
      },
    }
    pendingEditor = request
    const timer = setTimeout(() => {
      toast(t`加载中…`, 30000, { action: { text: t`取消`, run: cancel } })
      notice = toast.timer
    }, 400)
    function escape(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        cancel()
      }
    }
    function cancel() {
      if (pendingEditor !== request) return
      pendingEditor = null
      clearTimeout(timer)
      removeEventListener('keydown', escape, true)
      if (notice && toast.timer === notice) hideToast()
    }
    addEventListener('keydown', escape, true)
    try {
      if (!instance) {
        try {
          await load()
        } catch (error) {
          if (request.current()) {
            reportError('action', error)
            toast(t`出错了`, 6000, { action: { text: t`再试一次`, run: guard(() => valid() && open(...args)) } })
          }
          return
        }
      }
      if (!request.current()) return
      if (instance.openDeferred) return await instance.openDeferred(request, ...args)
      // The publisher shows its dialog immediately, before fetching its preview.
      if (request.claim()) return instance.open(...args)
    } finally {
      // Still the latest request, but its card is no longer the open one.
      if (pendingEditor === request && selected !== ui.cardId) switching()
      cancel()
    }
  }

  return { open, current: () => instance }
}

/** 图库 (角色卡 → 图库): every picture of every card and chat, to pick and export (web/gallery.js, loaded when first opened). */
/** 选图: 图库 as a picker (web/gallery.js), loaded when first used. `words`: { title, hint } for what the picture is picked for. */
async function pickFromGallery({ cardId, words = null }) {
  const { openGallery: open } = await import('/gallery.js').catch(() => {
    throw Object.assign(new Error(t`图库要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
  })
  return open({ api, el, toast, guard, download: downloadPath, viewPicture: (...args) => mediaUi.viewPicture(...args) }, { cardId, pick: words ?? true })
}
const openGallery = guard(async () => {
  const { openGallery: open } = await import('/gallery.js').catch(() => {
    throw Object.assign(new Error(t`图库要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
  })
  await open({ api, el, toast, guard, download: downloadPath, viewPicture: (...args) => mediaUi.viewPicture(...args) }, { cardId: ui.chat?.cardId ?? '' })
})

/** web/card-pack.js (导出角色卡 → 带上图片和设置, and a zip picked in 导入角色卡), loaded when first needed. */
const cardPackModule = () => import('/card-pack.js').catch(() => {
  throw Object.assign(new Error(t`带图片和设置的导出要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
})
/** The window to tick what goes with a card ({ id, name }) and take the zip. */
const openCardPack = guard(async card => (await cardPackModule()).openCardPack({ api, el, toast, guard, download: downloadPath }, card))

const backupModule = () => import('/backup.js').catch(() => {
  throw Object.assign(new Error(t`备份与换设备要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
})
/** 设置 → 更多 → 备份与换设备 (web/backup.js). An old phone app that cannot save a file can still import. */
const openBackup = guard(async () => (await backupModule()).openBackup({ api, el, toast, guard, download: downloadPath, canSave: document.documentElement.dataset.edition !== 'android' || Boolean(android?.saveDownload) }))

const syncModule = () => import('/sync.js').catch(() => {
  throw Object.assign(new Error(t`多端同步要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
})
let manualUi = null
/** 使用指南 (web/manual.js), at a chapter ({ chapter: 'model' }) or where the player left it. */
const openManual = guard(async (place = null) => {
  manualUi = manualUi ?? import('/manual.js').then(({ createManual }) => createManual({ api, el, guard, goSetting, openNotes: () => whatsNewUi.open(), ask: ui.features?.direct ? askAssistant : null }), () => {
    manualUi = null
    throw Object.assign(new Error(t`使用指南要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
  })
  await (await manualUi).open(place)
  markManual(false)
})
/** NEW on the 指南 button until 使用指南 has been opened once on this device: from then on it keeps where it was left. */
function markManual(fresh) {
  const button = $('open-manual')
  button.querySelector('.new-ink')?.remove()
  button.removeAttribute('aria-label')
  if (!fresh) return
  button.append(el('span', { class: 'new-ink', html: NEW_INK }))
  button.setAttribute('aria-label', t`指南，新功能`)
}
function manualUnread() {
  try {
    return localStorage.getItem(MANUAL_PLACE) === null
  } catch {
    // Private mode: nothing is kept to tell by.
    return false
  }
}

/** 使用指南's 问助手: a 直连对话 with nothing said in it yet, the question typed in for the player to send. */
async function askAssistant(question) {
  await openDirectChat()
  if (ui.chat?.path.some(node => node.role === 'user')) await openCreatedChat(() => api('/api/chats', { method: 'POST', body: { cardId: DIRECT_CARD } }))
  // What was being typed stays in front of it.
  if (ui.chat?.cardId === DIRECT_CARD) setDraft([$('input').value.trim(), question].filter(Boolean).join('\n'))
}

/** 设置 → 更多 → 多端同步 (web/sync.js, server/sync/). */
const openSync = guard(async () => (await syncModule()).openSync({ api, el, toast, guard, copyText, onPeers: takeSyncPeers, version: ui.appVersion, cards: async () => ui.cards?.length ? ui.cards : api('/api/cards') }))
// 多端同步's count of what waits for a decision here (the row's summary, a toast when it grows).
let syncWaiting = 0
function noteSync(event) {
  if (typeof event.autoOpen === 'boolean') {
    syncEpoch++
    syncPaired = event.autoOpen
  } else if (['paired', 'unpaired', 'peer-options'].includes(event.what)) refreshSyncPeers()
  window.dispatchEvent(new CustomEvent('cicatavern-sync', { detail: event }))
  // A sync that brought something: the open chat's plugins read again (plans/56 第三节 reload).
  if (event.what === 'done' && ui.chat && (event.summary?.pulled || event.summary?.merged)) noticeFrames({ chatId: ui.chat.id, nodeId: null, revision: null, eventId: `sync-${Date.now()}`, kind: 'reload' })
  // Settings from another device: the colours and the background picture show at once, and this page's next save of a
  // setting starts from them.
  if (event.what === 'settings') api('/api/settings').then(settings => {
    ui.settings = settings
    themeUi.apply()
    settingsMenu?.refresh()
    renderQuickReplies()
  }).catch(() => {})
  if (typeof event.pending !== 'number') return
  const grew = event.pending > syncWaiting
  syncWaiting = event.pending
  const open = document.querySelector('dialog.sync')?.open
  if (grew && !open) toast(t`多端同步：有 ${event.pending} 处两边不一样，等你决定`, 8000, { action: { text: t`去处理`, run: () => openSync() } })
}
/** A chat about to open: what the other devices have newer of it first (at most 1.5 s; nothing when none is paired). */
function syncBeforeOpen(chatId) {
  if (syncPaired === false) return Promise.resolve()
  return api('/api/sync/chat-opened', { method: 'POST', body: { chatId } }).catch(() => {})
}
let syncPaired // unknown: the server checks eligibility, including at first open
let syncEpoch = 0
function takeSyncPeers(view) {
  if (!Array.isArray(view?.peers)) return
  syncEpoch++
  syncPaired = view.peers.some(peer => peer.serves && peer.auto && (!peer.include || peer.include.includes('chats')))
}
function refreshSyncPeers(first = false) {
  const epoch = ++syncEpoch
  syncPaired = undefined
  api('/api/sync').then(view => {
    if (epoch !== syncEpoch) return
    takeSyncPeers(view)
    syncWaiting = view.pending ?? 0
    if (first && syncWaiting) setTimeout(() => {
      if (syncWaiting && !document.querySelector('dialog.sync')?.open) toast(t`多端同步：有 ${syncWaiting} 处两边不一样，等你决定`, 8000, { action: { text: t`去处理`, run: () => openSync() } })
    }, 6000)
  }, () => {})
}
refreshSyncPeers(true)

/** 导出 → .charx: the card with its picture, its own character's 立绘 and expressions, scenes and CG (server/card-bundle.mjs charxFiles). */
const exportCardCharx = guard(async card => {
  const made = await api(`/api/cards/${card.id}/charx`, { method: 'POST' })
  downloadPath(made.path, made.name, 'application/zip')
  const { faces, backgrounds, cgs } = made.counts
  const with_ = [faces ? t`立绘和表情 ${faces} 张` : '', backgrounds ? t`场景图 ${backgrounds} 张` : '', cgs ? t`CG ${cgs} 张` : ''].filter(Boolean).join(t`、`)
  toast(with_ ? t`已导出「${card.name}.charx」（带着${with_}）` : t`已导出「${card.name}.charx」`, 6000)
})

// 剧情向导 (web/guide.js, loaded when first needed): its button under the input box, the bar of the plan the story
// follows, and the panel to talk the story over in.
let guideUi = null
function loadGuide() {
  if (!guideUi) {
    guideUi = import('/guide.js').then(({ initGuide }) => initGuide({
      api, el, guard, toast, getChat: () => ui.chat, setChat, getModels: () => ui.models, openProviders: () => providersUi.open(), branchFrom: (id, label) => branchFrom(id, label),
      // 剧本 from the guide's own tab: put one on, write one, make one of the chat, the card's plots, the chat's copy.
      plotActions: {
        use: () => usePlot(),
        write: () => writePlot(),
        fromChat: () => plotFromChat(),
        manage: () => managePlots(ui.chat?.cardId),
        edit: () => editPlotCopy(),
        count: () => ui.cardDetails.get(ui.chat?.cardId)?.plots?.length ?? 0,
      },
    })).catch(() => {
      guideUi = null
      throw Object.assign(new Error(t`剧情向导要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
    })
  }
  return guideUi
}
function renderGuide() {
  const chat = ui.chat
  const story = Boolean(chat) && chat.cardId !== DIRECT_CARD
  $('guide-open').hidden = !story
  if (story && chat.guide) loadGuide().then(guide => guide.sync(chat)).catch(() => {})
  else if (guideUi) guideUi.then(guide => guide.sync(story ? chat : null)).catch(() => {})
  else $('guide-bar').hidden = true
}
const openGuide = guard(async () => (await loadGuide()).open())

// 剧本 (web/plot.js, web/plot-edit.js, loaded when first needed): the bar of the scene the story plays, the 剧本 pill in
// the top bar (the route map, or a plot to put on), the card's plots, and the chapter lines and ending cards between
// the messages (plotMarks).
let plotUi = null
function loadPlot() {
  if (!plotUi) {
    plotUi = import('/plot.js').then(({ initPlot }) => initPlot({
      api, el, guard, toast, getChat: () => ui.chat, setChat, getFrom: () => ui.branchFrom?.parentId ?? null,
      openMap: options => openPlotMap(options), newChat: () => newChat(), editCopy: () => editPlotCopy(), askGuide: kind => askPlotGuide(kind),
      cardPlot: chat => ui.cardDetails.get(chat?.cardId)?.plots?.find(plot => plot.id === chat?.plot?.copy.id) ?? null,
      canGo: () => Boolean(ui.chat) && !ui.generating && !ui.chat.path.at(-1)?.gate,
      go: () => {
        const input = $('input')
        if (!input.value.trim()) input.value = t`（顺着剧情往下走）`
        send()
      },
    })).catch(() => {
      plotUi = null
      throw Object.assign(new Error(t`剧本要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
    })
  }
  return plotUi
}
const plotEdit = () => import('/plot-edit.js').catch(() => {
  throw Object.assign(new Error(t`剧本要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
})
const openPlotMap = guard(async ({ fork = false } = {}) => (await loadGuide()).open({ tab: 'plot', fork }))
/** 改剧本 while playing: the chat's copy in the plot editor (saved to the chat; 存回卡里 puts it in the card's). */
const editPlotCopy = guard(async () => {
  const chat = ui.chat
  if (!chat?.plot) return
  const card = ui.cards.find(item => item.id === chat.cardId)
  const { openPlots } = await plotEdit()
  await openPlots({ api, el, guard, toast, cardId: chat.cardId, cardName: card?.name ?? '', onSaved: () => {
    ui.cardDetails.delete(chat.cardId)
    loadCardDetail(chat.cardId).then(renderPlot)
  } }, { chat, setChat })
})
/** 从对话整理: the chat played, as a new plot of its card (on a plot or not). */
const plotFromChat = guard(() => plotDraftToCard('fromChat'))
/** 让向导写一份 for the chat's card (from 剧情向导's 剧本 tab): once in the card, offered to the chat. */
const writePlot = guard(() => plotDraftToCard('write'))
/** The guide writes a plot of the chat's card (from the chat, or an idea); taken, it goes in the card's plots. */
async function plotDraftToCard(mode) {
  const chat = ui.chat
  if (!chat) return
  const [{ openPlotDraft }, { problemText }] = await Promise.all([import('/plot-draft.js'), plotEdit()]).catch(() => {
    throw Object.assign(new Error(t`剧本要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
  })
  await openPlotDraft({ api, el, guard, toast, problemText }, {
    key: mode === 'fromChat' ? `chat-${chat.id}` : `card-${chat.cardId}`, mode, chatId: chat.id,
    onTake: async plot => {
      const { plots, defaultPlot } = await api(`/api/cards/${chat.cardId}/plots`)
      const taken = new Set(plots.map(item => item.id))
      let id = mode === 'fromChat' ? 'plot-chat' : 'plot-guide'
      for (let n = 2; taken.has(id); n++) id = `${mode === 'fromChat' ? 'plot-chat' : 'plot-guide'}${n}`
      await api(`/api/cards/${chat.cardId}/plots`, { method: 'PUT', body: { plots: [...plots, { ...plot, id, source: 'own' }], defaultPlot } })
      ui.cardDetails.delete(chat.cardId)
      await loadCardDetail(chat.cardId).catch(() => {})
      renderPlot()
      toast(t`已放进剧本「${plot.name}」`)
      // A chat on no plot yet: the one just written is offered to it.
      if (!ui.chat?.plot && ui.chat?.id === chat.id) setTimeout(() => usePlot(), 300)
    },
  })
}
/** The guide on the chat's plot: 问问向导改 ('edit', the scenes played kept), 就这样走 ('detour', a scene of what the story did). */
const askPlotGuide = guard(async kind => {
  const chat = ui.chat
  const view = chat?.plot
  if (!view) return
  const [{ openPlotDraft }, { problemText }] = await Promise.all([import('/plot-draft.js'), plotEdit()]).catch(() => {
    throw Object.assign(new Error(t`剧本要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
  })
  const act = async body => {
    const answer = await api(`/api/chats/${chat.id}/plot`, { method: 'PUT', body })
    if (ui.chat?.id === chat.id) setChat(answer)
  }
  const titleOf = id => view.copy.scenes.find(scene => scene.id === id)?.title ?? id
  if (kind === 'fromChat') return plotFromChat()
  await openPlotDraft({ api, el, guard, toast, problemText }, {
    // 卷: the guide changes one volume at a time, to begin with the one the story is in.
    key: `chat-${chat.id}`, mode: kind, plot: view.copy, volume: view.copy.scenes.find(scene => scene.id === view.progress.at)?.volume ?? '', locked: [...view.progress.seen], progress: view.progress, titleOf,
    onTake: async taken => {
      if (kind === 'detour') {
        await act({ action: 'detour', scene: taken.scene, back: taken.back })
        toast(t`加进剧本了：下一轮演「${taken.scene.title}」`)
      } else {
        await act({ action: 'edit', copy: taken })
        toast(t`剧本改好了`)
      }
    },
  })
})
/** The card's plots in their window; `then`: what to do once saved (the open card's details are read again). */
const managePlots = guard(async (cardId = ui.chat?.cardId ?? ui.cardId, options = {}) => {
  const card = ui.cards.find(item => item.id === cardId)
  const { openPlots } = await plotEdit()
  await openPlots({ api, el, guard, toast, cardId, cardName: card?.name ?? '', fromChat: ui.chat?.cardId === cardId ? ui.chat.id : '', onSaved: () => {
    ui.cardDetails.delete(cardId)
    loadCardDetail(cardId).then(renderPlot)
  } }, options)
})
function renderPlot() {
  const chat = ui.chat
  const story = Boolean(chat) && chat.cardId !== DIRECT_CARD
  const pill = $('chat-plot')
  const plots = ui.cardDetails.get(chat?.cardId)?.plots ?? []
  pill.hidden = !story || (!chat.plot && !plots.length)
  if (!pill.hidden) {
    pill.classList.toggle('unset', !chat.plot)
    pill.classList.toggle('busy', Boolean(chat.plot && !chat.plot.paused && !chat.plot.progress.ended))
    pill.title = chat.plot ? t`剧本「${chat.plot.copy.name}」：点开路线图` : t`这张卡有 ${plots.length} 个剧本：点一下给这段对话用上`
  }
  if (story && chat.plot) loadPlot().then(plot => plot.sync(chat)).catch(() => {})
  else if (plotUi) plotUi.then(plot => plot.sync(null)).catch(() => {})
  else $('plot-bar').hidden = true
}
// 群聊显示 (plans/27): the pill turns it on and off for this chat (kept with it), on a card with a story to tell.
function renderGroupPill() {
  const chat = ui.chat
  const pill = $('chat-group')
  pill.hidden = !chat || chat.cardId === DIRECT_CARD
  if (pill.hidden) return
  pill.setAttribute('aria-pressed', String(Boolean(chat.group)))
  pill.classList.toggle('unset', !chat.group)
  pill.title = chat.group
    ? t`群聊显示已打开：每个人说的话画成带头像的气泡，旁白照常。每轮会多加一句，请模型标出是谁说的；回复原文不改。点一下关掉`
    : t`群聊显示：每个人说的话画成带头像的气泡，旁白照常（像社交软件的群聊）。每轮会多加一句，请模型标出是谁说的；回复原文不改`
}
// 表情包 (web/stickers.js, loaded when first opened): a cast member's stickers; the chat draws them again after a change.
const openStickerPanel = guard(async (card, options = {}) => {
  if (!card) return
  const { openStickers } = await import('/stickers.js').catch(() => {
    throw Object.assign(new Error(t`表情包要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
  })
  // A pack drawn picture by picture: the chat drawn again once things settle, not once for each (every message is).
  let redraw = 0
  await openStickers({ api, el, toast, guard, pickDraw: drawChoice.pick, onChange: () => {
    clearTimeout(redraw)
    redraw = setTimeout(() => {
      cardArt.forget()
      renderChat()
    }, 2500)
  } }, card, options)
})
const toggleGroupChat = guard(async () => {
  const chat = ui.chat
  if (!chat || chat.cardId === DIRECT_CARD) return
  const view = await api(`/api/chats/${chat.id}`, { method: 'PUT', body: { group: !chat.group } })
  if (ui.chat?.id !== chat.id) return
  // With the time it was saved at: the server's news of this very change (applyChanges) then finds nothing new, and does
  // not fetch the whole chat and draw it again (a second or two in a chat of hundreds of rounds, on a phone).
  ui.chat = { ...ui.chat, group: view.group, updatedAt: view.updatedAt }
  viewOrder.touch()
  renderChat()
})
const usePlot = guard(async () => {
  const chat = ui.chat
  if (!chat) return
  if (chat.plot) return openPlotMap()
  const card = ui.cards.find(item => item.id === chat.cardId)
  const { pickPlot } = await plotEdit()
  await pickPlot({ api, el, guard, cardId: chat.cardId, cardName: card?.name ?? '', chat, setChat, manage: () => managePlots(chat.cardId), fromChat: () => plotFromChat() })
})

/**
 * 剧本 between the messages: a chapter line where the story goes into a scene (after the reply that ended the one
 * before, or before the message that jumped), and the ending card after the reply that played an ending out.
 * → Map(node id → { before?, after? }) of elements, kept between drawings while they say the same.
 */
const plotMarkKept = new Map()
function plotMarks(chat) {
  const marks = new Map()
  const view = chat.plot
  if (!view) return marks
  const keep = (key, make) => {
    if (!plotMarkKept.has(key)) plotMarkKept.set(key, make())
    while (plotMarkKept.size > 200) plotMarkKept.delete(plotMarkKept.keys().next().value)
    return plotMarkKept.get(key)
  }
  const sceneTitle = id => view.copy.scenes.find(scene => scene.id === id)
  // 卷: named where the story goes from one volume into another.
  const volumeIn = (scene, from) => {
    const volumes = view.copy.volumes
    const of = item => (volumes.some(volume => volume.id === item?.volume) ? item.volume : volumes[0].id)
    return volumes?.length > 1 && from && sceneTitle(from) && of(scene) !== of(sceneTitle(from)) ? `${volumes.find(volume => volume.id === of(scene)).name} · ` : ''
  }
  const line = (scene, from = '') => el('div', { class: 'plot-divider', role: 'separator' }, [el('span', { text: `${volumeIn(scene, from)}${scene.chapter ? `${scene.chapter} · ` : ''}${scene.title}` })])
  let ended = false
  for (const node of chat.path) {
    const scene = node.role === 'user' && node.plotSet?.at ? sceneTitle(node.plotSet.at) : null
    if (scene) marks.set(node.id, { before: keep(`${chat.id}:${node.id}:in:${scene.chapter}:${scene.title}`, () => line(scene)) })
    if (node.role !== 'assistant' || !node.plot) continue
    const afters = []
    const entered = node.plot.from ? sceneTitle(node.plot.at) : null
    if (entered) afters.push(keep(`${chat.id}:${node.id}:to:${entered.chapter}:${entered.title}:${volumeIn(entered, node.plot.from)}`, () => line(entered, node.plot.from)))
    // 支线: a side line gone into another of its scenes, a fainter line.
    for (const [id, sideLine] of Object.entries(node.plot.sides ?? {})) {
      const side = view.copy.sides?.find(item => item.id === id)
      const at = sideLine.from ? sceneTitle(sideLine.at) : null
      if (side && at) afters.push(keep(`${chat.id}:${node.id}:side:${id}:${side.name}:${at.title}`, () => el('div', { class: 'plot-divider side', role: 'separator' }, [el('span', { text: t`支线 · ${side.name} · ${at.title}` })])))
    }
    if (afters.length) marks.set(node.id, { ...marks.get(node.id), after: afters.length === 1 ? afters[0] : keep(`${chat.id}:${node.id}:group:${afters.length}`, () => el('div', { class: 'plot-mark-group' }, afters)) })
    if (node.plot.ended && !ended) {
      const end = sceneTitle(node.plot.at)
      const names = { good: t`圆满结局`, normal: t`结局`, sad: t`遗憾结局`, hidden: t`隐藏结局` }
      const walked = node.plot.seen.length + 1
      marks.set(node.id, { ...marks.get(node.id), after: keep(`${chat.id}:${node.id}:end:${end?.title}:${Boolean(view)}`, () => el('div', { class: `plot-ending ${end?.ending?.kind ?? 'normal'}` }, [
        el('span', { class: 'plot-ending-kind', text: names[end?.ending?.kind] ?? t`结局` }),
        el('h3', { text: end?.title ?? '' }),
        end?.ending?.text ? el('p', { text: end.ending.text }) : null,
        el('p', { class: 'muted small', text: t`「${view.copy.name}」· 走过 ${walked} 幕` }),
        el('p', { class: 'plot-ending-route', text: [...node.plot.seen, node.plot.at].map(id => sceneTitle(id)?.title).filter(Boolean).join(' → ') }),
        node.plot.first ? el('p', { class: 'plot-ending-new', text: t`新结局` }) : null,
        el('div', { class: 'plot-ending-tools' }, [
          el('button', { type: 'button', class: 'btn small', text: t`继续写下去`, title: t`不用剧本了，接着自由写`, onclick: guard(async () => setChat(await api(`/api/chats/${chat.id}/plot`, { method: 'PUT', body: { action: 'stop' } }))) }),
          el('button', { type: 'button', class: 'btn small', text: t`回到岔路口`, title: t`在路线图上点一个走过的岔路口，换一条路；这条路还在`, onclick: () => openPlotMap({ fork: true }) }),
          el('button', { type: 'button', class: 'btn small primary', text: t`开新对话`, onclick: () => newChat() }),
        ]),
      ].filter(Boolean))) })
    }
    ended = Boolean(node.plot.ended)
  }
  return marks
}

/** 设置 → 写作 → 快捷回复, and the ⚙ at the end of their row (web/quick-replies.js, loaded when first opened). */
const openQuickReplies = guard(async () => {
  const { openQuickReplies: open } = await import('/quick-replies.js').catch(() => {
    throw Object.assign(new Error(t`快捷回复要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
  })
  await open({ api, el, toast, guard, onSaved: settings => { ui.settings = settings; settingsMenu?.refresh(); renderQuickReplies() } })
})

/**
 * 快捷回复: the player's buttons over the input box, in every chat. A command runs here (runPlayerSlash); other words
 * go as the player's message, or into the box to edit (`fill`).
 */
function renderQuickReplies() {
  const bar = $('qr-bar')
  const set = ui.settings?.quickReplies
  bar.hidden = !ui.chat || !set?.show || !set.items.length
  if (bar.hidden) return bar.replaceChildren()
  const key = JSON.stringify(set.items)
  if (bar.dataset.key !== key) {
    bar.dataset.key = key
    bar.replaceChildren(
      ...set.items.map(item => el('button', { type: 'button', class: 'qr-btn', text: item.label, title: item.text, onclick: () => quickReply(item) })),
      el('button', { type: 'button', class: 'qr-btn qr-edit-open', title: t`编辑快捷回复`, 'aria-label': t`编辑快捷回复`, text: '⚙', onclick: openQuickReplies }),
    )
  }
  for (const button of bar.querySelectorAll('.qr-btn:not(.qr-edit-open)')) button.disabled = ui.generating
}

/**
 * The buttons over the input box (快捷回复 and the card's or plugins' script buttons) fold away together behind one small
 * handle at their right end (the player's ask, 2026-12-08). Folded or not is kept on this device; open by default. The
 * chat read to its bottom stays at its bottom while they fold or open.
 */
const QUICK_FOLD_KEY = 'agentTavernQuickFolded'
const quickArea = (() => {
  const area = $('quick-area')
  const inner = $('quick-area-inner')
  let folded = false
  try { folded = localStorage.getItem(QUICK_FOLD_KEY) === '1' } catch {}
  const count = el('span', { class: 'quick-area-count' })
  const toggle = el('button', { type: 'button', class: 'quick-area-toggle', 'aria-controls': 'quick-area-body' }, [
    count,
    el('span', { class: 'quick-area-chevron', 'aria-hidden': 'true', html: '<svg viewBox="0 0 20 20"><path d="M6 12l4-4 4 4" /></svg>' }),
  ])
  area.append(toggle)
  const buttons = () => [...inner.querySelectorAll('.qr-bar:not([hidden]) button, .script-bar:not([hidden]) button')].filter(button => !button.classList.contains('qr-edit-open'))
  function draw() {
    const shown = [...inner.children].some(bar => !bar.hidden)
    area.hidden = !shown
    area.classList.toggle('folded', folded)
    const label = folded ? t`展开快捷按钮` : t`收起快捷按钮`
    toggle.setAttribute('aria-expanded', folded ? 'false' : 'true')
    toggle.setAttribute('aria-label', label)
    toggle.title = label
    count.textContent = folded ? t`快捷按钮 · ${buttons().length}` : ''
    $('quick-area-body').inert = folded
  }
  toggle.addEventListener('click', () => {
    const box = $('transcript')
    const stay = atBottom(box)
    folded = !folded
    try { localStorage.setItem(QUICK_FOLD_KEY, folded ? '1' : '0') } catch {}
    draw()
    // While the area changes height, the list above shrinks or grows: kept at its bottom when it was there.
    if (!stay) return
    const until = performance.now() + 400
    const hold = () => {
      box.scrollTop = box.scrollHeight
      if (performance.now() < until) requestAnimationFrame(hold)
    }
    hold()
  })
  // The bars are filled by whoever has buttons for them (renderQuickReplies, card-scripts.js): followed as they change.
  new MutationObserver(draw).observe(inner, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] })
  draw()
  return { draw }
})()

// 快捷回复 that ask with /input how many floors to keep and pass it to /hideold (「隐藏旧楼层」 as the defaults had it
// before, kept in a player's settings, or one of their own): the 隐藏楼层 window instead, on the number used last.
const ASKS_HIDEOLD = /^\/input\b[^|]*\|\s*\/hideold\s+\{\{pipe\}\}\s*$/i

const quickReply = guard(async item => {
  if (!ui.chat || ui.generating) return
  if (ASKS_HIDEOLD.test(item.text.trim())) return openHideFloors()
  if (item.text.startsWith('/')) return runPlayerSlash(item.text)
  // The whole box becomes the player's own 快捷回复: who wrote there before goes with what they wrote (第十四次复核 F4).
  draftWriters.clear()
  if (item.fill) return setDraft(item.text)
  setDraft(item.text, false)
  await send()
})

/** 设置 → 酒馆助手脚本: the global scripts (web/global-scripts.js, loaded when first opened). */
const openGlobalScripts = guard(async () => {
  const { openGlobalScripts: open } = await import('/global-scripts.js').catch(() => {
    throw Object.assign(new Error(t`酒馆助手脚本要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
  })
  await open({
    api, el, toast, guard,
    onChanged: view => {
      globalScriptsChanged(view)
      settingsMenu?.refresh()
    },
    openPermissions: name => cardPermissions.open({ id: `${GLOBAL_OWNER}:${name}`, name, preset: true, global: true }),
    forgetData: forgetFrameData,
  })
})

/** 设置 → 屏蔽词 (web/blockwords.js, loaded when first opened). */
const openBlockWords = guard(async () => {
  const { openBlockWords: open } = await import('/blockwords.js').catch(() => {
    throw Object.assign(new Error(t`屏蔽词要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
  })
  await open({
    api, el, toast, guard,
    getChat: () => ui.chat,
    subscription: Boolean(ui.features.subscription),
    onChanged: async words => {
      await showBlockWords(words)
      settingsMenu?.refresh()
      if (ui.chat) renderChat()
      renderChats()
    },
  })
})

// ─── Rendering helpers ──────────────────────────────────────────────────
// 工坊的内容 (plans/19-工坊代码审查 第二次复核 R3–R5, the player's choice 2026-12-05): a picture by its address in a story
// can carry what was said out in its address (a regex that writes the reply into it). In a chat with something from the
// workshop (its card, a regex set on its card, its preset), one from an address the card's listing does not name waits
// for a click; a site the player said to always show is shown. The player's own cards and regex are as before.
const PICTURE_SITES_KEY = 'agentTavernPictureSites'
function pictureSites() {
  try {
    const list = JSON.parse(localStorage.getItem(PICTURE_SITES_KEY) ?? '[]')
    return new Set(Array.isArray(list) ? list.filter(site => typeof site === 'string') : [])
  } catch {
    return new Set()
  }
}

/**
 * Whether a chat runs regex from the workshop (a 正则集 on its card, its preset's). What they build runs with its scripts
 * off (replyDisplay, render.js htmlFrame); the card's own regex and the player's own are trusted.
 */
function workshopRegexIn(chat) {
  return workshopSources(chat).length > 0
}

/**
 * The regex from the workshop a chat runs that the player has not trusted (render.js regexTrust): its preset's, the
 * 正则集 on its card, and scripts copied or moved out of one of those (each workshop file's copies one source, 第六次复核
 * T2) → [{ key, kind: 'preset' | 'set' | 'copy', name, print }].
 */
function workshopSources(chat, scripts = chat ? scriptsFor(chat) : []) {
  if (!chat) return []
  const timing = perf.start('sources')
  const out = []
  const preset = ui.presetDetails?.get?.(chat.presetId)
  if (preset?.workshop && !regexTrust.trusted(`preset:${preset.id}`, preset.workshopPrint)) out.push({ key: `preset:${preset.id}`, kind: 'preset', name: preset.name, print: preset.workshopPrint })
  for (const set of ui.regexSets ?? []) {
    if (!set.workshop || !Array.isArray(set.cardIds) || !set.cardIds.includes(chat.cardId)) continue
    if (!regexTrust.trusted(`set:${set.id}`, set.workshopPrint)) out.push({ key: `set:${set.id}`, kind: 'set', name: set.name, print: set.workshopPrint })
  }
  const copies = new Map()
  for (const script of scripts) {
    if (!script.workshopPrint || script.disabled || regexTrust.trusted(`copy:${script.workshopPrint}`, script.workshopPrint)) continue
    copies.set(script.workshopPrint, [...(copies.get(script.workshopPrint) ?? []), script.scriptName || script.findRegex.slice(0, 24)])
  }
  for (const [print, names] of copies) out.push({ key: `copy:${print}`, kind: 'copy', name: names.length > 2 ? `${names.slice(0, 2).join(t`、`)}…` : names.join(t`、`), print })
  // A plugin from the workshop that wrote into this chat (专门复核 W1, the player's choice): the regex it added or changed,
  // the messages it wrote, and once it wrote the variables (the chat's or the global ones) every page of the chat's
  // replies, until the player trusts it. A plugin the player put in from a file is theirs.
  const writers = new Map()
  const wrote = (by, what) => {
    if (!by) return
    const entry = writers.get(by) ?? { vars: false, nodes: new Set(), regex: false }
    what(entry)
    writers.set(by, entry)
  }
  for (const script of scripts) if (!script.disabled) wrote(script.by, entry => (entry.regex = true))
  for (const by of chat.pluginVars ?? []) wrote(by, entry => (entry.vars = true))
  // The app's global variables, wherever it wrote them (on the server: 第九次复核 X2).
  const kept = { ...(ui.pluginWriters ?? {}) }
  for (const [by, one] of Object.entries(kept)) if (one?.globals) wrote(by, entry => (entry.vars = true))
  for (const node of chat.path ?? []) for (const by of node.pluginEdits ?? []) wrote(by, entry => entry.nodes.add(node.id))
  for (const [by, entry] of writers) {
    const held = pluginHeld(chat, by)
    if (held) out.push({ ...held, ...entry })
  }
  // The record could not be read again: anyone may have written, so every page is held till it is (第十一次复核 Z4).
  if (ui.pluginWritersUnknown) out.push({ key: 'writers:unknown', kind: 'unknown', name: '', print: '', vars: true, nodes: new Set(), regex: false })
  timing()
  return out
}

/**
 * A plugin that wrote into `chat` (by: plugin:<id>) as a source held (workshopSources), or null when it is not.
 * Only what a plugin from the workshop wrote is held (第九次复核 X3): one from a file is the player's (the server marks
 * nothing of its). One uninstalled since is known by the file the server kept for it, and can still be trusted; with none
 * kept (written before it was kept, or dropped from a long record) what it wrote stays held, and can be trusted for this
 * chat only (第十次复核 Y2).
 */
const UNKNOWN_WRITER = 'plugin:unknown'
// A write of the global variables the server could not tell (server/http.mjs): one key for all chats, with a print per write.
const UNKNOWN_GLOBALS = 'plugin:unknown-globals'
function pluginHeld(chat, by) {
  const plugin = pluginById(by.slice('plugin:'.length))
  if (plugin && !plugin.workshopPrint) return null
  // A write the server could not tell in a chat is that chat's alone: never the one kept for the global variables, which has
  // a key and a print of its own (UNKNOWN_GLOBALS, 针对性复核 G1). Trusting one never lets the other through.
  const print = plugin ? plugin.workshopPrint : by === UNKNOWN_WRITER ? null : ui.pluginWriters?.[by]?.print
  const key = print ? by : `${by}@${chat.id}`
  if (regexTrust.trusted(key, print || 'chat')) return null
  // plugin:unknown: the server could not tell who wrote a message (第十三次复核 R5).
  return { key, kind: 'plugin', name: plugin?.name ?? '', gone: !plugin, unknownWriter: by === UNKNOWN_WRITER || by === UNKNOWN_GLOBALS, print: print || 'chat', thisChat: !print }
}
// node id → the bodies of the pages its reply shows without regex from the workshop (replyDisplay).
const trustedFrames = new Map()
// Trusted or not from the regex manager or the preset window (regex.js workshopTrustRow): the chat drawn again.
// The plugins window forgot which plugins wrote the global variables (第九次复核 X3).
addEventListener('agentTavernPluginWriters', event => {
  takeWriters(event.detail?.writers ?? {}, event.detail?.stamp)
  if (ui.chat) renderChat()
})

/**
 * The record of which workshop plugins wrote into chats, as an answer brought it with its stamp: kept only when not older
 * than the one held (第十一次复核 Z4). → whether it was kept.
 */
function takeWriters(writers, stamp) {
  if (!writers || typeof writers !== 'object') return false
  if (typeof stamp === 'number' && stamp < (ui.pluginWritersStamp ?? 0)) return false
  ui.pluginWriters = writers
  if (typeof stamp === 'number') ui.pluginWritersStamp = stamp
  ui.pluginWritersUnknown = false
  return true
}
/**
 * Whether anyone could have written what the record keeps: a plugin from the workshop that may change the story's values
 * or messages is installed, or the record names someone already. With neither, a record that cannot be read again holds
 * nothing back (the release check on 7dbcef5: a phone just woken, its network not back yet, had every page of every chat
 * held and drawn again, though no plugin was ever installed).
 */
const writersPossible = () => Object.keys(ui.pluginWriters ?? {}).length > 0 || pluginsList().some(plugin => plugin.workshopPrint && (plugin.uses ?? []).some(need => ['vars', 'messages', 'book'].includes(need)))
// The phone server may still be resuming. Only repeat reads, not commands.
// A fresh event supersedes both the timer and any late answer from the last read.
function recoveringRead(read) {
  let generation = 0
  let timer
  return async function refresh(attempt = 0) {
    clearTimeout(timer)
    const own = ++generation
    const current = () => own === generation
    const ok = await read(current)
    const delay = [400, 1200, 3000, 6000][attempt]
    if (!ok && current() && delay) timer = setTimeout(() => refresh(attempt + 1), delay)
  }
}

const writersKey = () => JSON.stringify([ui.pluginWriters ?? {}, Boolean(ui.pluginWritersUnknown)])
const reloadWriters = recoveringRead(async current => {
  const saved = await api('/api/settings').catch(() => null)
  if (!current()) return true
  const before = writersKey()
  const known = Number.isFinite(saved?.pluginWritersStamp)
  if (known) takeWriters(saved.pluginWriters ?? {}, saved.pluginWritersStamp)
  else if (writersPossible()) ui.pluginWritersUnknown = true
  if (ui.chat && writersKey() !== before) renderChat()
  return known
})
addEventListener('agentTavernTrustChanged', () => {
  if (ui.chat) renderChat()
  for (const row of document.querySelectorAll('.workshop-trust')) row.refreshTrust?.()
})

/**
 * The server's marks for trust (regexTrust.setMarks: files taken down as malicious, the official ones), read before the
 * first chat is drawn and again when the workshop's list was read or this tab comes back: another device or a tab left
 * open goes by a 下架 as soon as it reads them. Not read: nothing from the workshop is trusted. Drawn again when they
 * changed.
 */
let trustMarksText = null
function enableDeviceTrust() {
  regexTrust.useDevice(body => api('/api/workshop/plugin-trust', { method: 'PUT', body }),
    () => toast(t`没能保存插件信任设置，请重新打开插件设置核对后再试。`, 8000))
}

const loadTrustMarks = recoveringRead(async current => {
  const marks = await api('/api/workshop/trust-marks').catch(() => null)
  if (!current()) return true
  if (marks && Object.prototype.hasOwnProperty.call(marks, 'deviceTrust')) enableDeviceTrust()
  const restored = await regexTrust.restoreDevice(marks?.deviceTrust, current)
  if (!current()) return true
  regexTrust.setMarks(marks)
  if (marks?.deviceTrust?.reset) toast(t`插件信任记录损坏，已保留原件并清空信任选择。请核对插件后重新选择。`, 10000)
  const known = regexTrust.marksKnown() && restored
  const { deviceTrust: ignored, ...safety } = marks ?? {}
  const text = JSON.stringify([regexTrust.marksKnown() ? safety : null, regexTrust.deviceRevision()])
  if (text === trustMarksText) return known
  trustMarksText = text
  if (ui.cards.some(card => card.workshop)) await refreshCards().catch(() => {})
  if (ui.chat) renderChat()
  for (const row of document.querySelectorAll('.workshop-trust')) row.refreshTrust?.()
  dispatchEvent(new Event('agentTavernTrustMarksChanged'))
  return known
})
addEventListener('agentTavernWorkshopListed', () => loadTrustMarks())
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') loadTrustMarks()
})
// node id → the sources (workshopSources) that changed a page of its reply, drawn with its scripts off for them.
const frameBlame = new Map()
// Chats where the player said 知道了 to a source's notice: `<chat id>|<source key>`, on this device.
const NOTICE_SEEN_KEY = 'agentTavernRegexNoticeSeen'
const noticeSeen = () => {
  try {
    const list = JSON.parse(localStorage.getItem(NOTICE_SEEN_KEY) ?? '[]')
    return new Set(Array.isArray(list) ? list : [])
  } catch {
    return new Set()
  }
}

/**
 * A bar on each message a page of which runs with its scripts off for something from the workshop: which, and a button
 * to trust it (第五次复核 Q2). It stays on that message (the player's ask, 2026-12-06: a new reply took it away from the
 * opening that was still held); the buttons only on the latest message held by the same ones (settleNotices). Not again
 * in this chat once the player has said 知道了.
 */
/**
 * On the latest message of a chat whose card the workshop holds for now (the server's workshopHeld: from 深渊区 while it
 * is not open, 18+ with 成人内容 off; the reviewer's 第 14 条 on 9473618): why its scripts do not run.
 */
function cardHeldNotice(chat, node) {
  const card = ui.cards.find(one => one.id === chat.cardId)
  if (!card?.workshopHeld || node.id !== chat.path.at(-1)?.id) return null
  const text = card.workshopHeld === 'abyss' ? t`深渊区已关闭：这张卡来自深渊区，它的脚本先不运行。在工坊的「源」里开启深渊区后恢复。`
    : card.workshopHeld === 'adult' ? t`成人内容已关闭：这张卡是成人内容，它的脚本先不运行。在工坊的设置里打开成人内容后恢复。`
      : t`工坊的记录这次没读到，这张卡的脚本先不运行；刷新页面再试。`
  return el('div', { class: 'regex-notice card-held-notice', role: 'note' }, [el('span', { class: 'regex-notice-icon', 'aria-hidden': 'true', html: NOTICE_ICON }), el('span', { class: 'regex-notice-text', text })])
}

function regexNotice({ id: chatId }, node, { own = false } = {}) {
  const seen = noticeSeen()
  // On a player's message: only for a plugin that wrote that message itself (第十二次复核 AA7), not every page held for the
  // chat's variables.
  const sources = (frameBlame.get(node.id) ?? []).filter(source => !seen.has(`${chatId}|${source.key}`) && (!own || source.nodes?.has(node.id)))
  if (!sources.length) return null
  const one = sources.length === 1 ? sources[0] : null
  // Each as what it is (第十次复核 Y8): several may be regex and plugins together.
  const named = source => source.kind === 'preset' ? t`预设「${source.name}」的正则`
    : source.kind === 'copy' ? t`从工坊来的正则「${source.name}」`
      : source.kind === 'unknown' ? t`没能读到的插件记录`
        : source.kind === 'plugin' ? (source.unknownWriter ? t`认不出来的插件写的内容` : source.gone ? t`一个已卸载的插件写的内容` : t`插件「${source.name}」写的内容`)
        : t`正则集「${source.name}」`
  // On a player's message it says 消息, not 回复 (第十三次复核).
  const text = own ? (!one ? t`这条消息里的界面用到了几样从工坊装的东西，脚本已关：${sources.map(named).join(t`、`)}`
    : one.unknownWriter ? t`写这条消息的插件认不出来，界面的脚本已关。`
      : one.gone ? t`这条消息里的界面可能用到了一个已卸载的插件写的内容（它是从工坊装的），脚本已关。`
        : t`这条消息里的界面可能用到了插件「${one.name}」写的内容（它是从工坊装的），脚本已关。`)
    : !one ? t`这条回复里的界面用到了几样从工坊装的东西，脚本已关：${sources.map(named).join(t`、`)}`
    : one.kind === 'unknown' ? t`没能读到哪些插件写过内容，界面先关脚本，连上后会自动恢复。`
    : one.kind === 'preset' ? t`这条回复里的界面被预设「${one.name}」里的正则改过，脚本已关。`
      : one.kind === 'copy' ? t`这条回复里的界面被从工坊来的正则「${one.name}」改过，脚本已关。`
        : one.kind === 'plugin' && one.unknownWriter ? t`这条回复里的界面可能用到了一个认不出来的插件写的内容，脚本已关。`
        : one.kind === 'plugin' && one.gone ? t`这条回复里的界面可能用到了一个已卸载的插件写的内容（它是从工坊装的），脚本已关。`
          : one.kind === 'plugin' ? t`这条回复里的界面可能用到了插件「${one.name}」写的内容（它是从工坊装的），脚本已关。`
            : t`这条回复里的界面被正则集「${one.name}」改过，脚本已关。`
  // A plugin gone with no file kept: trusted for this chat only (第十次复核 Y2).
  const trustLabel = !one ? t`都信任` : one.kind === 'preset' ? t`信任这个预设的正则` : one.kind === 'copy' ? t`信任这些正则` : one.kind === 'plugin' && one.thisChat ? t`这个对话里的都信任` : one.kind === 'plugin' ? t`信任这个插件` : t`信任这个正则集`
  // A file taken down as malicious, or from a source not read now (render.js regexTrust.held), has nothing to trust.
  const trustable = sources.some(source => source.print && !regexTrust.held(source.print, source.key))
  return el('div', { class: 'regex-notice', role: 'note', 'data-keys': sources.map(source => source.key).sort().join(' ') }, [
    el('span', { class: 'regex-notice-icon', 'aria-hidden': 'true', html: NOTICE_ICON }),
    // Held for a reason of the server's marks (render.js regexTrust.why): said, nothing to trust till it changes.
    el('span', { class: 'regex-notice-text', text: `${text}${heldNote(sources)}` }),
    el('span', { class: 'regex-notice-actions' }, [sources.some(source => source.print && regexTrust.why(source.print) === 'broken') ? el('button', { type: 'button', class: 'btn small', text: t`重新整理`, onclick: () => rebuildTrustMarks().catch(error => toast(error.message, 6000)) }) : null, !trustable ? null : el('button', {
      type: 'button', class: 'btn small primary', text: trustLabel, title: one?.thisChat ? t`写这些内容的插件已经卸载，也没有留下它的文件：信任后，这个对话里它写的内容和你自己的一样，界面照常运行脚本。只对这个对话有效。` : one?.kind === 'plugin' ? t`信任后，这个插件写进对话的内容和你自己的一样，界面照常运行脚本。可以在 设置 → 更多 → 插件 里收回。它更新后会再问。` : t`信任后，它拼出或改过的界面照常运行脚本，和你自己导入的正则一样。可以在正则管理或预设里收回。它更新后会再问。`,
      onclick: async () => {
        // As in 设置 and 已安装 (the reviewer's 第 1 条): what nobody reviewed is asked about first.
        if (!askUnreviewed(sources)) return
        await Promise.all(sources.map(source => regexTrust.trust(source.key, source.print)))
        dispatchEvent(new Event('agentTavernTrustChanged'))
      },
    }),
    el('button', {
      type: 'button', class: 'btn small ghost', text: t`知道了`, onclick: () => {
        localStorage.setItem(NOTICE_SEEN_KEY, JSON.stringify([...noticeSeen(), ...sources.map(source => `${chatId}|${source.key}`)].slice(-500)))
        renderChat()
      },
    })]),
  ])
}
/** What a notice adds when what it names is held for a reason of the server's marks (not a 下架: that one is plain). */
function heldNote(sources) {
  const reasons = new Set(sources.filter(source => source.print).map(source => regexTrust.why(source.print, source.key)))
  if (reasons.has('unknown') || reasons.has('device')) return t`暂时没读到安全记录，正在恢复。状态栏可能暂时没有数据，不用重新信任。`
  if (reasons.has('broken')) return t`安全记录损坏，工坊装的正则集、预设和插件先不能信任。`
  if (reasons.has('unread')) return t`它来自的源的清单没读到，先关着。`
  if (reasons.has('adult')) return t`成人内容已关闭。`
  if (reasons.has('abyss')) return t`深渊区已关闭。`
  if (reasons.has('blocked')) return t`工坊已将这个文件标记为恶意，不能信任。`
  if (sources.some(source => source.kind === 'plugin')) return t`状态栏可能因此没有数据。请先确认插件来源，再决定是否信任。`
  return ''
}
/**
 * Before trusting sources from the chat (its notice, the input box's): those not from an official source (render.js
 * regexTrust.reviewed: a third-party file, a copy out of one, a plugin gone) are asked about first, in the words 设置
 * and 已安装 use (regex.js unreviewedTrustQuestion). → whether to go on.
 */
function askUnreviewed(sources) {
  const asked = sources.filter(source => source.print && !regexTrust.held(source.print, source.key) && !regexTrust.reviewed(source.print))
  if (!asked.length) return true
  const nameOf = source => (source.kind === 'plugin' && (source.gone || source.unknownWriter) ? t`一个已卸载的插件` : source.name || t`它`)
  if (asked.length === 1) return confirm(unreviewedTrustQuestion(nameOf(asked[0]), asked[0].kind === 'plugin', regexTrust.gone(asked[0].print)))
  return confirm(t`${asked.map(source => t`「${nameOf(source)}」`).join(t`、`)}没有经过官方审核：没有人替你看过它们的代码。信任后，它们拼出或改过的界面会运行脚本，写进对话的内容和你自己的一样。确定都信任吗？`)
}
// A shield with its scripts off: the same one stroke as the app's other icons.
const NOTICE_ICON = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2.8 4 5v4.6c0 3.7 2.6 6.4 6 7.6 3.4-1.2 6-3.9 6-7.6V5z"/><path d="m7.6 10.2 1.6 1.6 3.2-3.4"/></svg>'

/**
 * The notices of a chat drawn: where the same sources hold a later message too, an earlier bar keeps its words and loses
 * its buttons (one place to trust; each held message still says why).
 */
function settleNotices(articles) {
  const later = new Set()
  for (const article of [...articles].reverse()) {
    for (const bar of article.querySelectorAll?.('.regex-notice[data-keys]') ?? []) {
      const keys = bar.dataset.keys.split(' ').filter(Boolean)
      bar.classList.toggle('echo', keys.length > 0 && keys.every(key => later.has(key)))
      for (const key of keys) later.add(key)
    }
  }
}

/** For the open chat: { hosts } when pictures by address wait for a click (the card's listed hosts load), else null. */
function pictureGuard(chat = ui.chat) {
  if (!chat) return null
  const card = ui.cards.find(one => one.id === chat.cardId)
  // Regex from the workshop the player trusts counts as their own here too.
  if (!card?.workshop && !workshopRegexIn(chat)) return null
  return { hosts: Array.isArray(card?.workshopHosts) ? card.workshopHosts : [] }
}

function storyPicture(src, alt) {
  const guard = pictureGuard()
  let host = ''
  try {
    host = new URL(src).hostname.toLowerCase()
  } catch {}
  if (!guard || (host && (guard.hosts.includes(host) || pictureSites().has(host)))) return pictureHtml(src, alt)
  const show = escapeHtml(t`显示这张图（来自 ${host || '?'}）`)
  const always = escapeHtml(t`总是显示这个网站的图`)
  return `<span class="story-picture-gate" data-src="${escapeHtml(src)}" data-alt="${escapeHtml(alt)}" data-host="${escapeHtml(host)}"><button type="button" class="btn small ghost" data-picture="show">${show}</button><button type="button" class="btn small ghost" data-picture="always">${always}</button></span>`
}

// A held picture shown, or its site always shown from now on (every held picture of it on the page with it).
document.addEventListener('click', event => {
  const button = event.target.closest?.('.story-picture-gate [data-picture]')
  if (!button) return
  const gate = button.closest('.story-picture-gate')
  const show = one => one.replaceWith(Object.assign(document.createElement('template'), { innerHTML: pictureHtml(one.dataset.src, one.dataset.alt) }).content)
  if (button.dataset.picture === 'always' && gate.dataset.host) {
    localStorage.setItem(PICTURE_SITES_KEY, JSON.stringify([...pictureSites(), gate.dataset.host].slice(-200)))
    for (const one of document.querySelectorAll('.story-picture-gate')) if (one.dataset.host === gate.dataset.host) show(one)
  } else show(gate)
})

const escapeHtml = text => text.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])

/** Minimal story markdown: paragraphs, **bold**, *italic*, highlighted dialogue. */
// 小白X conventions presets write for: [voice:情绪:台词] after a quoted line (its TTS reads it;
// here the quote is read, so the tag is noise), and a <small> block of numbered options.
const VOICE_TAG = /\[voice:[^\]:\n]*:[^\]\n]*\]/gi
const QUOTE_VOICE = /(“[^”\n]*”|「[^」\n]*」|"[^"\n]*")\s*\[voice:([^\]:\n]*):[^\]\n]*\]/gi
const CHOICE_LINE = /^(\s*)([1-9])\uFE0F?\u20E3\s*(\S.*)$/gm

// Tags left in story text after the regex scripts. SillyTavern renders inline formatting
// (<font color>, <b>, <br>…) and drops tags it does not know while keeping their text
// (<content>, <ai_last_output>…); so does this. Only a color survives as an attribute.
const INLINE_TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 's', 'del', 'ins', 'sub', 'sup', 'mark', 'big', 'center', 'q', 'code', 'ruby', 'rt', 'rp', 'br', 'hr', 'font', 'span'])
const STORY_TAG = /<(\/?)([A-Za-z][\w~:.-]*)([^<>]*)>/g
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\([\d\s.,%]+\))$/i
// Reasoning a model writes in its own tag (shared/vn.js FOLD_TAG), with no regex to hide it: folded, not spread over the page.
const FOLD_BLOCK = reasoningRegex([], { open: false, inner: true })
const FOLD_OPEN = openReasoning()
// A reply's own thinking tags too (the preset's custom reasoning format when it was written, plans/58): its folds.
/**
 * `text` with its thinking put as `fold(label, body)` gives: a reply's own tags (`tags`) by the shared reasoningSpans
 * (nested ones by their depth, one never closed to the end, as the server leaves them out of the story text); with
 * none, the built-in ones as they always were.
 */
const foldThinking = (text, tags, fold) => (tags?.length
  ? foldReasoning(text, tags, (body, span) => fold(span.open ? t`思考中…` : t`思考过程`, body), { open: true })
  : String(text ?? '').replace(FOLD_BLOCK, (_, tag, body) => fold(t`思考过程`, body)).replace(FOLD_OPEN, (_, tag, body) => fold(t`思考中…`, body)))
// A fold's tag by its name alone (出字效果 passes over what is folded away).
const FOLD_NAME = new RegExp(`^(?:${FOLD_TAG})$`, 'i')

function inlineTag(closing, name, attrs) {
  const tag = name.toLowerCase()
  if (!INLINE_TAGS.has(tag)) return ''
  if (tag === 'br' || tag === 'hr') return closing ? '' : `<${tag}>`
  if (closing) return tag === 'font' ? '</span>' : `</${tag}>`
  const color = tag === 'font' ? /\bcolor\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1] : tag === 'span' ? /color\s*:\s*([^;"']+)/i.exec(attrs)?.[1]?.trim() : ''
  const style = color && SAFE_COLOR.test(color) ? ` style="color:${color}"` : ''
  return `<${tag === 'font' ? 'span' : tag}${style}>`
}

/** @param options.partial - the reply is still being written: a mark at its end may be half-typed. */
/** A 直连对话 reply: Markdown rather than a story, with its thinking folded as a story's is. */
function renderAnswer(text, reasoningTags = []) {
  const folded = (label, body) => (body.trim() ? `<details class="fold"><summary>${label}</summary><div>${escapeHtml(body.trim()).replace(/\n+/g, '<br>')}</div></details>` : '')
  const source = String(text ?? '')
  if (reasoningTags?.length) {
    let html = ''
    let last = 0
    for (const span of reasoningSpans(source, reasoningTags, { open: true })) {
      html += markdownHtml(source.slice(last, span.start)) + folded(span.open ? t`思考中…` : t`思考过程`, source.slice(span.inner, span.close))
      last = span.end
    }
    return html + markdownHtml(source.slice(last))
  }
  let html = ''
  let last = 0
  for (const match of source.matchAll(FOLD_BLOCK)) {
    html += markdownHtml(source.slice(last, match.index)) + folded(t`思考过程`, match[2])
    last = match.index + match[0].length
  }
  const rest = source.slice(last)
  const open = FOLD_OPEN.exec(rest)
  return html + (open ? markdownHtml(rest.slice(0, open.index)) + folded(t`思考中…`, open[2]) : markdownHtml(rest))
}

/** A reply as it is being written. */
// The reply being written, its thinking folded by this turn's tags (the preset's custom reasoning format: the start says them).
const liveTags = chat => (chat ? ui.busy.get(chat.id)?.reasoningTags ?? [] : [])
const liveHtml = (chat, text, tags = liveTags(chat)) => (chat?.cardId === DIRECT_CARD ? renderAnswer(streamingText(text), tags) : renderStory(streamingText(text), { partial: true, group: groupFor(chat), reasoningTags: tags }))

/**
 * 群聊显示 (plans/27): where the chat has it on, who its card's cast are and their faces (card-art.js cast), for the lines
 * they say to be drawn as bubbles; null where it is off, or while the card's pictures are asked for (the chat is drawn
 * again once they are).
 */
function groupFor(chat) {
  if (!chat?.group || chat.cardId === DIRECT_CARD) return null
  return cardArt.cast(ui.cards.find(card => card.id === chat.cardId), chat)
}

function renderStory(text, options) {
  const timing = perf.start('markdown')
  try {
    return storyHtml(text, options)
  } finally {
    timing()
  }
}

/** @param options.group - 群聊显示: groupFor(), the lines someone says drawn as bubbles. */
function storyHtml(text, { partial = false, group = null, reasoningTags = [] } = {}) {
  const folds = []
  // A fold's place is held by a private-use character the text cannot bring in (it is taken out first).
  const fold = (label, body) => (body.trim() ? `\n\n\uE020${folds.push({ label, body: body.trim() }) - 1}\uE020\n\n` : '')
  // A picture by its address (an opening's ![](https://…), <img>): held the same way, shown where it was.
  const pictures = []
  // 卡的 CG (【CG|组名】): a row of its pictures where the line was, filled in once the page has the card's list
  // (showStoryCgs). Held the same way, as a paragraph of its own.
  const cgs = []
  const marked = String(text ?? '').replace(/[\uE020\uE022\uE023\uE024]/g, '').replace(STORY_CG, (_, name) => `\n\n\uE023${cgs.push(name.trim()) - 1}\uE023\n\n`)
  // 视觉小说格式: 【名字|表情】 before a line shows as the name (drawn by CSS, so reading aloud skips it); 【效果|…】 goes.
  let held = takePictures(marked, (src, alt) => `\uE022${pictures.push([src, alt]) - 1}\uE022`)
  // 群聊显示: each line someone says taken out to a paragraph of its own, to be drawn as a bubble; the thinking folded first,
  // so that what is quoted in it stays there.
  let bubbles = null
  if (group) {
    held = foldThinking(held, reasoningTags, fold)
    const split = withBubbles(held, group, { partial })
    if (split) ({ text: held, bubbles } = split)
  }
  let source = markSpeakers(held, name => `${name}`, { partial })
    // A voice tag right after a line keeps its emotion for reading aloud (marked, then put on the line's span).
    .replace(QUOTE_VOICE, (_, quote, emotion) => (emotion.trim() ? `${quote}${emotion.trim()}` : quote))
    .replace(VOICE_TAG, '')
    .replace(/<\/?small>/gi, '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    // An HTML comment is the card's own mark (an opening's <!-- dasheng-opening --> where its program draws): SillyTavern
    // never shows one.
    .replace(/<!--[\s\S]*?-->/g, '')
  source = foldThinking(source, reasoningTags, fold)
  let html = ''
  let last = 0
  for (const match of source.matchAll(STORY_TAG)) {
    html += escapeHtml(source.slice(last, match.index)) + inlineTag(match[1], match[2], match[3])
    last = match.index + match[0].length
  }
  html = (html + escapeHtml(source.slice(last)))
    .replace(/([^\n]*)/g, '<span class="speaker" data-name="$1"></span>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+?)\*/g, '$1<em>$2</em>')
    .replace(/(“[^”\n]*”|「[^」\n]*」|&quot;[^&\n]*?&quot;)/g, '<span class="q">$1</span>')
    .replace(/<span class="q">([^<]*)<\/span>([^<]*)/g, '<span class="q" data-emotion="$2">$1</span>')
    // Still being written, a line already in quotes is lamp-coloured already, not ink that changes as it closes.
    .replace(/(“[^”\n]*|「[^」\n]*)$/, line => (partial ? `<span class="q">${line}</span>` : line))
    .replace(/[^]*/g, '')
    .replace(CHOICE_LINE, (_, indent, n, body) => `${indent}<button type="button" class="choice" data-choice="${body.replace(/<[^>]+>/g, '').replace(/"/g, '&quot;')}"><b>${n}</b><span class="choice-text">${body}</span></button>`)
  return html
    .split(/\n{2,}/)
    .map(p => {
      const folded = folds[/^\uE020(\d+)\uE020$/.exec(p.trim())?.[1]]
      const bubble = bubbleAt(p, bubbles)
      if (bubble) p = bubble.rest
      if (folded) {
        const { label, body } = folded
        return `<details class="fold"><summary>${label}</summary><div>${escapeHtml(body).replace(/\n+/g, '<br>')}</div></details>`
      }
      // A line that held only a dropped tag leaves nothing behind; one holding only
      // formatting tags (<font> on its own line) joins the text next to it.
      const lines = []
      let carry = ''
      for (const line of p.split('\n')) {
        if (line.replace(/<[^>]*>/g, '').trim() || /<(br|hr)>/.test(line)) {
          lines.push(carry + line)
          carry = ''
        } else {
          carry += line.trim()
        }
      }
      if (carry && lines.length) lines[lines.length - 1] += carry
      // Option buttons are blocks already: a line break next to one only adds an empty line.
      const isChoice = line => line.trimStart().startsWith('<button type="button" class="choice"')
      const body = lines.reduce((out, line, i) => (i === 0 ? line : out + (isChoice(lines[i - 1]) || isChoice(line) ? '' : '<br>') + line), '')
      if (bubble) return bubbleHtml(bubble.beat, body, group, escapeHtml)
      return lines.length ? `<p>${body}</p>` : ''
    })
    .join('')
    .replace(/\uE022(\d+)\uE022/g, (_, i) => (pictures[i] ? storyPicture(...pictures[i]) : ''))
    .replace(/(?:<p>)?\uE023(\d+)\uE023(?:<\/p>)?/g, (_, i) => (cgs[i] ? `<div class="story-cg" data-cg="${escapeHtml(cgs[i])}"></div>` : ''))
}

// \u3010CG|\u7EC4\u540D\u3011 as web/vn.js reads it.
const STORY_CG = /\u3010\s*(?:CG|cg|\u63D2\u56FE|\u4E8B\u4EF6\u56FE)\s*[|\uFF5C]\s*([^\u3010\u3011\n]{1,40}?)\s*\u3011/g // i18n-ignore: the marks' own words

/**
 * The rows a reply's \u3010CG|\u7EC4\u540D\u3011 left (storyHtml), filled with the card's pictures of that group; a name the card has
 * no group for leaves nothing. A picture opens the group full screen from it (game-look.js playCg).
 */
async function showStoryCgs(root, cardId) {
  const rows = [...root.querySelectorAll('.story-cg[data-cg]:empty')]
  if (!rows.length || !cardId) return
  const groups = (await vnUi.cgsShown(cardId)).filter(group => group.pictures?.length && !heldGroup(group))
  for (const row of rows) {
    const group = matchScene(row.dataset.cg, groups)
    if (!group) continue
    const urls = group.pictures.map(picture => vnUi.cgSrc(cardId, picture))
    row.replaceChildren(...urls.map((url, i) => {
      // \u52A8\u6001 CG: a video shows its first frame and plays while pointed at; full screen it loops (playCg).
      const video = isVideoCg(url)
      const image = video ? videoThumb(url) : el('img', { src: url, alt: '', loading: 'lazy' })
      if (!video) image.addEventListener('load', () => image.parentElement?.classList.toggle('tall', image.naturalHeight > image.naturalWidth), { once: true })
      const button = el('button', { type: 'button', title: t`${group.name}\uFF08\u70B9\u5F00\u5168\u5C4F\uFF09`, onclick: () => playCg({ name: group.name, motion: group.motion, urls }, { start: i }) }, [image, i === 0 ? el('b', { text: group.name }) : null])
      return video ? hoverPlay(button) : button
    }))
  }
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue
    if (key === 'class') node.className = value
    else if (key === 'html') node.innerHTML = value
    else if (key === 'text') node.textContent = value
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else node.setAttribute(key, value === true ? '' : value)
  }
  for (const child of [].concat(children)) if (child) node.append(child)
  return node
}

// Cards whose picture changed in this page (创作角色卡 saving again): their URL skips the cached one.
const avatarVersions = new Map()

// The small copy of a card's avatar (server/avatar-thumb.mjs): the picture itself is the whole card file.
function avatarThumb(card) {
  const changed = avatarVersions.get(card.id)
  return `/api/cards/${card.id}/avatar?thumb=1${card.avatarVersion ? `&v=${card.avatarVersion}` : ''}${changed ? `&t=${changed}` : ''}`
}
// Those shown once: drawn at once when the list is drawn again, the others only as they come near the view.
const avatarsShown = new Set()

function avatarFor(card) {
  // Not a picture of its own to drag: the card it is on is dragged (拖拽排序).
  if (card?.hasAvatar) {
    const src = avatarThumb(card)
    return el('img', { class: 'avatar', loading: avatarsShown.has(src) ? null : 'lazy', onload: () => avatarsShown.add(src), src, alt: '', draggable: 'false' })
  }
  return el('span', { class: 'avatar', text: (card?.name ?? '?').slice(0, 1) })
}

const fmt = n => (n ?? 0).toLocaleString(locale)

/** "刚刚", "12 分钟前", "昨天", "3 天前", then the date. */
function ago(iso) {
  const ms = Date.now() - new Date(iso).getTime()
  const min = Math.floor(ms / 60000)
  if (min < 1) return t`刚刚`
  if (min < 60) return t`${min} 分钟前`
  const hours = Math.floor(min / 60)
  if (hours < 24) return t`${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days === 1) return t`昨天`
  if (days < 7) return t`${days} 天前`
  return new Date(iso).toLocaleDateString(locale, { month: 'numeric', day: 'numeric' })
}

// ─── Left pane ──────────────────────────────────────────────────────────
// ─── Card list: groups and the archive ─────────────────────────────────
// Cards without a group come first, then each group (folded or open, remembered
// on this device), then the archive, folded unless asked for.
const FOLDED_KEY = 'cicatavern.foldedCardGroups'
const foldedGroups = new Set(
  (() => {
    try {
      return JSON.parse(localStorage.getItem(FOLDED_KEY) || '[]')
    } catch {
      return []
    }
  })(),
)
function saveFolded() {
  try {
    localStorage.setItem(FOLDED_KEY, JSON.stringify([...foldedGroups]))
  } catch {
    // Private windows: folding lasts for this page only.
  }
}

function toggleGroup(name, archive) {
  // While searching (or showing only favorites) every group is open; folding waits until that ends.
  if (searchTerms(cardQuery).length || favoritesOnly) return
  if (archive) ui.archiveOpen = !ui.archiveOpen
  else {
    foldedGroups.has(name) ? foldedGroups.delete(name) : foldedGroups.add(name)
    saveFolded()
  }
  renderCards()
}

/** Names of the groups in use, in a stable order. */
// In the order they were dragged into (拖动分组); the others after them, by name.
const compareGroups = (a, b) => a.localeCompare(b, 'zh-CN')
const cardGroups = () => orderedGroups(ui.cards, ui.groupOrder, compareGroups)

// 搜索角色卡 (the box above the list): only the cards whose name, tags, group or
// author have every word show, in every group and the archive opened for it;
// emptied, the list folds as it was.
let cardQuery = ''
const compareNames = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }).compare
const SORT_KEY = 'cicatavern.cardSort'
const VISITS_KEY = 'cicatavern.cardVisits'
let cardSort = 'manual'
const visits = new Map()
const lastActivity = new Map()
const visitKey = id => VISITS_KEY + '.' + id
let sizes = new Map()
let sizeRequest = 0
let activityRequest = 0
let activityStale = false
try {
  const mode = localStorage.getItem(SORT_KEY)
  if (['name', 'recent', 'size'].includes(mode)) cardSort = mode
} catch {}

// Each card has its own key so tabs visiting different cards never overwrite one another.
function setVisit(id, stamp) {
  if (Number.isSafeInteger(stamp) && stamp > 0 && stamp <= Date.now() && id !== DIRECT_CARD) visits.set(id, stamp)
  else visits.delete(id)
}
function forgetVisit(id) {
  visits.delete(id)
  try { localStorage.removeItem(visitKey(id)) } catch {}
}
window.addEventListener('storage', event => {
  if (event.key === null) visits.clear()
  else if (event.key.startsWith(VISITS_KEY + '.')) setVisit(event.key.slice(VISITS_KEY.length + 1), Number(event.newValue))
  else return
  if (cardSort === 'recent') renderCards()
})

const recentTime = id => recentStamp(visits.get(id), lastActivity.get(id))
function visitChat(id) {
  if (!id || id === DIRECT_CARD) return
  const stamp = Date.now()
  visits.set(id, stamp)
  try { localStorage.setItem(visitKey(id), String(stamp)) } catch {}
  if (cardSort === 'recent') renderCards()
}

function updateActivity(chats, cardId = null) {
  if (cardId) {
    // A pending whole-list snapshot predates this card's response.
    activityRequest++
    lastActivity.delete(cardId)
  } else lastActivity.clear()
  for (const chat of chats) {
    const id = chat.cardId
    if (!id || id === DIRECT_CARD || chat.trial) continue
    const time = Date.parse(chat.updatedAt)
    lastActivity.set(id, Math.max(lastActivity.get(id) ?? 0, Number.isFinite(time) ? time : 0))
  }
  if (cardId && !lastActivity.has(cardId) && visits.has(cardId)) forgetVisit(cardId)
}

async function refreshActivity() {
  const request = ++activityRequest
  const chats = await api('/api/chats').catch(() => null)
  if (!chats || request !== activityRequest) return
  activityStale = false
  updateActivity(chats)
  for (const id of visits.keys()) if (!lastActivity.has(id)) forgetVisit(id)
  if (cardSort === 'recent') renderCards()
}

// Keep the last good order during refresh. Unknown and zero are deliberately distinct.
let sizeStatus = 'loading'
let sizesUnsupported = false
async function loadCardSizes() {
  if (cardSort !== 'size' || sizesUnsupported) return
  const request = ++sizeRequest
  sizeStatus = 'loading'
  const retry = { text: t`重试`, run: () => { if (cardSort === 'size') loadCardSizes() } }
  try {
    const [result, { sizeText }] = await Promise.all([api('/api/storage/card-sizes'), import('/storage.js')])
    if (request !== sizeRequest || cardSort !== 'size') return
    if (result.busy || !Array.isArray(result.cards)) throw new Error()
    const next = new Map()
    for (const { id, own } of result.cards) {
      if (Number.isSafeInteger(own) && own >= 0) next.set(id, { bytes: own, label: sizeText(own) })
    }
    sizes = next
    sizeStatus = 'ready'
    if (ui.cards.some(card => !next.has(card.id))) toast(t`部分角色卡的大小暂时读不到，已放在各组末尾。`, 6000, { action: retry })
  } catch (error) {
    if (request !== sizeRequest || cardSort !== 'size') return
    sizeStatus = 'failed'
    sizesUnsupported = error?.status === 404
    if (sizesUnsupported) toast(t`当前后台不支持按大小排序，请更新并重启后台服务。`, 8000)
    else toast(t`读取角色卡大小失败，保留原来的顺序。`, 6000, { action: retry })
  }
  renderCards()
}

function cardSortLabel(id) {
  if (cardSort === 'size') {
    const fallback = sizeStatus === 'loading' ? '…' : sizeStatus === 'failed' ? t`大小读取失败` : t`大小未知`
    return (sizes.get(id)?.label ?? fallback) + ' · '
  }
  if (cardSort === 'recent' && recentTime(id)) return ago(recentTime(id)) + ' · '
  return ''
}
const cardText = card => [card.name, card.group, card.creator, ...(card.tags ?? [])].filter(Boolean).join('\n')

// 只看收藏 (the star next to the search box), remembered on this device like folded groups.
const FAVORITES_KEY = 'cicatavern.favoritesOnly'
let favoritesOnly = (() => {
  try {
    return localStorage.getItem(FAVORITES_KEY) === '1'
  } catch {
    return false
  }
})()

// ui.cards comes in the list's own order (拖拽排序); pinned cards (置顶) go above everything but the
// archive, out of their groups, and each part keeps that order.
let redrawAfterDrag = false
function renderCards() {
  const list = $('card-list')
  // A late summary must not detach the rows held by the active drag.
  if (list.classList.contains('sorting')) {
    redrawAfterDrag = true
    return
  }
  redrawAfterDrag = false
  const terms = searchTerms(cardQuery)
  const model = cardRows(ui.cards, {
    include: card => (!favoritesOnly || card.favorite) && (!terms.length || matchesTerms(cardText(card), terms)),
    mode: cardSort, compareNames, timeOf: recentTime, bytesOf: id => sizes.get(id)?.bytes,
    groupOrder: ui.groupOrder, compareGroups, foldedGroups, archiveOpen: ui.archiveOpen,
    filtering: terms.length > 0 || favoritesOnly, direct: ui.features?.direct,
  })
  renderCardList(list, model, {
    activeId: ui.cardId, workshopCards: ui.workshopCards, workshopSame: ui.workshopSame,
    empty: !ui.cards.length, cardQuery, searching: terms.length > 0, favoritesOnly,
    el, avatarFor, cardSortLabel, selectCard, openCardMenu, openGroupMenu, toggleGroup,
  })
  reflectCardSelection()
}

function reflectCardSelection() {
  $('new-chat').disabled = !ui.cardId
  $('import-story').disabled = !ui.cardId
  $('import-story-label').setAttribute('aria-disabled', String(!ui.cardId))
  markPendingRows()
  renderDirect()
}

// ─── 直连对话 ─────────────────────────────────────────────────────────
// Talking to the model with no card: a chat on the hidden card, with nothing of a story around it. With no card at
// all it is what the box writes to.
const canDirect = () => Boolean(ui.features?.direct) && (ui.cardId === DIRECT_CARD || !ui.cards.length)
let fitPlaceholder = () => {}

function renderDirect() {
  const on = canDirect()
  document.body.classList.toggle('direct-chat', on)
  $('direct-attach').hidden = !on
  fitPlaceholder()
  renderDirectTip()
  renderDirectFiles()
}

/**
 * With no chat to show: 三步开始 (web/start.js) until there is a model, a card and a chat with one, then a word on what to
 * do. Whoever has a 直连对话 open and a model to answer it needs no steps.
 */
function showEmpty() {
  const direct = canDirect()
  const steps = ui.chat && ui.models.length ? null : startSteps(el, { // Not read yet: no step is asked for that may be done.
    model: !catalog.revision || ui.models.length > 0, card: ui.cards.length > 0, chat: lastActivity.size > 0 }, {
    model: () => providersUi.open(),
    workshop: () => workshopUi.open(),
    importCard: () => $('import-input').click(),
    // Beside a card without a chat its own; elsewhere the first card's.
    chat: guard(async () => {
      if (!ui.cards.some(card => card.id === ui.cardId)) await selectCard(ui.cards[0].id)
      if (!ui.chat) await newChat()
    }),
    guide: chapter => openManual({ chapter }),
  })
  EMPTY.querySelector('.empty-title').textContent = direct ? t`不用角色卡，直接在下面输入就能和模型聊天。` : EMPTY_WORDS[0]
  EMPTY.querySelector('.muted').textContent = direct ? t`可以开联网搜索，也可以附文本文件。想玩角色扮演，在左边导入或创作一张角色卡。` : EMPTY_WORDS[1]
  // Words alone need only the first step.
  EMPTY.classList.toggle('under-steps', Boolean(steps))
  $('transcript').replaceChildren(...[steps, !steps || (direct && ui.models.length) ? EMPTY : null].filter(Boolean))
}

/** 目前还没有角色卡: while the first words of a chat are written, for someone with no card at all. */
function renderDirectTip() {
  const started = ui.chat?.path.some(node => node.role === 'user')
  $('direct-tip').hidden = !(canDirect() && !ui.cards.length && !ui.directTipClosed && !started && $('input').value.trim())
}

function renderDirectFiles() {
  const box = $('direct-files')
  const files = canDirect() ? ui.directFiles : []
  box.hidden = !files.length
  box.replaceChildren(...(files.length ? referenceChips(el, files, {
    label: t`这条消息带上：`,
    open: item => {
      ui.directReading = ui.directReading === item.id ? '' : item.id
      renderDirectFiles()
    },
    drop: item => {
      ui.directFiles = ui.directFiles.filter(other => other !== item)
      renderDirectFiles()
    },
  }) : []))
  const reading = files.find(item => item.id === ui.directReading)
  $('direct-file-text').hidden = !reading
  $('direct-file-text').replaceChildren(...(reading ? [el('pre', { text: reading.text })] : []))
}

const addDirectFiles = guard(async () => {
  const picked = [...$('direct-file').files]
  $('direct-file').value = ''
  for (const file of picked) {
    const body = await referenceBody(file)
    ui.directFiles.push(await api('/api/forge/references', { method: 'POST', body: { ...body, direct: true, have: ui.directFiles.map(item => item.chars) } }))
    renderDirectFiles()
  }
})

/** The chat the box writes to when there is none open yet. */
async function openDirectChat() {
  if (ui.cardId !== DIRECT_CARD) await selectCard(DIRECT_CARD)
  if (ui.chat) return
  if (ui.cardId !== DIRECT_CARD || navigation.pending) return
  await openCreatedChat(() => api('/api/chats', { method: 'POST', body: { cardId: DIRECT_CARD } }))
}

function renderChats() {
  const list = $('chat-list')
  list.replaceChildren(
    ...ui.chats.map(chat =>
      el('li', { class: chat.id === ui.chat?.id ? 'active' : '', onclick: () => openChat(chat.id) }, [
        el('div', { class: 'item-main' }, [
          el('div', { class: 'item-title' }, [chat.title, ui.busy.has(chat.id) ? el('span', { class: 'busy-dot', title: t`正在生成` }) : null]),
          el('div', { class: 'item-sub', text: t`${ago(chat.updatedAt)}　${chat.turns} 轮　${blockShown(chat.preview)}` }),
        ]),
        // 琉璃 on a touch screen: one ⋯ as on a card's row, in place of the three after it (style.css .chat-more).
        el('button', { class: 'item-del item-edit item-more chat-more', title: t`更多`, 'aria-label': t`更多`, text: '⋯', onclick: event => { event.stopPropagation(); chatMenu(event.currentTarget, chat) } }),
        document.documentElement.dataset.edition === 'android' && !android?.saveDownload
          ? null
          : el('button', { class: 'item-del item-edit', title: t`导出这段对话：对话包、SillyTavern 对话记录，或文本、Markdown 文件`, text: '⇩', onclick: event => {
              event.stopPropagation()
              chatExportMenu(event.currentTarget, chat)
            } }),
        el('button', { class: 'item-del item-edit', title: t`重命名`, text: '✎', onclick: event => { event.stopPropagation(); renameChat(chat) } }),
        el('button', { class: 'item-del', title: t`删除对话`, text: '✕', onclick: event => { event.stopPropagation(); deleteChat(chat) } }),
      ]),
    ),
  )
  if (ui.cardId && ui.chats.length === 0) list.append(el('li', { class: 'muted small', text: t`还没有对话，点「新对话」` }))
  markPendingRows()
}

async function refreshCards() {
  // A server older than 拖动分组 has no group order: the groups go by name.
  const [cards, groups] = await Promise.all([api('/api/cards'), api('/api/cards/group-order').catch(() => ({ names: [] }))])
  const ids = new Set(cards.map(card => card.id))
  for (const id of visits.keys()) if (!ids.has(id)) forgetVisit(id)
  for (const id of ids) {
    if (visits.has(id)) continue
    try { setVisit(id, Number(localStorage.getItem(visitKey(id)))) } catch {}
  }
  ui.cards = cards
  ui.cardsRead = true
  if (cardSort === 'size') loadCardSizes()
  ui.groupOrder = groups.names
  resetWorkshopGrants(cards)
  // The card is gone, and its own chat with it; a chat of another card (or a direct one) stays open.
  if (ui.cardId && ui.cardId !== DIRECT_CARD && !ui.cards.some(c => c.id === ui.cardId)) {
    clearCard({ keepChat: Boolean(ui.chat) && ui.chat.cardId !== ui.cardId })
  }
  renderCards()
}

// 工坊: apps before this one had an update that can do more forget the card's 调用模型 and 联网 answers, by a count on the
// card (grantsEpoch), which another device with such an app still raises: heard here once each. This app raises none.
const GRANTS_SEEN = 'cicatavern.workshop.grants'
function resetWorkshopGrants(cards) {
  let seen = {}
  try {
    seen = JSON.parse(localStorage.getItem(GRANTS_SEEN) || '{}') || {}
  } catch {}
  let changed = false
  for (const card of cards) {
    const epoch = Number(card.grantsEpoch) || 0
    if (epoch <= (Number(seen[card.id]) || 0)) continue
    framePermissions.decide(card.id, 'generate', null)
    const kept = framePermissions.of(card.id)
    for (const kind of ['relay', 'local']) for (const origin of Object.keys(kept[kind] ?? {})) framePermissions.decide(card.id, kind, null, origin)
    seen[card.id] = epoch
    changed = true
  }
  if (changed) {
    try {
      localStorage.setItem(GRANTS_SEEN, JSON.stringify(seen))
    } catch {}
  }
}

// ui.cardId / ui.chat describe the committed view, not the target still loading.
const navigation = createNavigation({
  onPending: setPendingNavigation,
  onRetry(error, cardId, chatId) {
    toast(error.message, 8000, { action: { text: t`重试`, run: () => selectCard(cardId, { chatId }) } })
  },
  mismatch: () => new Error(t`对话与所选角色卡不一致，请重新选择。`),
})
const { navigate, cancel: cancelNavigation } = navigation
function setPendingNavigation(intent) {
  if (intent && intent.cardId !== ui.cardId) pendingEditor?.interrupt()
  // The previous conversation stays visible; never rerender it just to lock it (edits and scroll).
  const waiting = Boolean(intent)
  markPendingRows(intent)
  for (const id of ['transcript', 'state-editor', 'edit-state', 'new-chat']) $(id).inert = waiting
  $('transcript').setAttribute('aria-busy', String(waiting))
  $('send').disabled = waiting || (!ui.chat && !canDirect()) || ui.generating || ui.turnNeedsRefresh || Boolean(ui.chat?.book || ui.chat?.noticeEdited)
}

// The row being opened shows that the click was taken; `.active` moves only on commit.
// Rows are redrawn while a navigation waits, so both lists call this again.
function markPendingRows(intent = navigation.pending) {
  const card = intent && intent.cardId !== ui.cardId ? intent.cardId : null
  const chat = intent && !card && intent.chatId !== ui.chat?.id ? intent.chatId : null
  for (const row of $('card-list').children) {
    row.classList.toggle('pending', Boolean(card) && (card === DIRECT_CARD ? row.classList.contains('direct-item') : row.dataset.id === card))
  }
  // renderChats draws one row per ui.chats entry, in order.
  for (const [i, row] of [...$('chat-list').children].entries()) row.classList.toggle('pending', Boolean(chat) && ui.chats[i]?.id === chat)
}

/** @param options.keepChat - the open chat is not this card's: it stays, with its rules and frame data. */
function clearCard({ keepChat = false } = {}) {
  ui.cardId = null
  ui.chats = []
  $('card-info').textContent = ''
  mediaUi.setCard(null)
  if (keepChat) return renderChats()
  ui.frameInfo = {}
  installRules(null)
  setChat(null)
}

let chatListRequest = 0
async function refreshChats() {
  const request = ++chatListRequest
  const id = ui.cardId
  const chats = id ? await api(`/api/chats?cardId=${id}`) : []
  if (id !== ui.cardId || request !== chatListRequest) return
  ui.chats = chats
  if (id) {
    updateActivity(chats, id)
    if (cardSort === 'recent') renderCards()
  }
  renderChats()
}

/**
 * @param options.byHand - picked in the list: a card with no chat yet then asks whether to start one.
 * @param options.held - { chatId, title }: a chat whose opening held the page last time, not opened by itself (正则限时).
 */
const selectCard = guard(async (id, { byHand = false, held = null, chatId = '' } = {}) => {
  const recorded = perf.begin('switch', ui.cards.find(card => card.id === id)?.name ?? id)
  try {
    await navigate(id, chatId, intent => showCard(id, byHand, held, intent), { visit: byHand || Boolean(chatId) })
  } finally {
    recorded()
  }
})

async function showCard(id, byHand, held, intent, restoring = false) {
  const [chats, card] = await Promise.all([api(`/api/chats?cardId=${id}`), api(`/api/cards/${id}`)])
  if (!intent.current()) return
  const first = chats[0]
  // A chat asked for by id that this card no longer has (deleted meanwhile): its latest one instead.
  if (!chats.some(chat => chat.id === intent.chatId)) {
    if (restoring) return
    intent.chatId = first?.id ?? ''
  }
  const target = intent.chatId
  if (first && (restoring ? target : first.id) === held?.chatId) {
    commitSelection(intent, { card, chats })
    await recoverHeldChat(held.chatId, chats.find(c => c.id === held.chatId)?.title ?? held.title, held.fresh, intent)
  } else if (target) {
    await showChat(target, intent, { card, chats })
  } else {
    commitSelection(intent, { card, chats })
    // Straight to a direct chat; other cards offer an opening first.
    if (byHand && (id === DIRECT_CARD || (await dialogAnswer($('start-dialog'), 'no')) === 'yes') && intent.current()) await newChat()
  }
}

// No await between choosing the card and publishing the conversation it owns.
function commitSelection(intent, { card, chats, view = null, info, game }) {
  const cardId = card?.id ?? ui.cardId
  if (!navigation.accept(intent, cardId, view, info)) return
  if (card) {
    ui.cardId = card.id
    ui.cardDetails.set(card.id, card)
    mediaUi.setCard(card.id)
    const chosen = ui.cards.find(item => item.id === card.id)
    const reveal = chosen?.archived ? !ui.archiveOpen : chosen?.group && foldedGroups.has(chosen.group)
    if (chosen?.archived) ui.archiveOpen = true
    else if (chosen?.group && foldedGroups.delete(chosen.group)) saveFolded()
    showCardInfo(card)
    // Don't recreate every avatar and menu just to move the active highlight.
    // Recent order is drawn once below, after both the list and visit stamp.
    if (cardSort !== 'recent') {
      if (reveal || $('card-list').querySelector('.group-current')) renderCards()
      else {
        for (const row of $('card-list').children) {
          row.classList.toggle('active', card.id === DIRECT_CARD ? row.classList.contains('direct-item') : row.dataset.id === card.id)
        }
        reflectCardSelection()
      }
    }
  }
  if (chats) {
    chatListRequest++
    ui.chats = chats
    updateActivity(chats, cardId)
  }
  ui.frameInfo = view ? { ...info, chatId: view.id } : {}
  installRules(view?.cardId ?? null, game)
  if (view) {
    followServerTurn(view)
    markOpening(view)
  }
  setChat(view, { select: true })
  if (view) visitedChat(view.id)
  if (view && intent.visit && intent.current() && cardId !== DIRECT_CARD) visitChat(cardId)
  else if (chats && cardSort === 'recent') renderCards()
  closeDrawers()
}

/** The chosen card's author, tags, notes and scripts, under the card list. */
function showCardInfo(card) {
  $('card-info').textContent = [
    card.creator && t`作者：${card.creator}`,
    card.tags?.length && t`标签：${card.tags.join(t`、`)}`,
    card.creatorNotes,
    card.regexScripts ? t`正则脚本 ${card.regexScripts} 条（已生效；设置 → 写作 → 正则 里可以开关和修改）` : '',
    card.helperScripts ? (card.hasSchema ? t`酒馆助手脚本 ${card.helperScripts} 个（MVU 和变量规则已内置；哪些在这里运行见「检查这张卡」）` : t`酒馆助手脚本 ${card.helperScripts} 个（MVU 已内置；哪些在这里运行见「检查这张卡」）`) : '',
  ].filter(Boolean).join('\n\n') || '—'
}

// ─── A small menu next to a button ─────────────────────────────────────
// entries: { label, onClick, danger, current, checked, hint, icon, sub, busy } | { header } | { line } | '-'. `icon`: one of
// ACTION_ICONS before the label, `sub` a line under it; `busy`: not while a turn is being written; `line`: words, to read;
// `node`: something of the caller's own, which leaves the menu open.
let openMenu = null
let menuAnchor = null
function closeMenu() {
  openMenu?.remove()
  openMenu = null
  menuAnchor?.setAttribute('aria-expanded', 'false')
  menuAnchor?.closest('.msg-tools, .reply-acts')?.classList.remove('held')
  menuAnchor = null
}
/** One entry drawn; `pick(entry)` when it is chosen. */
function menuEntry(entry, pick) {
  if (entry === '-') return el('hr')
  if (entry.header) return el('div', { class: 'pop-head', text: entry.header })
  if (entry.line) return el('p', { class: 'pop-line', text: entry.line })
  if (entry.node) return entry.node
  // `checked` (true or false): an option the entry turns on and off.
  const box = typeof entry.checked === 'boolean'
  const off = entry.current || (entry.busy && ui.generating)
  return el(
    'button',
    { type: 'button', role: box ? 'menuitemcheckbox' : 'menuitem', 'aria-checked': box ? String(entry.checked) : null, class: [entry.danger ? 'danger' : '', entry.current ? 'current' : ''].filter(Boolean).join(' '), disabled: off, title: entry.hint, onclick: () => pick(entry) },
    entry.icon
      ? [el('span', { class: 'pop-icon', html: ACTION_ICONS[entry.icon] }), el('span', { class: 'pop-words' }, [el('span', { text: entry.label }), entry.sub ? el('small', { text: entry.sub }) : null])]
      : [entry.current ? '✓ ' : box ? (entry.checked ? '☑ ' : '☐ ') : '', entry.label],
  )
}
function runEntry(entry) {
  if (entry.busy && ui.generating) return toast(t`正在生成，稍后再试`)
  entry.onClick()
}
const FINGER = matchMedia('(hover: none) and (pointer: coarse)')
/**
 * @param options.sheet - on a touch screen, a sheet from the bottom instead (actionSheet), with `tiles` over its list.
 * @param options.left - the menu starts at the button's left edge, rather than ending at its right one.
 */
function popMenu(anchor, entries, { sheet = false, tiles = [], title = '', left: fromLeft = false } = {}) {
  const again = menuAnchor === anchor
  closeMenu()
  if (again) return
  if (sheet && FINGER.matches) return actionSheet(anchor, entries, { tiles, title })
  const menu = el('div', { class: `pop-menu${entries.some(entry => entry.icon) ? ' iconed' : ''}`, role: 'menu' }, entries.map(entry => menuEntry(entry, picked => {
    closeMenu()
    runEntry(picked)
  })))
  document.body.append(menu)
  const zoom = pageZoom()
  const at = anchor.getBoundingClientRect()
  const [start, right, top, bottom] = [at.left / zoom, at.right / zoom, at.top / zoom, at.bottom / zoom]
  const left = Math.max(8, Math.min(fromLeft ? start : right - menu.offsetWidth, innerWidth / zoom - menu.offsetWidth - 8))
  const below = bottom + 4 + menu.offsetHeight <= innerHeight / zoom - 8
  menu.style.left = `${left}px`
  menu.style.top = `${below ? bottom + 4 : Math.max(8, top - menu.offsetHeight - 4)}px`
  openMenu = menu
  menuAnchor = anchor
  anchor.setAttribute('aria-expanded', 'true')
  // The bar of an older message stays while its menu is open, wherever the pointer goes.
  anchor.closest('.msg-tools, .reply-acts')?.classList.add('held')
  menu.querySelector('button:not(:disabled)')?.focus()
  menu.addEventListener('keydown', event => {
    const items = [...menu.querySelectorAll('button:not(:disabled)')]
    const index = items.indexOf(document.activeElement)
    if (event.key === 'Escape') {
      closeMenu()
      anchor.focus()
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && event.target.type !== 'range') {
      event.preventDefault()
      items[(index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
    }
  })
}
/** A menu as a phone has it: a sheet from the bottom (select-sheet.js's), the usual entries as tiles on top. */
function actionSheet(anchor, entries, { tiles = [], title = '' } = {}) {
  let chosen = null
  let closing = false
  // `now`: an entry that must run inside the tap (copying: iOS lets a page write the clipboard only then), not after the sheet slides away.
  const pick = entry => {
    // At the tap (iOS lets the clipboard be written only then), where the clipboard API is there to write it. On a
    // page reached over the network by http it is not: the copy goes through a text box, which the sheet still open
    // (modal) would keep from being selected, so it waits for the sheet to close as before.
    if (entry.now && window.isSecureContext && navigator.clipboard) runEntry(entry)
    else chosen = entry
    close()
  }
  const sheet = el('dialog', { class: 'select-sheet action-sheet', 'aria-label': title || t`更多` }, [
    el('div', { class: 'select-sheet-head' }, [el('span', { class: 'select-sheet-grip' }), title ? el('p', { class: 'select-sheet-title', text: title }) : null]),
    el('div', { class: 'select-sheet-list pop-menu iconed', role: 'menu' }, [
      tiles.length ? el('div', { class: 'action-tiles' }, tiles.map(entry => menuEntry(entry, pick))) : null,
      ...entries.map(entry => menuEntry(entry, pick)),
    ]),
  ])
  function close() {
    if (closing) return
    closing = true
    sheet.classList.add('leaving')
    let finished = false
    const done = () => {
      if (finished) return
      finished = true
      if (sheet.open) sheet.close()
      sheet.remove()
      if (anchor.isConnected) anchor.focus({ preventScroll: true })
      if (chosen) runEntry(chosen)
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return done()
    sheet.addEventListener('animationend', done, { once: true })
    // In case the animation never runs (a page in the background).
    setTimeout(done, 400)
  }
  // A tap on the dimmed page, the phone's Back or Esc: nothing picked.
  sheet.addEventListener('click', event => {
    if (event.target === sheet) close()
  })
  sheet.addEventListener('cancel', event => {
    event.preventDefault()
    close()
  })
  document.body.append(sheet)
  sheet.showModal()
}
document.addEventListener('pointerdown', event => {
  // The button that opened it closes it on its click (popMenu).
  if (openMenu && !openMenu.contains(event.target) && !menuAnchor?.contains(event.target)) closeMenu()
}, true)
addEventListener('resize', closeMenu)

/** 脚本 on or off for a card (plans/19 第八节 2): its open chat is drawn again, its scripts started or stopped. */
const switchScripts = guard(async (card, on) => {
  const send = confirmed => api(`/api/cards/${card.id}/scripts`, { method: 'PUT', body: { on, confirm: confirmed } })
  if (on && card.scriptsLock) {
    if (!confirm(t`「${card.name}」被工坊标为恶意内容，所以应用关掉了它的脚本。

只有你清楚它在做什么、确定要用时才打开。打开吗？`)) return
    await send(true)
  } else await send(false)
  await refreshCards()
  if (ui.chat?.cardId === card.id && !navigation.pending) {
    await openChat(ui.chat.id, { visit: false })
    showScriptButtons(ui.chat).catch(() => {})
  }
  toast(on ? t`「${card.name}」的脚本打开了` : t`「${card.name}」的脚本关掉了：消息里的网页界面只显示、不运行`)
})

const organizeCard = guard(async (card, change, done) => {
  await api(`/api/cards/${card.id}/organize`, { method: 'PUT', body: change })
  await refreshCards()
  if (done) toast(done)
})

// ─── 拖拽排序: cards and groups dragged up or down the list ──────────────
// A card moves within its part of the list (置顶, ungrouped, a group, the archive); a group, its title with its cards,
// among the groups. The others slide out of the way as it goes. While searching or showing only favorites, the cards
// shown swap places among themselves and the hidden ones stay where they were; the groups stay put.
// A mouse drags the browser's way, so a card let go over a folder outside the window is saved there as a file, as
// 导出角色卡 would (Chrome and Edge); in the list it leaves a faint place where it will land. A finger holds still a
// moment first, so a quick swipe still scrolls the list; the card then lifts and follows it.
// The orders are the server's (PUT /api/cards/order, /api/cards/group-order), the same on every device.
function initCardDrag(list) {
  const SLIDE = 200 // ms: the others making room, the dropped one settling (style.css .card-list.sorting)
  let sort = null // { units: [[li…]…], boxes, from, to, size, follow, y0, scroll0, y, dy, scroller }
  let settling = false
  let hold = null // a finger down, not yet held long enough: { x, y, timer }
  const filtering = () => searchTerms(cardQuery).length > 0 || favoritesOnly
  const kindOf = li => (li?.matches('li[data-id]') ? 'card' : li?.matches('li.group-head[data-group]') && !filtering() ? 'group' : null)
  const handle = target => (target.closest('button') ? null : target.closest('li[data-id], li.group-head[data-group]'))

  /** What moves together: a card alone, among its part's cards; a group with its cards, among the groups. */
  function unitsFor(li) {
    const cards = [...list.querySelectorAll('li[data-id]')]
    if (kindOf(li) === 'card') return cards.filter(n => n.dataset.section === li.dataset.section).map(n => [n])
    return [...list.querySelectorAll('li.group-head[data-group]')].map(head => [head, ...cards.filter(n => n.dataset.section === `group:${head.dataset.group}`)])
  }
  const lis = () => sort.units.flat()

  function begin(li, y, follow) {
    const units = unitsFor(li)
    const from = units.findIndex(unit => unit[0] === li)
    if (from < 0) return
    // Where each sits in the list's own coordinates (scrolling moves them all alike).
    const scroll = list.scrollTop
    const zoom = pageZoom()
    const boxes = units.map(unit => ({ top: unit[0].getBoundingClientRect().top / zoom + scroll, bottom: unit.at(-1).getBoundingClientRect().bottom / zoom + scroll }))
    const own = boxes[from]
    const gap = boxes[from + 1] ? boxes[from + 1].top - own.bottom : boxes[from - 1] ? own.top - boxes[from - 1].bottom : 0
    sort = { units, boxes, from, to: from, size: own.bottom - own.top + gap, follow, y0: y, scroll0: scroll, y, dy: 0 }
    list.classList.add('sorting')
    for (const n of units[from]) n.classList.add(follow ? 'lifted' : 'held')
    // Near the list's top or bottom edge, it scrolls along.
    sort.scroller = setInterval(() => {
      const box = list.getBoundingClientRect()
      const step = sort.y < box.top + 36 ? -9 : sort.y > box.bottom - 36 ? 9 : 0
      if (!step) return
      list.scrollTop += step
      place(sort.y)
    }, 16)
  }

  /** Where it would land: by its middle as it follows the finger, by the pointer as the browser drags it. */
  function place(y) {
    sort.y = y
    const { boxes, from, follow } = sort
    const scroll = list.scrollTop
    const zoom = pageZoom()
    sort.dy = (y - sort.y0) / zoom + scroll - sort.scroll0
    const at = follow ? (boxes[from].top + boxes[from].bottom) / 2 + sort.dy : y / zoom + scroll
    target(boxes.filter((box, i) => i !== from && (box.top + box.bottom) / 2 < at).length)
  }

  // s: the drag in hand (finish passes its own: `sort` is already cleared there).
  const slot = (to, s = sort) => {
    const { boxes, from } = s
    return to > from ? boxes[to].bottom - boxes[from].bottom : to < from ? boxes[to].top - boxes[from].top : 0
  }
  function target(to) {
    const { units, from, size } = sort
    sort.to = to
    units.forEach((unit, i) => {
      const shift = i === from ? (sort.follow ? sort.dy : slot(to)) : i > from && i <= to ? -size : i < from && i >= to ? size : 0
      for (const n of unit) n.style.transform = shift ? `translateY(${shift}px)` : ''
    })
  }

  function finish(commit) {
    const s = sort
    sort = null
    clearInterval(s.scroller)
    const own = s.units[s.from]
    const moved = commit && s.to !== s.from
    const order = s.units.filter((_, i) => i !== s.from)
    order.splice(s.to, 0, own)
    if (moved) {
      // Into its place for real: the others already show where they end up; it settles from where it is.
      const all = s.units.flat()
      for (const n of all) {
        n.style.transition = 'none'
        n.style.transform = ''
      }
      const after = order[s.to - 1]?.at(-1)
      if (after) after.after(...own)
      else order[1][0].before(...own)
      const from = s.follow ? s.dy - slot(s.to, s) : 0
      for (const n of own) n.style.transform = from ? `translateY(${from}px)` : ''
      void list.offsetHeight
      for (const n of all) n.style.transition = ''
    }
    for (const n of own) n.classList.remove('lifted', 'held')
    for (const n of s.units.flat()) n.style.transform = ''
    settling = true
    setTimeout(() => {
      settling = false
      list.classList.remove('sorting')
      if (!moved || cardSort !== 'manual') {
        if (redrawAfterDrag) renderCards()
        return
      }
      if (own[0].matches('li[data-id]')) saveCardOrder(s.units.map(unit => unit[0].dataset.id), order.map(unit => unit[0].dataset.id))
      else saveGroupOrder(order.map(unit => unit[0].dataset.group))
    }, SLIDE)
  }

  // The mouse: the browser's drag and drop.
  list.addEventListener('dragstart', event => {
    const li = event.target.closest?.('li[draggable="true"]')
    const kind = kindOf(li)
    if (!kind || sort || settling) return event.preventDefault()
    const transfer = event.dataTransfer
    transfer.effectAllowed = kind === 'card' ? 'copyMove' : 'move'
    transfer.setData('application/x-cicatavern', kind)
    const card = kind === 'card' && ui.cards.find(c => c.id === li.dataset.id)
    if (card) {
      // Let go over a folder: the file 导出角色卡 saves (PNG with its picture, else SillyTavern's JSON).
      const name = card.name.replace(/[\\/:*?"<>|\s]+/g, ' ').trim() || 'card'
      transfer.setData('DownloadURL', card.hasAvatar ? `image/png:${name}.png:${location.origin}/api/cards/${card.id}/png` : `application/json:${name}.json:${location.origin}/api/cards/${card.id}/sillytavern`)
    }
    // What the pointer carries: the card (or the group's title) raised off the list.
    const box = li.getBoundingClientRect()
    const ghost = el('ul', { class: 'card-list drag-ghost' }, li.cloneNode(true))
    ghost.firstChild.classList.remove('active', 'held')
    ghost.firstChild.style.width = `${box.width / pageZoom()}px`
    document.body.append(ghost)
    transfer.setDragImage(ghost, event.clientX - box.left + 10, event.clientY - box.top + 10)
    setTimeout(() => ghost.remove())
    if (cardSort === 'manual') begin(li, event.clientY, false)
    else transfer.effectAllowed = 'copy'
  })
  list.addEventListener('dragover', event => {
    if (!sort || sort.follow) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    place(event.clientY)
  })
  // Over the rest of the window, or out of it, it would not land in the list: its place goes back.
  const home = () => { if (sort && !sort.follow && sort.to !== sort.from) target(sort.from) }
  document.addEventListener('dragover', event => { if (!list.contains(event.target)) home() })
  document.addEventListener('dragleave', event => { if (!event.relatedTarget) home() })
  list.addEventListener('drop', event => {
    if (!sort || sort.follow) return
    event.preventDefault()
    place(event.clientY)
    finish(true)
  })
  list.addEventListener('dragend', () => {
    if (sort && !sort.follow) finish(false)
  })

  // A finger: hold, then drag.
  const letGo = () => {
    clearTimeout(hold?.timer)
    hold = null
  }
  list.addEventListener('touchstart', event => {
    letGo()
    if (event.touches.length !== 1 || sort || settling) return
    const li = handle(event.target)
    if (cardSort !== 'manual' || !kindOf(li)) return
    const { clientX: x, clientY: y } = event.touches[0]
    hold = { x, y, timer: setTimeout(() => {
      hold = null
      navigator.vibrate?.(10)
      if (cardSort === 'manual' && list.contains(li)) begin(li, y, true)
    }, 380) }
  }, { passive: true })
  list.addEventListener('touchmove', event => {
    const touch = event.touches[0]
    if (hold && Math.hypot(touch.clientX - hold.x, touch.clientY - hold.y) > 8) letGo()
    if (!sort?.follow) return
    // Already scrolling (the finger moved just as the hold ended): the list scrolls, nothing moves.
    if (!event.cancelable) return finish(false)
    event.preventDefault()
    place(touch.clientY)
  }, { passive: false })
  list.addEventListener('touchend', event => {
    letGo()
    if (!sort?.follow) return
    // The tap that ends it does not open the card or fold the group.
    event.preventDefault()
    finish(true)
  })
  list.addEventListener('touchcancel', () => {
    letGo()
    if (sort?.follow) finish(false)
  })
  // A long press would open the WebView's own menu or pick the text.
  list.addEventListener('contextmenu', event => {
    if (sort || hold) event.preventDefault()
  })
}

// before: the dragged part's ids as they were (the cards shown); after: as dropped. They take the
// same places among all the cards, so the ones not shown keep theirs.
const saveCardOrder = guard(async (before, after) => {
  const places = new Set(before)
  const queue = [...after]
  const byId = new Map(ui.cards.map(card => [card.id, card]))
  ui.cards = ui.cards.map(card => (places.has(card.id) ? byId.get(queue.shift()) : card))
  renderCards()
  try {
    await api('/api/cards/order', { method: 'PUT', body: { ids: ui.cards.map(card => card.id) } })
  } catch (error) {
    await refreshCards()
    throw error
  }
})

/** 拖动分组: the groups shown, in their new order; the ones not shown (all their cards pinned or archived) keep their places. */
const saveGroupOrder = guard(async shown => {
  const moved = new Set(shown)
  const queue = [...shown]
  ui.groupOrder = cardGroups().map(name => (moved.has(name) ? queue.shift() : name))
  renderCards()
  try {
    await api('/api/cards/group-order', { method: 'PUT', body: { names: ui.groupOrder } })
  } catch (error) {
    await refreshCards()
    throw error
  }
})

function askGroupName(title, initial = '') {
  const name = prompt(title, initial)?.replace(/\s+/g, ' ').trim()
  return name ? name.slice(0, 30) : ''
}

/**
 * 做成视觉小说 (创作角色卡 after saving, or a card's ⋯ menu): a new chat with the card, then the mode,
 * the preset offer, how to draw, the 角色名册, 立绘 and 表情 (web/vn.js makeReady), and `places` backgrounds.
 */
async function makeVisualNovel(id, places = []) {
  await refreshCards()
  await selectCard(id)
  if (ui.cardId !== id || navigation.pending) return
  // Done once the chat starts (after the opening is picked, when there are several).
  ui.vnPending = { cardId: id, places }
  await newChat()
}

function confirmAssetStep(card, title, message, action, { more = null, cancel = t`取消` } = {}) {
  return new Promise(resolve => {
    const box = el('dialog', { class:'ws-assets-dialog', 'aria-label':title }, [
      el('small', { text:card.name }),
      el('h3', { text:title }),
      el('p', { text:message }),
      el('footer', {}, [
        el('button', { type:'button', class:'btn ghost', text:cancel, autofocus:true, onclick:() => box.close() }),
        more ? el('button', { type:'button', class:'btn', text:more, onclick:() => box.close('more') }) : null,
        el('button', { type:'button', class:'btn primary', text:action, onclick:() => box.close('yes') }),
      ]),
    ])
    box.onclose = () => { box.remove(); resolve(box.returnValue === 'more' ? 'more' : box.returnValue === 'yes') }
    document.body.append(box)
    box.showModal()
  })
}

/**
 * A card just imported whose pictures are on the author's site (one PNG, no pack): asked once, straight after the import,
 * whether to get them now. Only what the card says is read here: the site is first reached when the player says yes.
 */
async function offerAssetPack(card) {
  const status = await api(`/api/cards/${card.id}/asset-pack`)
  if (!status.manifestUrl) {
    if (status.missing) await manageAssetPack(card, false)
    return
  }
  const site = new URL(status.manifestUrl).host
  const picked = await confirmAssetStep(card, t`现在下载这张卡的配图吗？`,
    t`立绘、场景这些图不在卡里，放在 ${site}。选了下载会直接连接这个网站，不经过应用代理；先告诉你有多大，再开始下。以后也能从角色卡的「⋯」菜单里下载。`,
    card.assetVideo ? t`下载静图` : t`下载`, { more: card.assetVideo ? t`含动态 CG` : null, cancel: t`以后再说` })
  if (picked) await manageAssetPack(card, false, picked === 'more', true)
}

/** Asks the author's site for its list, saying what it is waiting for meanwhile. → the status, or null when the player gave up. */
async function checkAssets(card, url, checkUrl, video) {
  const site = new URL(checkUrl).host
  const line = el('p', { role: 'status', text: t`正在连接 ${site}…` })
  const slow = el('p', { class: 'muted', hidden: true })
  const box = el('dialog', { class: 'ws-assets-dialog', 'aria-label': t`检查素材清单` }, [
    el('small', { text: card.name }),
    el('h3', { text: t`检查素材清单` }),
    line,
    el('div', { class: 'forge-progress running unknown', 'aria-hidden': 'true' }, [el('i')]),
    slow,
    el('footer', {}, [el('button', { type: 'button', class: 'btn ghost', text: t`取消`, onclick: () => box.close() })]),
  ])
  const gone = new Promise(resolve => { box.onclose = () => { box.remove(); resolve(null) } })
  document.body.append(box)
  box.showModal()
  const start = Date.now()
  let asking = false
  const timer = setInterval(async () => {
    const waited = Math.floor((Date.now() - start) / 1000)
    slow.hidden = waited < 6
    slow.textContent = t`已等 ${waited} 秒，网络较慢。可以继续等，也可以取消，换个网络再试。`
    if (asking) return
    asking = true
    const at = await api(url + '/progress').catch(() => ({}))
    asking = false
    const text = at.phase === 'reading' ? t`正在读取清单，已读 ${Math.ceil(at.received / 1024)} KB` :
      at.phase === 'local' ? t`正在核对本地已有的素材…` : at.phase === 'connecting' ? t`正在连接 ${site}…` : ''
    if (text && text !== line.textContent) line.textContent = text
  }, 500)
  const check = api(url, { method: 'POST', body: { checkUrl, video } })
  // Closed: given up on, and what still comes of it (an answer, a failure) is nobody's. The close event itself comes a moment later.
  try {
    const status = await Promise.race([check, gone])
    return box.open ? status : null
  } catch (error) {
    if (box.open) throw error
    return null
  } finally {
    check.catch(() => {})
    clearInterval(timer)
    if (box.open) box.close()
  }
}

/** @param agreed - the player has just agreed to reach the author's site (offerAssetPack): not asked a second time. */
async function manageAssetPack(card, clear, video = false, agreed = false) {
  const url = `/api/cards/${card.id}/asset-pack`
  let status = clear ? {} : await api(url)
  if (status.manifestUrl) {
    const site = new URL(status.manifestUrl).host
    if (!agreed && !await confirmAssetStep(card, t`检查素材清单`, t`直接连接 ${site} 检查作者最新的素材清单？清单可由作者随时修改，检查不经过应用代理。`, t`检查清单`)) return
    status = await checkAssets(card, url, status.manifestUrl, video)
    if (!status) return
  }
  const { version, count, hosts = [], bytes, missing, requests, revision, changed } = status
  if (!clear && !missing && !changed) return toast(t`素材包已完整缓存，无需下载。`)
  const size = bytes >= 1024 ** 2 ? (bytes / 1024 ** 2).toFixed(1) + ' MiB' : Math.ceil(bytes / 1024) + ' KiB'
  const sites = hosts.join(', ')
  const question = clear ? t`清除这张卡缓存的图片、视频和音频？再次下载前将无法离线使用这些素材。` :
    !missing ? t`素材文件已齐全，应用新版清单 ${version}？` :
    [
      missing === count ? t`素材包 ${version}：${count} 份图片、视频和音频，约 ${size}。` : t`素材包 ${version}：共 ${count} 份，还缺 ${missing} 份，约 ${size}。`,
      requests < missing ? t`已经合并好，只要下 ${requests} 个文件。` : '',
      t`将直接连接 ${sites} 下载，不经过应用代理。继续吗？`,
    ].filter(Boolean).join('\n')
  const title = clear ? t`清除素材包缓存…` : video ? t`下载素材（含动态 CG）` : t`下载素材`
  const info = status.reused ? t`已匹配本地卡包中的 ${status.reused} 份素材，无需重复下载。` + '\n' + question : question
  if (!await confirmAssetStep(card, title, info, clear ? t`清除` : missing ? t`后台下载` : t`应用`)) return
  const result = await api(url, { method:'POST', body:{ revision:clear ? 'clear' : revision, video, background:!clear } })
  if (!clear) {
    const job = await workshopUi.assetStarted(result.ticket)
    if (job && ['done','failed'].includes(job.state)) assetTaskEnded(job)
    else toast(t`已加入后台下载`, 5000, { action:{ text:t`看下载列表`, run:workshopUi.openAssets } })
    return
  }
  ui.cardDetails.delete(card.id)
  cardArt.forget()
  toast(t`缓存已清除。重新打开对话后生效。`)
}

function assetTaskEnded(task) {
  if (task.state === 'done') {
    ui.cardDetails.delete(task.cardId)
    cardArt.forget()
    toast(t`素材已缓存。重新打开对话后生效。`)
  } else if (task.state === 'failed') {
    toast(t`素材下载失败：${task.error}`, 8000, { action:{ text:t`看下载列表`, run:workshopUi.openAssets } })
  }
}

function openCardMenu(card, anchor) {
  const groups = cardGroups()
  popMenu(anchor, [
    // An archived card stays in the archive; its pin only counts again once it is back.
    card.archived && !card.pinned ? null : { label: card.pinned ? t`取消置顶` : t`置顶`, hint: card.pinned ? '' : t`放到列表最上面，不管在哪个分组`, onClick: () => organizeCard(card, { pinned: !card.pinned }) },
    { label: card.favorite ? t`取消收藏` : t`收藏`, hint: card.favorite ? '' : t`卡片上显示星标；搜索框旁的 ☆ 可以只看收藏的卡`, onClick: () => organizeCard(card, { favorite: !card.favorite }) },
    '-',
    { label: t`修改角色卡`, hint: t`改名字、描述、开场白和世界书，也可以说说想怎么改，让向导来改`, onClick: () => cardEditUi.open(card.id) },
    { label: t`发布到工坊…`, hint: t`把这张卡交给工坊审核，通过后别人就能在工坊里找到、安装`, onClick: () => publishUi.open({ type: 'card', localId: card.id, avatar: card.hasAvatar ? `/api/cards/${card.id}/avatar` : null }) },
    ui.workshopCards.has(card.id) ? { label: t`在工坊里查看`, hint: t`这张卡在工坊里的介绍、版本和更新`, onClick: () => workshopUi.openItem(ui.workshopCards.get(card.id).id) } : null,
    // 做成 mod (plans/19 第八节 3): what was changed here since the workshop installed it, published as a mod for it.
    ui.workshopCards.has(card.id) ? { label: t`做成 mod…`, hint: t`把你在这张卡上做的改动（加的设定、改的文字、立绘……）做成 mod 发到工坊，别人装上原卡后可以加装`, onClick: () => publishUi.open({ type: 'mod', localId: card.id, avatar: card.hasAvatar ? `/api/cards/${card.id}/avatar` : null }) } : null,
    !ui.workshopCards.has(card.id) && ui.workshopSame.has(card.id) ? { label: t`在工坊里查看`, hint: t`和工坊里审核过的「${ui.workshopSame.get(card.id).name}」${ui.workshopSame.get(card.id).version} 版相同`, onClick: () => workshopUi.openItem(ui.workshopSame.get(card.id).id) } : null,
    // 试玩体检 is in that window (its 试玩体检 button), as 关掉脚本 is in 卡片界面权限 and 模拟经营 in 游戏规则: one row each here.
    { label: t`检查这张卡`, hint: t`查写错和对不上的地方，也可以让模型提优化建议；看过改前改后再采用，采用后能撤销。让模型替你玩几回合的「试玩体检」也在里面`, onClick: () => openCardCheck(card.id) },
    { label: t`做成视觉小说`, hint: t`开一个新对话进入视觉小说模式：选画图方式，再备齐角色名册、立绘和表情`, onClick: guard(() => makeVisualNovel(card.id)) },
    // The row says so when the card's scripts are off (switched off, or held by the workshop): the switch is in the window.
    { label: card.scriptsOff || card.workshopHeld ? t`卡片界面权限…（脚本关着）` : t`卡片界面权限…`, hint: t`关掉或打开这张卡的脚本；卡片界面自己发送、调用模型、经 CicaTavern 联网：问过一次之后照你的选择来，在这里改`, onClick: () => cardPermissions.open(card) },
    // Loaded when asked for: a page already open from before an update goes on working without this file.
    { label: t`游戏规则…`, hint: t`给这张卡加上由程序计算的检定和物品，模型只按结果写故事；铺面排班、种田造物的「模拟经营」也在里面`, onClick: () => openCardRules(card) },
    '-',
    { header: t`配图与朗读` },
    card.hasAssetPack && !card.workshopHeld && card.assetVideo ? { label: t`下载或更新素材包（含动态 CG）…`, onClick: guard(() => manageAssetPack(card, false, true)) } : null,
    card.hasAssetPack && !card.workshopHeld ? { label: card.assetVideo ? t`只用静图（移除缓存的视频）…` : t`下载或更新素材包…`, onClick: guard(() => manageAssetPack(card, false)) } : null,
    card.hasAssetPack ? { label: t`素材下载`, onClick: workshopUi.openAssets } : null,
    card.hasAssetPack ? { label: t`清除素材包缓存…`, onClick: guard(() => manageAssetPack(card, true)) } : null,
    { label: t`配图设置`, hint: t`这张卡的画风、LoRA 和写提示词的额外要求`, onClick: () => mediaUi.openSettings('card-style', { card }) },
    { label: t`角色名册`, hint: t`这张卡每个角色的长相、衣着、人设图和 LoRA`, onClick: () => mediaUi.openSettings('roster', { card }) },
    { label: t`音色设置`, hint: t`这张卡的对白音色、旁白音色和每个角色的音色`, onClick: () => mediaUi.openSettings('card-voice', { card }) },
    { label: t`表情包…`, hint: t`群聊显示里每个角色自己的表情包：每个情绪一张图`, onClick: () => openStickerPanel(card) },
    '-',
    { header: t`导出角色卡` },
    // The Android WebView ignores <a download>: the app saves it itself (saveDownload), in an app that can.
    card.hasAvatar && (document.documentElement.dataset.edition !== 'android' || android?.saveDownload)
      ? { label: t`PNG 图片`, hint: t`图片里带着整张卡（包括修改过的地方），SillyTavern 可以直接导入`, onClick: () => exportCardPng(card) }
      : null,
    { label: t`JSON 文件`, hint: t`SillyTavern 的角色卡 JSON，包括修改过的地方`, onClick: () => exportCardJson(card) },
    document.documentElement.dataset.edition !== 'android' || android?.saveDownload
      ? { label: t`带上图片和设置…`, hint: t`一个压缩包：这张卡，加上你勾选的立绘、表情、场景图、正则集和配图设置。在 CicaTavern 里导入会全部装回去`, onClick: () => openCardPack(card) }
      : null,
    document.documentElement.dataset.edition !== 'android' || android?.saveDownload
      ? { label: t`.charx 文件`, hint: t`一个文件：卡、头像、卡的主角的立绘和表情、场景图和卡的 CG。SillyTavern 1.13 以上、RisuAI 能直接导入，立绘进表情包，场景进背景`, onClick: () => exportCardCharx(card) }
      : null,
    '-',
    { header: t`移到分组` },
    ...groups.map(name => ({ label: name, current: card.group === name, onClick: () => organizeCard(card, { group: name }) })),
    { label: t`新分组…`, onClick: () => { const name = askGroupName(t`把「${card.name}」放进哪个新分组？`); if (name) organizeCard(card, { group: name }) } },
    card.group ? { label: t`移出分组`, onClick: () => organizeCard(card, { group: '' }) } : null,
    '-',
    card.archived
      ? { label: t`恢复到列表`, onClick: () => organizeCard(card, { archived: false }, t`「${card.name}」回到列表里了${card.group ? t`，在「${card.group}」组` : ''}。`) }
      : { label: t`归档`, hint: t`从列表里收起来，对话和设置都保留，随时可以恢复`, onClick: () => organizeCard(card, { archived: true }, t`已归档「${card.name}」：在列表最下面的「已归档」里，随时可以恢复。`) },
    '-',
    { label: t`删除角色卡…`, danger: true, onClick: () => deleteCard(card) },
  ].filter(Boolean))
}

// 导出角色卡 (the card's ⋯): the card's own regex only; 修改角色卡 can add the attached 正则集.
function exportCardPng(card) {
  if (android?.saveDownload) return savedToDownloads(android.saveDownload(`/api/cards/${card.id}/png?v=${Date.now()}`, fileName(`${card.name}.png`), 'image/png'))
  const link = el('a', { href: `/api/cards/${card.id}/png?v=${Date.now()}`, download: `${card.name}.png` })
  document.body.append(link)
  link.click()
  link.remove()
}

const exportCardJson = guard(async card => {
  const json = await api(`/api/cards/${card.id}/sillytavern`)
  saveFile(`${card.name}.json`, JSON.stringify(json, null, 2), t`已导出：SillyTavern 的角色卡 JSON。`)
})

const renameGroup = guard(async (from, to, done) => {
  await api('/api/cards/groups', { method: 'POST', body: { from, to } })
  if (foldedGroups.delete(from) && to) foldedGroups.add(to)
  saveFolded()
  await refreshCards()
  if (done) toast(done)
})

const archiveGroup = guard(async (name, cards) => {
  if (!confirm(t`把「${name}」组的 ${cards.length} 张卡全部归档？对话和设置都保留，随时可以恢复。`)) return
  for (const card of cards) await api(`/api/cards/${card.id}/organize`, { method: 'PUT', body: { archived: true } })
  await refreshCards()
  toast(t`「${name}」组已归档，在列表最下面的「已归档」里。`)
})

function openGroupMenu(name, cards, anchor) {
  popMenu(anchor, [
    { label: t`重命名…`, onClick: () => { const to = askGroupName(t`分组的新名字`, name); if (to && to !== name) renameGroup(name, to) } },
    { label: t`解散分组`, hint: t`分组去掉，卡片回到未分组`, onClick: () => { if (confirm(t`解散「${name}」？里面的 ${cards.length} 张卡会回到未分组，卡片本身不受影响。`)) renameGroup(name, '', t`「${name}」已解散。`) } },
    '-',
    { label: t`整组归档…`, onClick: () => archiveGroup(name, cards) },
  ])
}

// Into the bin with its pictures, music and saves, so it is not asked about; its chats stay, out of the lists till it is back.
const deleteCard = guard(async card => {
  const { changeId } = await api(`/api/cards/${card.id}`, { method: 'DELETE' })
  if (navigation.pending?.cardId === card.id) cancelNavigation()
  const open = ui.cardId === card.id
  if (open) clearCard()
  await refreshCards()
  await refreshChats()
  sayDeleted({
    text: t`已删除「${card.name}」，它的对话先收起来了。30 天内能在 设置 → 更多 → 改动和回收站 里还原`, changeId,
    then: async () => {
      if (open && !ui.cardId) await selectCard(card.id)
    },
  })
})

const renameChat = guard(async chat => {
  const title = prompt(t`对话的新名字`, chat.title)?.trim()
  if (!title || title === chat.title) return
  await saveChatTitle(chat.id, title)
})

async function saveChatTitle(id, title) {
  const saved = await api(`/api/chats/${id}`, { method: 'PUT', body: { title } })
  if (ui.chat?.id === id) {
    ui.chat = { ...ui.chat, title: saved.title, updatedAt: saved.updatedAt }
    viewOrder.touch()
    renderChat()
  }
  await refreshChats()
}

const deleteChat = guard(async chat => {
  if (!confirm(t`删除对话「${chat.title}」？`)) return
  await api(`/api/chats/${chat.id}`, { method: 'DELETE' })
  if (navigation.pending?.chatId === chat.id) cancelNavigation()
  if (ui.chat?.id === chat.id) {
    ui.frameInfo = {}
    installRules(null)
    setChat(null)
  }
  await refreshChats()
})

// ─── Import ─────────────────────────────────────────────────────────────
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/** A JSON file's content; an editor workspace ({ kind, raw }, e.g. DSH Tavern) yields its `raw`. */
async function jsonOf(file, { any = false } = {}) {
  if (!any && !/\.json$/i.test(file.name)) return null
  try {
    const json = JSON.parse(await file.text())
    return json && typeof json.kind === 'string' && json.raw && typeof json.raw === 'object' ? json.raw : json
  } catch {
    return null
  }
}

/** Not imported, said as it is: what the file is and where it goes (nothing of the app's went wrong). */
const notImported = message => Object.assign(new Error(message), { status: 400 })

const importFiles = guard(async files => {
  const done = []
  // Files that did not come in, each in a sentence; one does not stop the others.
  const left = []
  const actions = []
  let failed = false
  let presets = 0
  let partialPreset
  let reselect = false
  let importedCardId = null
  // Cards that came in as a card file (never a pack, which has its pictures in it): asked about theirs at the end.
  const cardFiles = []
  const beforeImport = navigation.version
  // Chat packages go as they do from 导入存档 (read in parts, never sent whole as a card).
  const packages = files.filter(file => /\.tavernchat$/i.test(file.name))
  const takeOne = async file => {
    // A novel (读小说): its own window, to read it in the visual novel.
    if (/\.(txt|md|epub)$/i.test(file.name)) {
      await novelVnUi.openImport(file)
      return
    }
    // 从文件装 mod, as the workshop's own button does it (it says so itself).
    if (/\.cicamod$/i.test(file.name)) {
      await workshopUi.installModFile(file)
      return
    }
    // 扩展: a window of its own says what it can do before anything is installed.
    if (/\.cicaext$/i.test(file.name)) {
      if (!ui.features?.extensions) throw notImported(t`「${file.name}」是扩展，这个版本的应用不能装扩展`)
      await (await loadExtensionsWindow()).installFile(file)
      return
    }
    if (/\.cicasubmit$/i.test(file.name)) throw notImported(notHere({ t, kind: 'submission', name: file.name }))
    // A SillyTavern chat: under the selected card (opens it and says so itself).
    if (/\.jsonl$/i.test(file.name)) {
      await importSillyTavernFile(file)
      return
    }
    // A card exported with its pictures and settings (导出角色卡 → 带上图片和设置), a 工坊 文件包 (.cicapack: the same zip
    // with files.json beside, from the 创作者工具包's pack), a CharX, or someone's 整合包 (looked through first, then
    // imported as ticked): sent as it is. A .cicapack comes in as a card of the player's own, as a .zip does.
    if (/\.(zip|cicapack|charx)$/i.test(file.name)) {
      const pack = await cardPackModule()
      const card = await pack.importCardPack({ api }, file, previous => askReplace(previous, t`对话都保留，压缩包里带的图片和设置会盖到这张卡上。`, t`另存为一张新卡。`))
      if (card.skipped) return
      if (card.bundle) {
        const got = await pack.openBundle({ api, el, guard }, card.bundle, { cards: ui.cards.map(item => ({ id: item.id, name: item.name })), current: ui.cardId })
        if (!got) return
        done.push(pack.bundleText(got) || t`「${file.name}」里没有导入什么`)
        if (got.target) importedCardId = got.target
        reselect = true
        return
      }
      // A CharX's picture that is no PNG: made one here and set.
      const missed = [...(card.arrived?.left ?? [])]
      if (card.arrived?.iconPath && !(await pack.iconFromZip({ api }, file, card.id, card.arrived.iconPath).catch(() => false))) missed.unshift(t`头像`)
      const brought = [pack.arrivedText(card.arrived), missed.length ? t`没带上：${missed.join(t`、`)}` : ''].filter(Boolean).join(t`；`)
      done.push((card.updated ? t`角色卡「${card.updated}」更新为「${card.name}」` : t`角色卡「${card.name}」`) + (brought ? t`（带着${brought}）` : ''))
      if (card.updated && cardReplaced(card.id)) done.push(t`开着的「修改角色卡」关上了，再打开就是新的内容`)
      importedCardId = card.id
      reselect = true
      return
    }
    // A picture is a card (the server reads it); the rest by what is in it (shared/file-kind.js), never taken for a card
    // because it has a name.
    const picture = /\.png$/i.test(file.name) || file.type === 'image/png'
    const json = picture ? null : await jsonOf(file, { any: file.size < 200 * 1024 * 1024 })
    const kind = picture ? 'card' : fileKind(json)
    if (!IMPORTED_HERE.includes(kind)) throw notImported(notHere({ t, kind, name: file.name }))
    if (kind === 'story') {
      // Opens the new chat itself.
      const line = await importStory(json)
      if (line) done.push(line)
      return
    }
    // As 设置 → 更多 → 插件 → 从文件安装… does it: asked whether it is a new version of one here.
    if (kind === 'plugin') {
      const taken = await (await loadPlugins()).takeFile(file, { quiet: true })
      if (!taken) return
      done.push(taken.line)
      actions.push(...taken.actions.map(one => ({ ...one, name: taken.name })))
      return
    }
    if (kind === 'palette') {
      const saved = await api('/api/palettes/import', { method: 'POST', body: { json } })
      done.push(t`界面配色「${saved.name}」（在 主题 → 我的配色 里换上）`)
      return
    }
    if (kind === 'theme') {
      const saved = await api('/api/themes', { method: 'POST', body: { json } })
      done.push(t`主题「${saved.name}」（在 主题 → 我的主题 里换上）`)
      return
    }
    if (kind === 'look') {
      const saved = await api('/api/looks/import', { method: 'POST', body: { json } })
      done.push(t`状态栏外观「${saved.name}」（在 修改角色卡 → 状态栏 → 调整样式 → 定制外观 的外观库里）`)
      return
    }
    if (kind === 'genre') {
      const saved = await api('/api/genre-packs/import', { method: 'POST', body: { json } })
      done.push(t`题材包「${saved.name}」（在规则书的题材包里）`)
      return
    }
    const data = await fileToBase64(file)
    // A SillyTavern preset, or one exported from this app (agent-tavern-preset).
    if (kind === 'preset') {
      const preset = await api('/api/presets/import', { method: 'POST', body: { filename: file.name, data } })
      const note = presetCompatibilityNote(preset)
      if (note && partialPreset == null) partialPreset = preset.id
      done.push(t`预设「${preset.name}」${preset.prompts} 条` + (note ? t`（部分兼容）` : ''))
      presets++
      return
    }
    // A SillyTavern regex export (one script or a list): into the global ones (正则).
    if (kind === 'regex') {
      const added = await regexUi.importScripts(scriptsInFile(json))
      done.push(t`正则 ${added} 条（放在全局）`)
      return
    }
    if (kind === 'worldbook') {
      const book = await api('/api/worldbooks/import', { method: 'POST', body: { filename: file.name, data } })
      done.push(t`世界书「${book.name}」${book.entries} 条`)
      reselect = true
    } else {
      // A newer version of a card already here: update that one in place, or keep both.
      const { previous } = await api('/api/cards/inspect', { method: 'POST', body: { filename: file.name, data } })
      const replace = previous ? await askReplace(previous, t`对话、配图与朗读设置、角色名册和人设图都保留。`, t`另存为一张新卡，也会带上它的配图设置和人设图。`) : ''
      if (replace === null) return
      const card = await api('/api/cards/import', { method: 'POST', body: { filename: file.name, data, ...(replace ? { replace } : {}) } })
      done.push(card.updated ? t`角色卡「${card.updated}」更新为「${card.name}」` : t`角色卡「${card.name}」${card.inherited ? t`（沿用了「${card.inherited}」的配图设置和人设图）` : ''}`)
      if (card.updated && cardReplaced(card.id)) done.push(t`开着的「修改角色卡」关上了，再打开就是新的内容`)
      importedCardId = card.id
      cardFiles.push(card.id)
      reselect = true
    }
  }
  for (const file of files) {
    if (packages.includes(file)) continue
    try {
      await takeOne(file)
    } catch (error) {
      if (!error?.status) {
        reportError('action', error)
        failed = true
      }
      // What it says names the file, or is put after its name.
      left.push(error.message.includes(file.name) ? error.message : t`「${file.name}」没有导入：${error.message}`)
    }
  }
  ui.books = await api('/api/worldbooks')
  await refreshCards()
  const target = importedCardId ?? ui.cardId
  if (target && reselect && beforeImport === navigation.version) await selectCard(target)
  // A SillyTavern chat says so itself, and a refused one adds nothing: no empty 已导入.
  const said = [done.length ? t`已导入：${done.join(t`，`)}` : '', ...left].filter(Boolean).join('\n')
  // Several plugins replaced at once: each 撤销 says whose it is.
  const several = new Set(actions.map(one => one.name)).size > 1
  if (said) toast(said, left.length || actions.length ? 15000 : 6000, { log: failed, actions: actions.map(({ text, run, name }) => ({ text: several ? t`${text}（${name}）` : text, run })) })
  if (presets) presetsUi.open(partialPreset)
  if (packages.length) await importPackages(packages)
  for (const id of new Set(cardFiles)) {
    const card = ui.cards.find(item => item.id === id)
    if (card?.hasAssetPack && !card.workshopHeld) await guard(offerAssetPack)(card)
  }
})

/**
 * A card being imported that is here already: update it, keep both, or import nothing. Asked in the page: the browser's
 * confirm is the app's own on iPhone, and asked while the file picker was still closing it could not be shown and took
 * the app down (2026-11-18). → the id to update, '' for a new card, or null for none.
 */
function askReplace(previous, updateNote, newNote) {
  return new Promise(resolve => {
    const box = el('dialog', { class: 'dialog ask-replace' })
    // Answered once, by a button at once or by however the window was closed (Esc: import nothing).
    let done = false
    const finish = value => {
      if (done) return
      done = true
      if (box.open) box.close()
      box.remove()
      resolve(value)
    }
    box.addEventListener('cancel', event => {
      event.preventDefault()
      finish(null)
    })
    box.addEventListener('close', () => finish(null))
    const choice = (label, note, value, primary = false) => el('button', { type: 'button', class: `ask-replace-choice${primary ? ' primary' : ''}`, onclick: () => finish(value) }, [el('b', { text: label }), el('span', { text: note })])
    box.append(
      el('h2', { text: t`已经有「${previous.name}」` }),
      el('div', { class: 'ask-replace-choices' }, [
        choice(t`更新这张卡`, updateNote, previous.id, true),
        choice(t`另存为新卡`, newNote, ''),
      ]),
      el('div', { class: 'row end' }, [el('button', { type: 'button', class: 'btn small', text: t`不导入`, onclick: () => finish(null) })]),
    )
    document.body.append(box)
    box.showModal()
  })
}

// ─── Chat ───────────────────────────────────────────────────────────────
// 宏统一 (plans/58 第 1.6 节): a chat from before the new macro rules whose books or preset use what only they know: said
// once in this page, with a way to rebuild it on them. Its rules change only when the player says so.
const macroRulesOffered = new Set()
function offerMacroRules(chat) {
  if (!chat?.id || chat.noticeEdited || chat.cardId === DIRECT_CARD || macroRulesOffered.has(chat.id)) return
  macroRulesOffered.add(chat.id)
  const known = ui.frameInfo?.chatId === chat.id && ui.frameInfo.macroRules
  const request = known ? Promise.resolve(known) : api(`/api/chats/${chat.id}/macro-policy`)
  request.then(info => {
    if (!info.usesNew || info.policy >= info.current || ui.chat?.id !== chat.id) return
    toast(t`这段对话还在用旧的宏规则（{{time}}、{{lastMessage}}、{{description}} 这类宏没有展开），重建一次就能用上新的（下一轮会重写一次缓存）`, 15000, { action: { text: t`用新规则重建`, run: guard(async () => {
      const rebuilt = await api(`/api/chats/${chat.id}/macro-policy`, { method: 'POST' })
      setChat(rebuilt)
      toast(t`已用新的宏规则重建`)
    }) } })
  }).catch(() => {})
}

// The fast path still commits synchronously. Only a conflicting snapshot waits
// for a read-back; each caller keeps its own post-save work and redraw policy.
function publishView(view, apply, select = false) {
  const result = viewOrder.publish(view, () => ui.chat, id => api('/api/chats/' + id), fresh => {
    apply(fresh)
    lookAtChat()
  }, select)
  return result?.then ? result.catch(error => { reportError('action', error); return null }) : result
}

function setChat(chat, { select = false } = {}) {
  publishView(chat, displayChat, select)
}

function displayChat(chat) {
  const switched = chat && chat.id !== ui.chat?.id
  // Opened (again): drawn from its latest rounds, not from as far up as it was read last time (plans/66).
  if (switched || !chat) {
    visibleGeneration?.end()
    readingDevice?.switchTo(chat)
    memoryUi.request++
    $('memory-dialog')?.close()
  }
  if (switched || !chat) {
    chatWindow.reset()
    if (readingDevice) ui.readFrom = null
  }
  carryDisplayRenders(ui.chat, chat)
  if (switched && chat.noticeEdited) toast(t`旧版改动过提示页，原对话只读。请先保留原文件再恢复。`)
  ui.chat = chat
  ui.turnNeedsRefresh = false
  // The plugins from the workshop that wrote into chats (第九次复核 X2), as the chat was opened: kept over later views.
  if (chat?.pluginWriters) takeWriters(chat.pluginWriters, chat.pluginWritersStamp)
  if (chat) {
    loadRules(chat)
    loadSim(chat)
    dropStaleQueue(chat)
    dropStaleSimQueue(chat)
    if (switched) offerMacroRules(chat)
    if (switched) offerGonePreset(chat)
  }
  // A chat opened some other way (a new one, an import): its frames' book names and global variables follow.
  if (chat && ui.frameInfo?.chatId !== chat.id) {
    loadFrameInfo(chat.id).then(() => {
      if (ui.chat?.id !== chat.id) return
      if (document.querySelector('#transcript iframe.card-frame')) renderChat()
      sayFramesNames()
      // The card's scripts' window started before it came: made again with the card's markup its scripts look for (plans/63).
      cardScriptsUi?.frameInfoChanged()
    })
  }
  if (chat && (!ui.cardDetails.has(chat.cardId) || (chat.presetId && !ui.presetDetails.has(chat.presetId)))) {
    // Render once the card's and preset's regex scripts are known.
    Promise.all([loadCardDetail(chat.cardId), loadPresetDetail(chat.presetId)]).then(() => {
      if (ui.chat !== chat) return
      renderChat()
      renderThinkingSelect()
    })
  }
  // 编辑重发 / 从这里分支 stays through a redraw of the same chat (memory tidied, the server's news, back to the page):
  // only another chat, or a path without the place it sends from, ends it.
  const from = ui.branchFrom?.parentId
  if (switched || !chat || (from && !chat.path.some(node => node.id === from))) ui.branchFrom = null
  renderChat()
  renderChats()
  renderSide()
  showScriptButtons(chat)
  if (switched) broadcastEvent(TAVERN_EVENTS.CHAT_CHANGED, chat.id)
  if (switched || !chat) extensionsUi?.chatOpened(chat)
  tellFramesChat(chat, switched)
  if (switched && readingDevice) requestAnimationFrame(readingDevice.savePlace)
  lookAtChat()
}

// What the card frames last heard of the open chat (tellFramesChat): its latest floor, variables and last floors' words.
let framesHeard = ''
const wordsNear = chat => JSON.stringify(chat.path.slice(-5).map(node => node.raw ?? node.text ?? ''))

/**
 * The chat moved on (a reply, 补写变量, 编辑状态, a swipe, a rollback, a change from another device): the frames that
 * stay open (a card script's window, a message frame kept as it was) get the new latest floor and variables, and MVU's
 * update event when they changed. A frame made by this redraw has them already, and is not loaded yet to hear it.
 */
function tellFramesChat(chat, switched) {
  if (!chat?.path?.length) return
  const tip = chat.path.at(-1)
  const state = JSON.stringify(chat.state ?? {})
  // The words of the floors told below too: a script that changed a reply's text goes on reading, and writing back, the old.
  const heard = `${chat.id}\n${tip.id}\n${chat.path.length}\n${state}\n${wordsNear(chat)}`
  if (heard === framesHeard) return
  const [beforeChat, , , beforeState] = framesHeard.split('\n')
  framesHeard = heard
  if (switched) return
  const context = frameContextFor(chat, tip)
  if (!context) return
  // The last few floors: the frames keep what they had of the rest.
  const near = context.messages.filter(message => message.message_id >= context.lastId - 4)
  broadcastChat({ lastId: context.lastId, messages: near, latest: chat.state ?? {}, changed: beforeChat === chat.id && beforeState !== state })
}

/**
 * The frames were told the chat's new state on its own (broadcastState: a frame's write, the card's scripts on the
 * server): what they heard of it is that, so the next tellFramesChat of the same floor does not tell it again as a change
 * (MVU's update event to every frame, the writer's too, which may write again).
 */
function framesHeardState(chat) {
  const [chatId, tipId, length] = framesHeard.split('\n')
  if (!chat?.path?.length || chatId !== chat.id || tipId !== chat.path.at(-1).id || length !== String(chat.path.length)) return
  framesHeard = `${chatId}\n${tipId}\n${length}\n${JSON.stringify(chat.state ?? {})}\n${wordsNear(chat)}`
}

// Apply the actual view, then notify scripts synchronously while it is current.
// A delayed acknowledgement cannot announce a floor on a branch we left.
function publishMessage(view, type, nodeId, after) {
  return publishView(view, fresh => {
    displayChat(fresh)
    if (fresh !== view && !fresh.path.some(node => node.id === nodeId)) return
    messageEvent(type, nodeId)
    after?.()
  })
}

/** One of SillyTavern's events about a message of the open chat, with its floor, to the card frames (compat.js). */
function messageEvent(type, nodeId) {
  const at = ui.chat?.path.findIndex(node => node.id === nodeId) ?? -1
  broadcastEvent(type, at >= 0 ? at : (ui.chat?.path.length ?? 1) - 1)
}

// 脚本按钮 (web/card-scripts.js): loaded the first time a card with such buttons is opened, so every other card (and a
// server from before the file) goes without it.
let cardScriptsUi = null
// The phone's back key (android MainActivity.onBackPressed) asks this first: a script's big or full window takes it.
// Then an open 经营 board that has the whole screen, then what the visual novel has open.
// Above them all, the window opened last: as Esc does (its own 'cancel': a level up in 设置, a question before edits are
// lost, a pane of its own closed first), else the ← 返回 it shows ([data-back]), else it closes.
window.agentTavernBack = () => {
  const top = topDialog()
  if (!top) return Boolean(cardScriptsUi?.back() || sim.board?.back() || vnUi?.closeTop())
  if (!top.dispatchEvent(new Event('cancel', { cancelable: true }))) {
    // A battle is left by its own buttons; Esc takes back the last thing picked.
    if (top.matches('.battle')) top.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    return true
  }
  if (!top.open) return true
  const back = [...top.querySelectorAll('[data-back]')].find(button => button.getClientRects().length)
  if (back) back.click()
  else top.close()
  return true
}
// What a preset's scripts may do (scriptPermissions below), by preset id, as last read or given here.
const presetAnswers = new Map()

/**
 * The chat's preset's scripts for the page, as its detail lists them: { id, name, sign } (sign changes with its
 * scripts and their switches), or null when it has none (nearly always).
 */
function presetPageScripts(chat) {
  const detail = chat?.presetId ? ui.presetDetails.get(chat.presetId) : null
  const list = detail?.helperSaved && Array.isArray(detail.helperList) ? detail.helperList : []
  if (!list.some(item => item.on && mayRunOnPage(item))) return null
  return { id: chat.presetId, name: detail.name ?? '', sign: JSON.stringify([detail.helperReadAt ?? '', ...list.map(item => [item.name, item.on])]) }
}

/** The global scripts for the page: { sign } (changes with them and their switches), or null when none on runs there. */
function globalPageScripts() {
  const list = ui.globalScripts?.helperList ?? []
  if (!list.some(item => item.on && mayRunOnPage(item))) return null
  return { sign: JSON.stringify([ui.globalScripts.helperReadAt ?? '', ...list.map(item => [item.name, item.on]), ...pluginsList().map(plugin => [plugin.id, plugin.uses, plugin.hosts])]) }
}

/**
 * Plugins uninstalled (here, in the workshop or on another device: the server remembers them): their scripts'
 * variables in this browser go, under their id and under the name they had before, but a script of the player's that
 * has such a name now keeps its own (the reviewer's L3 on e0a4c7f).
 */
function forgetGonePlugins(view) {
  const gone = Array.isArray(view?.gonePlugins) ? view.gonePlugins : []
  // Once for each in this browser, with the player's scripts under its name when it went kept (`keep`): one added
  // since, under such a name, starts with nothing of the plugin's and keeps what it saves after (the reviewer's L3-a).
  const done = new Set(JSON.parse(localStorage.getItem(GONE_FORGOTTEN) || '[]'))
  const now = gone.filter(one => !done.has(String(one.id)))
  if (!now.length) return
  for (const one of now) {
    localStorage.removeItem('cicatavern.overlay.' + one.id)
    localStorage.removeItem('cicatavern.overlay.prefs.' + one.id)
  }
  for (const one of now) forgetScriptVariables([`plugin/${one.id}/`, `global/${one.name}/`], (one.keep ?? []).map(name => `global/${name}`))
  localStorage.setItem(GONE_FORGOTTEN, JSON.stringify([...done, ...now.map(one => String(one.id))].slice(-200)))
}
// Which uninstalled plugins this browser has forgotten the script variables of (forgetGonePlugins).
const GONE_FORGOTTEN = 'agent-tavern:gone-plugins-forgotten'

/** The global scripts changed (酒馆助手脚本): the open chat starts them anew, and its scripts' events are asked again. */
function globalScriptsChanged(view) {
  ui.globalScripts = view
  forgetGonePlugins(view)
  // A plugin put in or taken out: the line above the input box names it as it is now (针对性复核 G3).
  renderDraftWriters()
  refreshOverlays()
  // The sound of a plugin that is off, gone or without 播放声音 now: it could not stop it itself any more.
  stopAudioOf(owner => {
    if (!PLUGIN_OWNER.test(owner)) return false
    const plugin = pluginOfOwner(owner)
    return !pluginRunnable(plugin) || Boolean(plugin.off?.includes('audio'))
  })
  scriptEventLists.clear()
  showScriptButtons(ui.chat)
  showPluginPanels(ui.chat)
}

// 插件 (web/plugins.js): loaded when there is one, or when its window is first opened.
// Overlay tools have their own bridge: no frameContext, message data or
// direct access to the host DOM. Navigation follows the normal sidebar path.
let overlays = null
// What a plugin reaches across cards and chats (web/plugin-library.js), for its overlay and its other frames.
let pluginLibrary = null
const placeNow = () => ({ cardId: ui.cardId, chatId: ui.chat?.id ?? null })
async function loadPluginLibrary() {
  if (!pluginLibrary) {
    const { initLibrary } = await import('/plugin-library.js')
    pluginLibrary = pluginLibrary ?? initLibrary({
      api, plugins: pluginsList, avatarThumb,
      chosen: id => Array.isArray(ui.globalScripts?.scriptPermissions?.byPlugin?.[id]?.off),
      cards: () => ui.cards, current: placeNow, pending: () => Boolean(navigation.pending),
      select: (id, chatId) => id === ui.cardId && chatId
        ? openChat(chatId) : selectCard(id, { byHand: true, chatId }),
      screens: {
        settings: () => openSettings(), presets: () => presetsUi.open(), worldbooks: () => openBookManager(),
        gallery: () => openGallery(), memory: () => openMemory(), plugins: async () => (await loadPlugins()).open(),
      },
      async editCard(id, change) {
        await api(`/api/cards/${id}/organize`, { method: 'PUT', body: change })
        await refreshCards()
      },
      rename: saveChatTitle,
    })
  }
  return pluginLibrary
}
/** Another chat is open: known to the plugins the player lets read the lists. */
function visitedChat(id) {
  if (!pluginLibrary) return
  pluginLibrary.visit(id)
  overlays?.changed()
  const frames = document.querySelectorAll('iframe[data-card^="plugin:"]')
  for (const frame of frames) {
    const plugin = frameListens(frame) && pluginOfOwner(frame.dataset.card)
    if (plugin && pluginRunnable(plugin) && pluginLibrary.can(plugin, 'navigationRead')) frame.contentWindow?.postMessage({ agentTavernPlace: placeNow() }, '*')
  }
}
// What this browser itself kept of a plugin's 权限 before they were the server's (plugin-library.js carry).
const keptTicks = plugin => {
  try {
    return /"grants"/.test(localStorage.getItem('cicatavern.overlay.' + plugin.id) ?? '')
  } catch {
    return false
  }
}
const refreshOverlays = guard(async () => {
  const running = pluginsList().filter(pluginRunnable)
  if (!pluginLibrary && !running.some(p => p.pages?.overlay || p.uses?.includes('navigationRead')) && !pluginsList().some(keptTicks)) return
  const library = await loadPluginLibrary()
  library.refresh()
  if (!overlays && !running.some(p => p.pages?.overlay)) return
  if (!overlays) {
    const { initOverlays } = await import('/plugin-overlays.js')
    overlays = overlays ?? initOverlays({
      api, el, toast, plugins: pluginsList, library, askPage,
      pressed: notePress,
      boards: () => frameBoards(frameSheetFor(ui.chat), frameSimFor(ui.chat)),
      current: placeNow, pending: () => Boolean(navigation.pending),
      async dock(id, label, open, still) {
        const windows = open ? await scriptWindows() : cardScriptsUi
        if (open && !still()) return false
        windows?.setOverlayChip(id, label, open)
        return Boolean(windows)
      },
    })
    setOverlaysHear(overlays)
  }
  overlays.refresh()
})

// 扩展 (plans/86 第 3 节): code from local files run in this page (web/extensions.js), loaded only where something is
// installed, after everything else has started; the window that manages them when it is opened or a .cicaext comes in.
let extensionsUi = null
let extensionsWindow = null
async function loadExtensions() {
  if (extensionsUi) return extensionsUi
  const { initExtensions } = await import('/extensions.js')
  extensionsUi = extensionsUi ?? initExtensions({
    api, el, toast, guard, reportError,
    // With its button, if it has one.
    hideToast: text => { if (!toastBox.hidden && toastBox.textContent.startsWith(text)) hideToast() },
    getChat: () => ui.chat, getCard: () => ui.cardDetails.get(ui.chat?.cardId ?? ui.cardId) ?? null, getSettings: () => ui.settings,
    // Every message drawn anew, none kept as an extension left it.
    redraw() {
      drawing.chats.clear()
      renderChat()
    },
    menusChanged: showFrameMenu,
    registerCommand: slashCommands.register,
    // From here on a page that is held is noted as the extensions' start (安全模式), not as the chat's just opened.
    aboutToRun() {
      try {
        localStorage.removeItem(OPENING_KEY)
      } catch {
        // Nothing kept.
      }
    },
    version: ui.appVersion ?? '', edition: document.documentElement.dataset.edition ?? '',
    manage: guard(async () => (await loadExtensionsWindow()).open()),
  })
  setExtensionsHear(extensionsUi)
  return extensionsUi
}
async function loadExtensionsWindow() {
  const host = await loadExtensions()
  extensionsWindow = extensionsWindow ?? (await import('/extensions-window.js')).initExtensionsWindow({ api, el, toast, guard, host, openManual })
  return extensionsWindow
}

let pluginsUi = null
async function loadPlugins() {
  if (pluginsUi) return pluginsUi
  const module = await import('/plugins.js').catch(() => null)
  if (!module) throw new Error(t`插件要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`)
  pluginsUi = pluginsUi ?? module.initPlugins({
    api, el, toast, guard,
    getPlugins: pluginsList,
    getChat: () => ui.chat,
    // Its panels where the right column is a drawer (openPanelsDrawer).
    drawer: { open: openPanelsDrawer, close: closeDrawers, shown: () => isDrawer('right') && $('app').classList.contains('show-right') },
    // A frame of the plugin's own: the open chat as a script's frame sees it (or none open), its storage and addresses.
    // `storageOwner`: plugin:<id>, from the plugin's record (plugins.js), never its name.
    frameContext: (owner, storageOwner = owner) => ({ ...(ui.chat ? frameContextNow(ui.chat, ui.chat.path.at(-1)) : emptyFrameContext()), ...namesFor(owner), owner, storageOwner, storage: storedFrameStorage(storageOwner), storageRoom: frameStorageRoom(storageOwner), relay: scriptPermissions.allowedOrigins(owner) }),
    onChanged: view => globalScriptsChanged(view),
    permissions: scriptPermissions, cardName, pickModel: pickPluginModel,
    onRelayChange: owner => broadcastRelay(scriptPermissions.allowedOrigins(owner), owner),
    openChanges: plugin => openChanges({ by: `plugin:${plugin.id}`, name: plugin.name }),
    openWorkshop: () => workshopUi.open({ type: 'plugin' }),
    publish: id => publishUi.open({ type: 'plugin', localId: id }),
    saveFile: (name, text, message) => saveFile(name, text, message),
    forgetData: forgetFrameData,
    copyText,
    appVersion: () => ui.appVersion ?? '',
  })
  return pluginsUi
}
/** The right column's plugin panels for `chat` (none without one), once a plugin with a panel is on; and which plugins have a page in the menu by the input box. */
function showPluginPanels(chat) {
  showFrameMenu()
  // A plugin's board comes and goes with it.
  if (sim.board && ui.chat) refreshSimBoard()
  if (!pluginsUi && !pluginsList().some(plugin => pluginRunnable(plugin) && plugin.pages?.panel)) return
  loadPlugins().then(plugins => plugins.refresh(chat)).catch(() => {})
}
/** What a plugin's frame has with no chat open: nothing of a story. */
function emptyFrameContext() {
  return {
    app: ui.appVersion ?? '', messageId: 0, nodeId: '', lastId: 0, chatId: '', cardId: '', names: { user: '', char: '' }, generating: false,
    card: { avatar: '' }, persona: { description: '' }, assets: null, sheet: null, frameUi: null, books: { own: '', mounted: [], global: [] },
    vars: { message: {}, latest: {}, global: {}, chat: {} }, messages: [], storage: {}, scriptsOff: false, hosts: null,
    appOrigin: location.origin, relay: [], openings: 0, input: $('input').value, viewport: { width: innerWidth, height: innerHeight },
  }
}

async function scriptWindows() {
  if (!cardScriptsUi) {
    const module = await import('/card-scripts.js').catch(() => null)
    if (!module) return
    if (!cardScriptsUi) cardScriptsUi = module.initCardScripts({
      api, el, toast,
      getChat: () => ui.chat,
      frameContext: open => frameContextNow(open, open.path.at(-1)),
      // A preset's script keeps its storage and its addresses under the preset (preset:<id>), a global one under
      // `global`, not the card.
      // A plugin's script frame keeps its storage under plugin:<id> (`storageOwner`, from the plugin's record).
      ownerContext: (owner, storageOwner = owner) => ({ ...namesFor(owner), storageOwner, storage: storedFrameStorage(storageOwner), storageRoom: frameStorageRoom(storageOwner), relay: scriptPermissions.allowedOrigins(owner) }),
      serverEvent: (type, args, owner) => sendScriptEvent(type, args, { redraw: true, owner }),
      pluginOf: id => pluginById(id),
      // How a plugin's own window shows, to its panel and settings page (CicaTavern.scriptWindow).
      toPluginFrames: (id, message) => {
        for (const frame of document.querySelectorAll(`iframe[data-card="${CSS.escape(`plugin:${id}`)}"]:not(.script-frame)`)) if (frameListens(frame)) frame.contentWindow?.postMessage(message, '*')
      },
      // A script that failed as it started, whole in 错误日志 (its toast is cut short).
      logError: (message, stack) => reportError(t`卡的脚本`, { message, stack }),
    })
  }
  return cardScriptsUi
}

// Counted up when the open chat's card was changed by a plugin, a script or an undo: its scripts are read again (libraryChanged).
let cardScriptsTurn = 0
async function showScriptButtons(chat) {
  showPluginPanels(chat)
  if (chat?.presetId) await loadPresetDetail(chat.presetId)
  if (chat && ui.chat?.id !== chat.id) return
  const card = chat ? ui.cards.find(item => item.id === chat.cardId) : null
  const preset = presetPageScripts(chat)
  const global = globalPageScripts()
  if (!card?.pageScripts && !preset && !global && !cardScriptsUi) return
  if (!cardScriptsUi && !(await scriptWindows())) return
  if (chat && ui.chat?.id !== chat.id) return
  const open = ui.chat && (card?.pageScripts || preset || global) ? ui.chat : null
  // Its scripts switched off or on in the chat: started or stopped (发版前审查 3; pageScripts says what it has, not whether on).
  await cardScriptsUi.show(open, { card: Boolean(card?.pageScripts) && card?.scriptsOff !== true, cardName: card?.name ?? '', cardSign: cardScriptsTurn, preset, global })
}

/**
 * The open chat as the server has it after something it goes by was changed. Drawn again only where its messages show it:
 * drawing takes the latest reply's frames away, and the script that made the change may be in one, not done yet.
 */
function chatFollows(view) {
  if (!stillOpen(view.id)) return
  const key = chat => `${chat.presetName}\n${drawingKey(chat, scriptsFor(chat))}`
  if (key(view) !== key(ui.chat)) return setChat(view)
  publishView(view, fresh => {
    carryDisplayRenders(ui.chat, fresh)
    ui.chat = fresh
    renderSide()
  })
}

/** What a frame knows by name of the player's things, as the server last said (compat.js getPresetNames and the rest). A plugin that asks for neither the personas nor the cards has the chat's own alone. */
function namesFor(owner) {
  const info = ui.chat && ui.frameInfo?.chatId === ui.chat.id ? ui.frameInfo : null
  const plugin = pluginOfOwner(owner)
  const may = codes => !plugin || codes.some(code => plugin.uses?.includes(code))
  const { current, items = [], description } = info?.personas ?? {}
  return {
    presetNames: info?.presets ?? null,
    personas: info?.personas ? { current, description, items: may(['personas']) ? items : items.filter(item => item.id === current) } : null,
    characters: may(['characters', 'navigationRead']) ? ui.cards.map(({ id, name }) => ({ id, name })) : [],
  }
}

/** Something was made, renamed or deleted, or the chat goes by another: every frame knows it by name from now on. */
async function tellFramesNames() {
  const chatId = ui.chat?.id
  const fresh = chatId && await api(`/api/chats/${chatId}/frame-info`).catch(() => null)
  if (fresh && ui.chat?.id === chatId) ui.frameInfo = { ...fresh, chatId }
  sayFramesNames()
}
function sayFramesNames() {
  const info = ui.chat && ui.frameInfo?.chatId === ui.chat.id ? ui.frameInfo : null
  broadcastNames(owner => ({ ...namesFor(owner), ...(info?.books ? { books: info.books, persona: { description: info.persona?.description ?? '' }, names: ui.chat.names } : {}) }))
}

let libraryApi = null
// The changes this page's frames made and it has gone along with (each one's time): the server's word of one says nothing new.
const followedChanges = new Set()
/** The player's presets, personas, cards and lorebooks, for a frame (web/library-api.js). */
async function answerLibrary(method, args, context) {
  presetDenied(method, context.card)
  // The chat it is asked in, which its 'current' and 'in_use' are of: another may be open when its turn comes.
  const chatId = ui.chat?.id ?? ''
  libraryApi = libraryApi ?? import('/library-api.js').then(({ initLibraryApi }) => initLibraryApi({
    api, toast, nameOf: codeOwnerName, changesUi,
    presetName: chat => (!usesBasic(chat) ? chat.presetName : chat.presetId === VN_ID ? t`视觉小说预设` : t`基础预设`),
    getChat: () => ui.chat,
    // The lists follow by themselves (noteChange 'library'); what the asking script may read next is here before its answer.
    follow: async ({ change, chat }) => {
      if (change) followedChanges.add(change.at)
      const keys = (change?.items ?? []).map(item => item.key)
      if (keys.some(key => key.startsWith('card:'))) await refreshCards()
      if (chat || keys.some(key => key.startsWith('preset:'))) await cardScriptsUi?.refreshPresets?.()
      if (chat) chatFollows(chat)
      await tellFramesNames()
    },
  }), error => {
    libraryApi = null
    throw error
  })
  return (await libraryApi)(method, args, { ...context, chatId })
}

/** 改动和回收站 (web/changes.js): its window, the notice after a change with its 撤销, and taking one back. */
let changesLoaded = null
function changesUi() {
  changesLoaded = changesLoaded ?? import('/changes.js').then(({ initChanges }) => initChanges({
    api, el, toast, guard,
    getChat: () => ui.chat,
    onChat: chat => setChat(chat),
    onChanged: async keys => {
      await libraryChanged(keys)
      if (keys.some(key => /^card:/.test(key))) await refreshChats()
    },
  }), () => {
    changesLoaded = null
    throw Object.assign(new Error(t`改动和回收站要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
  })
  return changesLoaded
}
const openChanges = guard(async options => (await changesUi()).open(options))
/** After the player deleted something: said, with 撤销 (changes.js deleted). */
const sayDeleted = guard(async said => (await changesUi()).deleted(said))

/**
 * Presets, cards, lorebooks, personas or what picks them were changed elsewhere (a script, an undo, another page): what
 * this page keeps of them is read again. `keys` as server/changes.mjs names them. `told`: the frames have it already.
 */
async function libraryChanged(keys, { told = false } = {}) {
  const ids = type => keys.filter(key => key.startsWith(`${type}:`)).map(key => key.slice(type.length + 1))
  const shown = ui.chat && drawingKey(ui.chat, scriptsFor(ui.chat))
  if (ids('card').length) await refreshCards()
  for (const id of ids('preset')) presetEdited(id)
  for (const id of ids('card')) ui.cardDetails.delete(id)
  if (ids('preset').length && !told) await cardScriptsUi?.refreshPresets?.()
  if (keys.includes('picks')) ui.settings = await api('/api/settings')
  if (ids('book').length || ids('card').includes(ui.cardId) || keys.includes('picks')) await booksChanged({ mounts: ids('book') })
  if (personas && ui.personas) for (const [kind, url] of [['persona', '/api/personas'], ['style', '/api/styles']]) {
    if (ids(kind).length || keys.includes('picks')) personasChanged(kind, await api(url))
  }
  if (ids('card').includes(ui.chat?.cardId)) {
    await loadCardDetail(ui.chat.cardId)
    // Only for what its messages show of the card (chatFollows says why).
    if (ui.chat && drawingKey(ui.chat, scriptsFor(ui.chat)) !== shown) renderChat()
    // Its scripts: those that are others now start anew.
    cardScriptsTurn++
    scriptEventLists.clear()
    showScriptButtons(ui.chat).catch(() => {})
  }
  if (!told) await tellFramesNames()
  // The windows that edit one of these, where one is open.
  presetsUi.changedElsewhere(ids('preset'))
  booksUi.changedElsewhere([...ids('book'), ...ids('card').map(id => `card-${id}`)])
  personasUi?.changedElsewhere(ids('persona'), ids('style'))
  regexUi.changedElsewhere(keys)
  cardEditUi.current()?.changedElsewhere(ids('card'))
}

const openChat = guard(async (id, { visit = true } = {}) => {
  const recorded = perf.begin('open', ui.chats.find(chat => chat.id === id)?.title ?? id, { within: ['switch'] })
  try {
    await navigate(ui.cardId, id, intent => showChat(id, intent), { visit })
  } finally {
    recorded({ messages: ui.chat?.id === id ? ui.chat.path.length : undefined })
  }
})

async function showChat(id, intent, selection = {}) {
  intent.chatId = id
  await syncBeforeOpen(id)
  if (!intent.current()) return
  // Once sync has completed, the new card's rule book is independent of
  // the chat payload. Same-card navigation still reuses the loaded rules.
  const bookRead = rules.cardId !== intent.cardId ? readRuleBook(intent.cardId) : null
  const view = await api(`/api/chats/${id}?frameInfo=1`)
  if (!intent.current()) return
  const info = view.frameInfo
  delete view.frameInfo // keep the ticket attached to the original view
  await prepareSelection(intent, selection, view, info, bookRead)
}

async function prepareSelection(intent, selection, view, frameInfo, bookRead = null) {
  const [game, info] = await Promise.all([
    readRules(view, false, bookRead),
    frameInfo ?? api(`/api/chats/${view.id}/frame-info`).catch(() => null),
    selection.card ? null : loadCardDetail(view.cardId, intent),
    loadPresetDetail(view.presetId, intent),
  ])
  if (!intent.current()) return
  if (viewOrder.changed(view, ui.chat)) {
    // Still the same click, but a save landed while this view or its dependencies
    // were being fetched. Refresh the selection, never replay the write.
    const fresh = await api('/api/chats/' + view.id + '?frameInfo=1')
    if (!intent.current()) return
    const nextInfo = fresh.frameInfo
    delete fresh.frameInfo
    if (selection.chats) selection = { ...selection, chats: await api('/api/chats?cardId=' + view.cardId) }
    if (intent.current()) return prepareSelection(intent, selection, fresh, nextInfo)
    return
  }
  commitSelection(intent, { ...selection, view, info, game })
}

// A completed write is kept by the server even if the user has since moved away.
async function openCreatedChat(create) {
  const cardId = ui.cardId
  let selected = null
  await navigate(cardId, '', async intent => {
    const view = await create()
    if (!intent.current()) return
    intent.chatId = view.id
    const chats = await api(`/api/chats?cardId=${cardId}`)
    if (!intent.current()) return
    await prepareSelection(intent, { chats }, view)
    if (intent.current()) selected = view
  }, { retryable: false })
  return selected
}

const newChat = guard(async () => {
  if (navigation.pending) return
  const before = navigation.version
  const card = await api(`/api/cards/${ui.cardId}`)
  if (navigation.version !== before || card.id !== ui.cardId) return
  // 读小说: a book is read in its own chat; 新对话 opens it where it was left (made again when it was deleted).
  if (card.novel) return novelVnUi.resumeBook(card.id)
  const texts = card.greetingTexts.length ? card.greetingTexts : ['']
  // 剧本: the card's plots to start on, its default one picked; 自由发挥 is none.
  const plots = (card.plots ?? []).filter(plot => plot.scenes?.length)
  ui.newPlot = plots.some(plot => plot.id === card.defaultPlot) ? card.defaultPlot : ''
  $('greeting-plots').hidden = !plots.length
  // 剧本 that goes with an opening of its own: that one is marked among them, and brought into view.
  const markOpening = () => {
    const plot = plots.find(item => item.id === ui.newPlot)
    ;[...$('greetings').children].forEach((item, index) => {
      item.classList.toggle('plot-greeting', plot?.greeting === index)
      item.dataset.plotNote = plot?.greeting === index ? t`剧本「${plot.name}」从这个开场开始` : ''
    })
    if (Number.isInteger(plot?.greeting)) $('greetings').children[plot.greeting]?.scrollIntoView({ block: 'nearest' })
  }
  $('greeting-plots').replaceChildren(...(plots.length ? plotChoices(plots, card.plotEndings, markOpening) : []))
  if (texts.length === 1 && !plots.length) return startChat(0)
  const pick = index => {
    $('greeting-dialog').close()
    startChat(index)
  }
  $('greeting-count').textContent = t`${texts.length} 个开场。点一下文字读完整的，再选一个开始。`
  $('greetings').replaceChildren(...texts.map((text, index) => greetingItem(text, index, pick)))
  $('greeting-dialog').showModal()
  $('greetings').scrollTop = 0
  // Only the ones cut short open.
  for (const item of $('greetings').children) {
    const body = item.querySelector('.greeting-text')
    item.querySelector('.greeting-more').hidden = body.scrollHeight <= body.clientHeight + 1
  }
  markOpening()
})

/** 剧本 in 选择开场白: 自由发挥 or one of the card's plots (an imported one does not tell how many endings it has). */
function plotChoices(plots, endings = {}, onPick = () => {}) {
  const choice = (id, name, note) => {
    const radio = el('input', { type: 'radio', name: 'new-plot', value: id, checked: ui.newPlot === id })
    radio.addEventListener('change', () => {
      ui.newPlot = id
      onPick()
    })
    return el('label', { class: 'plot-choice' }, [radio, el('span', {}, [el('b', { text: name }), note ? el('small', { class: 'muted', text: note }) : null].filter(Boolean))])
  }
  return [
    el('p', { class: 'greeting-plots-head', text: t`剧本` }),
    choice('', t`自由发挥`, t`不用剧本`),
    ...plots.map(plot => {
      const got = plot.scenes.filter(scene => scene.ending && endings[plot.id]?.[scene.id]).length
      return choice(plot.id, plot.name, [plot.intro, plot.volumes?.length > 1 ? t`${plot.volumes.length} 卷` : '', plot.source === 'imported' ? t`${plot.scenes.length} 幕 · 多个结局` : t`${plot.scenes.length} 幕 · ${plot.scenes.filter(scene => scene.ending && !scene.side).length} 个结局`, got ? t`达成过 ${got} 个结局` : ''].filter(Boolean).join(' · '))
    }),
  ]
}

/** One opening in 选择开场白: its first lines (blank lines left out), the whole of it on a tap, and a button to start with it. */
function greetingItem(text, index, pick) {
  // 建角页: a placeholder the chat turns into the form.
  const whole = text.replaceAll('<CreationPage/>', t`（先填一张开局的表）`).trim() || t`（空开场）`
  const brief = whole.replace(/\n\s*\n+/g, '\n')
  const item = el('li', { class: 'greeting' })
  const body = el('div', { class: 'greeting-text', text: brief })
  const more = el('button', { type: 'button', class: 'btn small ghost greeting-more', text: t`展开全文`, 'aria-expanded': 'false' })
  const toggle = () => {
    if (more.hidden) return
    const open = item.classList.toggle('open')
    body.textContent = open ? whole : brief
    more.textContent = open ? t`收起` : t`展开全文`
    more.setAttribute('aria-expanded', String(open))
    if (!open) item.scrollIntoView({ block: 'nearest' })
  }
  body.addEventListener('click', toggle)
  more.addEventListener('click', toggle)
  item.append(
    el('div', { class: 'greeting-head' }, [el('b', { text: t`开场 ${index + 1}` }), el('span', { text: t`${[...whole].length} 字` })]),
    body,
    el('div', { class: 'greeting-foot' }, [more, el('button', { type: 'button', class: 'btn small greeting-use', text: t`用这个开场`, onclick: () => pick(index) })]),
  )
  return item
}

const startChat = guard(async greetingIndex => {
  const chat = await openCreatedChat(() => api('/api/chats', { method: 'POST', body: { cardId: ui.cardId, greetingIndex, plotId: $('greeting-plots').hidden ? '' : ui.newPlot ?? '' } }))
  if (!chat) return
  ui.directTipClosed = false
  $('input').focus()
  // 做成视觉小说 waited for the opening to be picked.
  const ready = ui.vnPending
  ui.vnPending = null
  if (ready?.cardId === chat.cardId) await vnUi.makeReady(ready.cardId, ready.places)
})

/** Regex scripts: the global ones, the chat's preset's, its card's, then the 正则集 on its card (all cached), as the server applies them. */
function scriptsFor(chat, { drop = null } = {}) {
  const card = ui.cardDetails.get(chat?.cardId)
  // drop: the sources left out (workshopSources keys: preset:<id>, set:<id>), told apart by where they come from, never
  // by a script's id (ids repeat: script-1, script-2… in every file that had none, 第四次复核 P5).
  const preset = ui.presetDetails.get(chat?.presetId)
  const sets = drop ? (ui.regexSets ?? []).filter(set => !drop.has(`set:${set.id}`)) : ui.regexSets
  const listed = chatScriptList({ global: ui.globalRegex, preset: drop?.has(`preset:${preset?.id}`) ? [] : preset?.regexScriptList ?? [], card: card?.regexScriptList ?? [], cardId: chat?.cardId, sets, changes: chat?.regexChanges ?? null })
  // Copies of the workshop's regex, wherever they were put: by the file they came from (copy:<print>, 第六次复核 T2). And
  // what a plugin added or changed in this chat, by that plugin (plugin:<id>, 专门复核 W1).
  const scripts = drop ? listed.filter(script => !(script.workshopPrint && drop.has(`copy:${script.workshopPrint}`)) && !(script.by && drop.has(script.by))) : listed
  // A card creator card's bar is drawn here from its layout; its SillyTavern copy stays out. One found never to finish
  // on a chat's text (正则限时 below) is left out of what this page draws.
  const shown = slowRegex.size ? scripts.filter(script => !slowRegex.has(script.findRegex)) : scripts
  return card?.statusBar ? withoutOwnStatus(shown) : shown
}

// ─── 正则限时: a chat whose opening held the page ─────────────────────
// A display regex runs in this page and cannot be stopped once it starts: one that backtracks without end (/^(a+)+$/
// on a long run of a's) holds the page, and on a phone every card frame with it, so nothing answers a tap, and
// the app, started again, opens the same chat again. The server bounds the time of the ones it runs
// (server/regex-guard.mjs); here a chat being opened is marked until the page has been free for a moment after
// drawing it. Still marked at the next start, it held the page: it is not opened by itself then, its display regex
// is run in a worker (web/regex-vet.js) with a bound on each, and one that runs past it is left out of what this
// page draws (kept in this browser, by its pattern: changed, it is tried again). With no regex at fault (a card's own
// script that never ends, in a frame that shares the page's thread), the chat stays unopened at each start until it
// is opened once without holding the page.
const OPENING_KEY = 'cicatavern.opening'
const HELD_KEY = 'cicatavern.heldChat'
const OPEN_SETTLE_MS = 4000
const SLOW_REGEX_KEY = 'cicatavern.slowDisplayRegex'
const VET_START_MS = 15_000 // the worker's own start, slower on a phone
const VET_STEP_MS = 3000 // one script on one message
const VET_TOTAL_MS = 90_000
const slowRegex = new Set((() => {
  try {
    const kept = JSON.parse(localStorage.getItem(SLOW_REGEX_KEY))
    return Array.isArray(kept) ? kept.filter(item => typeof item === 'string') : []
  } catch {
    return []
  }
})())

function keepSlowRegex(patterns) {
  for (const pattern of patterns) slowRegex.add(pattern)
  try {
    localStorage.setItem(SLOW_REGEX_KEY, JSON.stringify([...slowRegex].slice(-50)))
  } catch {
    // Private mode: for this page only.
  }
}

function clearOpening() {
  clearTimeout(markOpening.timer)
  try {
    localStorage.removeItem(OPENING_KEY)
  } catch {
    // Nothing kept.
  }
}

/**
 * The chat about to be drawn, until the page has been free for OPEN_SETTLE_MS after it (a timer held up with it), or
 * goes out of sight: an app put away right after it started was not held, and a page that is held runs nothing.
 */
function markOpening(chat) {
  clearTimeout(markOpening.timer)
  try {
    localStorage.setItem(OPENING_KEY, JSON.stringify({ chatId: chat.id, title: chat.title ?? '' }))
  } catch {
    return
  }
  markOpening.timer = setTimeout(() => {
    clearOpening()
    try {
      if (JSON.parse(localStorage.getItem(HELD_KEY))?.chatId === chat.id) localStorage.removeItem(HELD_KEY)
    } catch {
      // Nothing kept.
    }
  }, OPEN_SETTLE_MS)
}
document.addEventListener('visibilitychange', () => { if (document.hidden) clearOpening() })
addEventListener('pagehide', clearOpening)

/** The chat whose opening held the page ({ chatId, title }), until it is opened once without holding it. */
function takeHeldOpening() {
  try {
    const opening = JSON.parse(localStorage.getItem(OPENING_KEY))
    localStorage.removeItem(OPENING_KEY)
    const fresh = typeof opening?.chatId === 'string'
    if (fresh) localStorage.setItem(HELD_KEY, JSON.stringify(opening))
    const held = JSON.parse(localStorage.getItem(HELD_KEY))
    return typeof held?.chatId === 'string' ? { ...held, fresh } : null
  } catch {
    return null
  }
}

/**
 * The display scripts that never finish on `chat`'s messages, each stopped after VET_STEP_MS; null when the worker
 * could not run (an old app view, a server from before regex-vet.js).
 */
function vetDisplay(chat) {
  const scripts = scriptsFor(chat)
  const items = chat.path.map((node, index) => ({
    text: blockShown(node.raw ?? node.text ?? ''),
    placement: node.role === 'user' ? PLACEMENT.USER_INPUT : PLACEMENT.AI_OUTPUT,
    depth: chat.path.length - 1 - index,
  }))
  const started = performance.now()
  const found = []
  return new Promise(resolve => {
    let worker = null
    let timer = null
    const finish = result => {
      clearTimeout(timer)
      worker?.terminate()
      resolve(result)
    }
    const run = () => {
      if (!scripts.length) return finish(found)
      if (performance.now() - started > VET_TOTAL_MS) return finish(found)
      let running = null // { at, index }: the script that started last
      try {
        worker = new Worker('/regex-vet.js', { type: 'module' })
      } catch {
        return finish(null)
      }
      const arm = ms => {
        clearTimeout(timer)
        timer = setTimeout(() => {
          worker.terminate()
          if (!running) return finish(found.length ? found : null)
          found.push(scripts[running.index])
          run()
        }, ms)
      }
      worker.onmessage = ({ data }) => {
        if (data.done) return finish(found)
        running = data
        arm(VET_STEP_MS)
      }
      worker.onerror = () => finish(found.length ? found : null)
      arm(VET_START_MS)
      worker.postMessage({ scripts, items, names: chat.names ?? {}, skip: found.map(script => scripts.indexOf(script)) })
    }
    run()
  })
}

/** A chat that held the page, not opened by itself: its display regex tried first, then opened if one was the cause. */
async function recoverHeldChat(id, title, fresh, intent) {
  const name = title || t`上次的对话`
  if (fresh) reportError('freeze', { message: `打开对话时页面没有反应：${name}` }) // i18n-ignore: the error log is read in Chinese
  toast(t`之前打开「${name}」时页面没有反应，正在检查原因…`, VET_TOTAL_MS)
  const view = await api(`/api/chats/${id}`)
  if (!intent.current()) return
  await Promise.all([loadCardDetail(view.cardId, intent), loadPresetDetail(view.presetId, intent)])
  if (!intent.current()) return
  const slow = await vetDisplay(view)
  if (!intent.current()) return
  if (slow?.length) {
    keepSlowRegex(slow.map(script => script.findRegex))
    for (const script of slow) reportError('slow-regex', { message: `${script.scriptName || '?'}: ${script.findRegex}`.slice(0, 500) }) // i18n-ignore: as written in the card
    if (ui.cardId !== view.cardId) return
    // The card's selection is committed already (showCard), so this intent is spent: the chat is opened as a
    // navigation of its own, as picking it in the list would.
    await openChat(id)
    if (ui.chat?.id !== id) return
    toast(t`正则「${slow.map(script => script.scriptName || script.findRegex.slice(0, 30)).join(t`、`)}」在这段对话上跑不完，卡住了页面，这台设备上显示时先跳过它。可以在 设置 → 写作 → 正则 里关掉或修改。`, 15_000)
    return
  }
  if (ui.cardId !== view.cardId || ui.chat) return
  toast(t`之前打开「${name}」时页面没有反应，这次没有自动打开它。可能是这张卡的界面脚本卡住了：可以先导出或删掉这段对话，或者再试一次。`, 30_000, { action: { text: t`仍然打开`, run: () => openChat(id) } })
}

/**
 * The status bar layout for a reply: the card's own (card creator cards), else,
 * with the built-in preset's 状态栏 on, one laid out from the variables.
 */
function statusSpecFor(chat, node) {
  const own = ui.cardDetails.get(chat.cardId)?.statusBar
  if (own) return withNewcomers(own, node.state ?? {})
  const builtin = !chat.presetId || usesOwnPreset(chat)
  if (!builtin || ownOptionsOf(chat.presetId).statusBar === 'off') return null
  return autoStatusSpec(node.state ?? {})
}

/** The state before a reply: the assistant message before it on the path. */
function previousState(chat, node) {
  const index = chat.path.findIndex(n => n.id === node.id)
  return chat.path.slice(0, Math.max(0, index)).reverse().find(n => n.role === 'assistant')?.state ?? null
}

function fillInput(text, by = []) {
  const input = $('input')
  putDraft(text, { by })
  input.setSelectionRange(text.length, text.length)
}

/** 点选项: added to what the input box holds, on a line of its own, so several can go together; picked again, it comes out. */
function pickChoice(text, node = null) {
  const input = $('input')
  const lines = input.value.split('\n')
  const at = lines.findIndex(line => line.trim() === text)
  // A choice a plugin wrote is its, in the box too (第十二次复核 AA3).
  putDraft(text, { by: choiceWriters(node), value: at >= 0 ? lines.filter((_, i) => i !== at).join('\n').trim() : input.value.trim() ? `${input.value.trimEnd()}\n${text}` : text })
  input.setSelectionRange(input.value.length, input.value.length)
  markPicked()
}

/** The choices whose line is in the input box show it. */
function markPicked() {
  const lines = new Set($('input').value.split('\n').map(line => line.trim()))
  for (const item of document.querySelectorAll('#transcript .choice-item')) item.classList.toggle('picked', lines.has(item.querySelector('.choice-text')?.textContent ?? ''))
}

// ─── 游戏规则 ───────────────────────────────────────────────────────────
// The open card's rule book, and the page's side of the rules (web/game-play.js) when there is any use for it.
const rules = { cardId: null, book: null, play: null, sound: null }
const rulesRunning = () => rules.play && rules.book && rules.book.level !== 'off'
// The turn's operations (used a thing, put one right): per chat, for the reply they were made on. { chatId: { tip, ops } }
const QUEUE_KEY = 'cicatavern.gameQueue'

function queues() {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY)) ?? {}
  } catch {
    return {}
  }
}

function keepQueues(all) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(all))
  } catch {
    // Private mode: gone with the page.
  }
}

const queueOf = chat => {
  const entry = chat ? queues()[chat.id] : null
  return entry && entry.tip === chat.path.at(-1)?.id ? entry.ops : []
}

function setQueue(chat, ops) {
  const all = queues()
  if (ops.length) all[chat.id] = { tip: chat.path.at(-1)?.id, ops: rules.play ? rules.play.foldOps(ops) : ops }
  else delete all[chat.id]
  keepQueues(all)
  renderQueue()
  refreshSimBoard()
  vnUi.refreshEnd()
}

/** Operations made on a reply the story has left: gone, and said so. The ones just sent go quietly. */
function dropStaleQueue(chat) {
  const all = queues()
  const entry = all[chat.id]
  if (!entry || entry.tip === chat.path.at(-1)?.id) return
  delete all[chat.id]
  keepQueues(all)
  if (!entry.sent) toast(t`待生效的操作已取消：这条回复换了`)
}

/** The operations to send with a turn from this reply; what can no longer be done is left out, and said so. */
function queueToSend(chat, parentId) {
  if (parentId !== chat.path.at(-1)?.id) return []
  const ops = queueOf(chat)
  if (!ops.length) return []
  const { ops: done, dropped } = rules.play.applyOps(rules.play.sheetFor(chat, rules.book), rules.book, ops, { bar: partyBarFor(chat) })
  if (dropped.length) toast(t`有 ${dropped.length} 个操作做不了，没有发出`)
  return done
}

function markQueueSent(chat) {
  const all = queues()
  if (!all[chat.id]) return
  all[chat.id].sent = true
  keepQueues(all)
}

function queueChips(chat = ui.chat) {
  if (!rulesRunning() || !chat) return []
  const ops = queueOf(chat)
  const tags = rules.play.opTags(ops, rules.play.sheetFor(chat, rules.book), rules.book)
  const chips = tags.map(tag => el('button', { type: 'button', class: 'game-chip queued', hidden: ui.queueFolded && tags.length > 1, title: t`取消这个操作`, text: `${tag.label} ×`, onclick: event => { event.stopPropagation(); setQueue(chat, ops.filter((_, i) => !tag.at.includes(i))) } }))
  if (tags.length < 2) return chips
  // Two or more: one button folds them away (open to start with); the folding lasts while the page does.
  const fold = el('button', { type: 'button', class: 'game-chip game-fold' })
  const show = () => {
    fold.setAttribute('aria-expanded', String(!ui.queueFolded))
    fold.title = ui.queueFolded ? t`展开` : t`收起`
    fold.replaceChildren(el('span', { text: t`待生效 ${tags.length} 项` }), el('span', { class: 'game-fold-mark', text: ui.queueFolded ? '▸' : '▾' }))
  }
  fold.onclick = event => {
    event.stopPropagation()
    ui.queueFolded = !ui.queueFolded
    show()
    for (const chip of chips) chip.hidden = ui.queueFolded
  }
  show()
  return [fold, ...chips]
}

/** By the input box: the turn's operations, and the way to the 游戏菜单. */
function renderQueue() {
  const box = document.querySelector('.composer-box')
  if (!box) return
  let row = $('game-queue')
  if (!row) {
    row = el('div', { id: 'game-queue', class: 'game-queue' })
    box.before(row)
    document.querySelector('.composer-row')?.append(el('button', { type: 'button', id: 'open-bag', class: 'btn small', text: t`游戏菜单`, onclick: () => openBag() }))
  }
  row.replaceChildren(...queueChips())
  row.hidden = !row.childNodes.length
  refreshSlab()
  refreshSimBoard()
  readStart(ui.chat)
  $('open-bag').hidden = !rulesRunning()
  // Points to spend or a 天赋 to choose: the button says there is something waiting.
  const waiting = rulesRunning() && ui.chat ? rules.play.pendingOf(rules.play.sheetFor(ui.chat, rules.book, queueOf(ui.chat)), rules.book) : 0
  for (const button of [$('open-bag'), document.querySelector('.vn-bag')]) button?.classList.toggle('waiting', waiting > 0)
  $('open-bag').title = waiting > 0 ? t`有属性点或天赋可以选` : ''
  pushSheet()
}

/**
 * The chat's variables changed outside a turn (a card's own page bought a sword: 银两 down, the sword in the 行囊; one of
 * its scripts on the server): what the rules read from them shows it now, not at the next turn. The 游戏菜单 if it is
 * open, the button's mark, the 随身册, the visual novel's HUD, and the frames' CicaTavern.sheet().
 */
let bagView = null
function gameStateChanged() {
  if (!ui.chat || !rulesRunning()) return
  renderQueue()
  refreshSimBoard()
  vnUi.refreshEnd()
  bagView?.refresh(ui.chat)
}

// 按角色定开局: a new story with a card that has the player read for its opening asks the helper once, on its own.
const startAsked = new Set()
function readStart(chat) {
  if (!chat || !rulesRunning() || rules.cardId !== chat.cardId || rules.book?.startBy !== 'persona') return
  if (chat.path.length !== 1 || chat.path[0].game || chat.startBy === 'card' || startAsked.has(chat.id)) return
  startAsked.add(chat.id)
  toast(t`正在按你的角色定开局…`)
  api(`/api/chats/${chat.id}/game/start`, { method: 'POST', body: { action: 'read', auto: true } })
    .then(view => {
      if (stillOpen(view.id)) setChat(view)
      const held = view.path[0]?.game?.startPick
      if (held) toast(t`开局：${rules.play.START_TIERS()[held.tier]}${held.reason ? t`，${held.reason}` : ''}。在游戏菜单「角色」里能再掷一次`, 6000)
    })
    .catch(error => toast(t`没能按你的角色定开局（${error.message}），先用卡上的。游戏菜单「角色」里可以再试`, 6000))
}

// 随身册 (养成): loaded with the first chat whose card raises its creatures.
let slab = null
let slabAsked = false
function slabContext() {
  const chat = ui.chat
  if (!rulesRunning() || !chat || rules.cardId !== chat.cardId || rules.book?.growth?.raise !== true || rules.book.level !== 'full') return null
  const ops = queueOf(chat)
  const sheet = rules.play.sheetFor(chat, rules.book, ops)
  if (!sheet.party?.length && !sheet.box?.length && !rules.play.resonanceAlbum(sheet, rules.book).length) return null
  return { chat, book: rules.book, play: rules.play, sheet, ops, skillPicture: skillShown(chat), face: name => cardArt.faces(ui.cardDetails.get(chat.cardId), chat, rules.book)?.(name, [name])?.src ?? '' }
}
function refreshSlab() {
  if (slab) return slab.refresh()
  if (slabAsked || !slabContext()) return
  slabAsked = true
  return import('/game-slab.js').then(({ createSlab }) => {
    if (!slab) slab = createSlab({
      el, toast, sound: () => rules.sound, context: slabContext, hidden: () => Boolean(fightOn),
      addOp: op => setQueue(ui.chat, [...queueOf(ui.chat), op]),
      undo: () => setQueue(ui.chat, queueOf(ui.chat).slice(0, -1)),
      openBag,
    })
    slab.refresh()
  }).catch(() => { slabAsked = false })
}

const openBag = guard(async tab => {
  const chat = ui.chat
  if (!rulesRunning() || !chat) return
  const { openBag: show } = await import('/game-bag.js')
  bagView = show({
    el, api, toast, chat, tab, book: rules.book, play: rules.play, sound: rules.sound,
    // 形态: the picture of a stage, where 角色名册 has someone of its name.
    faceFor: name => smallFace(chat, name),
    itemPicture: itemShown(chat),
    // 入队: on a card with a venue, only its staff (shared/sim/house.js partyBar).
    partyBar: () => partyBarFor(chat),
    venue: simRunning() && sim.cardId === chat.cardId ? sim.book.words?.venue ?? '' : '',
    onMusic: () => loadMusic(chat.cardId),
    queue: () => queueOf(chat),
    addOp: op => setQueue(chat, [...queueOf(chat), op]),
    fill: text => { fillInput(text); vnUi.compose() },
    onBook: book => { rules.book = book },
    onClose: () => {
      bagView = null
      renderChat()
    },
    // 按角色定开局: the chat as the server keeps it now.
    onChat: view => { if (stillOpen(view.id)) setChat(view); return view },
    slab: () => slab,
  })
})

/** The 游戏规则 window for a card, from its menu or from the visual novel's top row. */
const openCardRules = guard(async card => {
  const open = ui.chat?.cardId === card.id ? ui.chat : null
  const { openGameRules } = await import('/game-rules.js')
  await openGameRules(card, {
    el, api, toast,
    chatId: open?.id ?? '',
    state: open?.path.findLast(node => node.role === 'assistant')?.state ?? null,
    drawFoe: (name, done) => vnUi.drawFoe(card.id, name, done, true),
    drawSkill: (name, note, done) => vnUi.drawSkill(card.id, name, note, done),
    viewPicture: (src, caption, meta, options) => mediaUi.viewPicture(src, caption, meta, options),
    onChange: () => ui.chat?.cardId === card.id && loadRules(ui.chat, true),
    // 模拟经营…: the card's other game, its own window (web/sim-board.js).
    openSim: () => openCardSim(card),
  })
})

// The marks of the rules, in a story that has them with the rules off (a card written for them).
const hasGameMarks = chat => chat.path.some(node => node.game || /【(检定|战斗)[|｜]/.test(node.text ?? '')) // i18n-ignore: the marks' own words

// Navigation prepares the rules without replacing the game on screen.
const readRuleBook = id => api(`/api/cards/${id}/game`).catch(() => null)
async function readRules(chat, force = false, bookRead = null) {
  if (!force && rules.cardId === chat.cardId && (rules.play || !hasGameMarks(chat))) return { book: rules.book, play: rules.play }
  const book = await (bookRead ?? readRuleBook(chat.cardId))
  const wanted = (book && book.level !== 'off') || hasGameMarks(chat)
  const play = wanted ? await import('/game-play.js').catch(() => null) : null
  return { book, play }
}

let rulesRequest = 0
async function loadRules(chat, force = false) {
  if (!chat || (!force && rules.cardId === chat.cardId && (rules.play || !hasGameMarks(chat)))) return
  const request = ++rulesRequest
  const game = await readRules(chat, force)
  if (request !== rulesRequest || ui.cardId !== chat.cardId) return
  const drawn = Boolean(rules.play)
  installRules(chat.cardId, game)
  if ((game.play || drawn) && ui.chat?.cardId === chat.cardId) renderChat()
  if (ui.chat?.cardId === chat.cardId) renderQueue()
}

function installRules(cardId, { book = null, play = null } = {}) {
  rulesRequest++
  Object.assign(rules, { cardId, book, play })
  if (play && !rules.sound) rules.sound = play.createSound()
  if (rulesRunning()) loadMusic(cardId, rulesRequest)
  else rules.sound?.quiet()
  useGameMarks(play ? { strip: play.withoutGameMarks, cut: text => (book && book.level !== 'off' ? play.cutAtGate(text, play.gateKinds(book)).text : text) } : null)
}

// ─── 2D 模拟经营 (plans/40) ─────────────────────────────────────────────
const sim = { cardId: null, book: null, mod: null, board: null, preview: null }
const SIM_QUEUE_KEY = 'cicatavern.simQueue'
const simRunning = () => Boolean(sim.mod && sim.book && sim.book.level === 'on')
const hasSimHistory = chat => Boolean(chat?.path?.some(node => node.sim))

function simQueues() {
  try {
    return JSON.parse(localStorage.getItem(SIM_QUEUE_KEY)) ?? {}
  } catch {
    return {}
  }
}

function keepSimQueues(all) {
  try {
    localStorage.setItem(SIM_QUEUE_KEY, JSON.stringify(all))
  } catch {}
}

const simQueueOf = chat => {
  const entry = chat ? simQueues()[chat.id] : null
  return entry && entry.tip === chat.path.at(-1)?.id ? entry.ops : []
}

function setSimQueue(chat, ops) {
  if (!chat) return
  const all = simQueues()
  if (ops.length) all[chat.id] = { tip: chat.path.at(-1)?.id, ops }
  else delete all[chat.id]
  keepSimQueues(all)
  refreshSimBoard()
}

function dropStaleSimQueue(chat) {
  const all = simQueues()
  const entry = all[chat.id]
  if (!entry || entry.tip === chat.path.at(-1)?.id) return
  delete all[chat.id]
  keepSimQueues(all)
}

function markSimQueueSent(chatId) {
  const all = simQueues()
  if (!all[chatId]) return
  delete all[chatId]
  keepSimQueues(all)
}

/**
 * What the stored book is read with, the same as the server reads it for a turn (shared/sim/engine.js resolveSimBook):
 * the card (its 角色名册) and its 游戏规则, for the money the two share.
 */
function simCardFor(chat) {
  const detail = chat ? ui.cardDetails.get(chat.cardId) : null
  return detail?.name ? detail : chat ? ui.cards.find(c => c.id === chat.cardId) ?? null : null
}

function simSourcesFor(chat, gameOps = null, card = simCardFor(chat)) {
  const ruled = Boolean(chat && rules.cardId === chat.cardId)
  return { card, gameBook: ruled ? rules.book : null, ...(ruled && rules.book && (rules.play || rules.book.level === 'off') ? { game: simGameFor(chat, gameOps) } : {}) }
}

/**
 * 收服进店、背包互通 (shared/sim/house.js): the sheet the venue goes by, with the turn's queued operations done, as the
 * server will have it; null with the rules off. `ops`: those of a fight already under way.
 */
function simGameFor(chat, ops = null) {
  if (!rulesRunning()) return null
  const sheet = rules.play.sheetFor(chat, rules.book, ops ?? queueOf(chat))
  return { sheet, fielded: rules.play.fieldedOf(sheet).map(member => member.name) }
}

/** 入队: whom the venue lets into the party and the fight (shared/sim/house.js partyBar), or null on a card without one. */
function partyBarFor(chat) {
  if (!simRunning() || sim.cardId !== chat.cardId) return null
  try {
    return sim.mod.partyBarFor(chat, sim.book, simSourcesFor(chat))
  } catch (error) {
    console.error(error)
    return null
  }
}

/** What a fight needs to know of the venue: whom it has a place for (engine.mjs simInn works it out the same). */
function simInnFor(chat, ops) {
  if (!simRunning() || sim.cardId !== chat.cardId) return null
  try {
    return sim.mod.innFor(chat, sim.book, { ...simSourcesFor(chat), game: simGameFor(chat, ops) })
  } catch (error) {
    console.error(error)
    return null
  }
}

const openCardSim = guard(async card => {
  const mod = sim.mod ?? (await import('/sim-board.js'))
  sim.mod = mod
  await mod.openSimSettings(card, {
    el, api, toast,
    chatId: ui.chat?.cardId === card.id ? ui.chat.id : '',
    castCard: ui.cardDetails.get(card.id)?.name ? ui.cardDetails.get(card.id) : card,
    state: ui.chat?.cardId === card.id ? ui.chat.path.findLast(node => node.role === 'assistant')?.state ?? null : null,
    onChange: async () => {
      if (ui.chat?.cardId === card.id) await loadSim(ui.chat, true)
    },
  })
})

async function loadSim(chat, force = false) {
  if (!chat || (!force && sim.cardId === chat.cardId && (sim.mod || !hasSimHistory(chat)))) return
  const request = {}
  sim.request = request
  if (sim.cardId !== chat.cardId) {
    sim.cardId = sim.book = sim.cgs = null
    sim.board?.reset()
    refreshSimBoard()
  }
  if (chat.cardId === DIRECT_CARD) return
  const book = await api(`/api/cards/${chat.cardId}/sim`).catch(() => null)
  if (sim.request !== request || !book) return
  const wanted = book.level === 'on' || hasSimHistory(chat)
  const mod = wanted ? (sim.mod ?? await import('/sim-board.js').catch(() => null)) : sim.mod
  if (sim.request !== request || (wanted && !mod) || ui.chat?.cardId !== chat.cardId) return
  Object.assign(sim, { cardId: chat.cardId, book, mod })
  if (wanted && !rules.sound) {
    import('/game-play.js').then(gp => { if (!rules.sound) rules.sound = gp.createSound() }).catch(() => {})
  }
  // The initial drawing already has an inactive board. A card with no
  // venue and no sim history needn't redraw every floor a second time.
  if (force || wanted) {
    refreshSimBoard()
    renderChat()
  }
}

/** What the chat's variables say someone is (性别: 男 或 女), for a person a card draws both ways; '' when they do not. */
function sexIn(chat, name) {
  return saidSex(ui.cardDetails.get(chat?.cardId)?.cover?.choices, chat?.state, name)
}

/** The card's CG for the board, asked for once for each chat opened. */
function loadSimCgs(chat) {
  if (sim.cgs?.chatId === chat.id) return
  sim.cgs = { chatId: chat.id, cardId: sim.cardId, groups: sim.cgs?.cardId === sim.cardId ? sim.cgs.groups : [] }
  const asked = sim.cgs
  vnUi.cgsShown(sim.cardId).then(groups => {
    if (sim.cgs !== asked) return
    asked.groups = groups ?? []
    if (groups?.some(group => MOMENT_GROUP.test(group.name))) refreshSimBoard()
  }, () => {})
}

/**
 * By day or by night on the board: the house's own day, not where the story is. Each day opens in the morning, and it
 * is night once the day's 时辰 are spent, time to 打烊; a fight or a scene the story set at night does not turn the
 * board, nor does the night the story ends a day on carry into the next (user 2026-12-17: 昼夜流逝有点混乱).
 */
function simTimeOf(preview) {
  return preview && preview.maxAp > 0 && preview.ap <= 0 ? 'night' : 'day'
}

/** A board that cannot be drawn (a damaged snapshot) is hidden: it never keeps the chat from opening. */
function refreshSimBoard() {
  sim.preview?.clear()
  try {
    drawSimBoard()
  } catch (error) {
    console.error(error)
    sim.board?.hide()
  }
}

// A page of a card's rules by a number, new when the rules are read again: its text may be long.
const pageStamps = new WeakMap()
let pagesStamped = 0
function pageStamp(page) {
  if (!pageStamps.has(page)) pageStamps.set(page, ++pagesStamped)
  return pageStamps.get(page)
}

/** The boards offered in the place of the app's for this chat (web/sim-swap.js): the card's own, then those of the plugins that are on. */
function simBoardsFor(chat) {
  const card = ui.cards.find(one => one.id === chat?.cardId)
  const page = sim.book?.board?.replace
  const own = page && !card?.scriptsOff && !card?.workshopHeld ? [{
    id: 'card', name: page.title || t`这张卡的盘面`, by: card?.name ?? '', sign: pageStamp(page),
    // The card's own page and no message's: no floor of its own, and nothing that regex could have put together.
    make: () => htmlFrame(page.html, { ...frameContextNow(chat, chat.path.at(-1)), nodeId: undefined, trustedFrames: undefined, fullPage: true }),
  }] : []
  // One that may not act here would be a board nothing can be done on.
  const plugins = sim.book?.plugins === false ? [] : pluginsList().filter(plugin => plugin.pages?.simBoard && pluginRunnable(plugin))
  return [...own, ...plugins.map(plugin => ({
    id: `plugin:${plugin.id}`, name: plugin.pages.simBoard.title || plugin.name, by: t`插件「${plugin.name}」`,
    sign: [plugin.updatedAt ?? plugin.installedAt, plugin.uses, plugin.hosts],
    make: async () => (await loadPlugins()).boardFrame(plugin.id),
  }))]
}

function drawSimBoard() {
  pushSim()
  const box = document.querySelector('.composer-box')
  if (!box) return
  if (!simRunning() || !ui.chat || ui.chat.cardId !== sim.cardId) {
    sim.board?.hide()
    vnUi.showSim(null)
    return
  }
  if (!sim.board) {
    sim.preview = sim.mod.createBoardPreview()
    sim.board = sim.mod.createSimBoard({
      el, toast,
      page: document.querySelector('.stage'),
      home: () => document.querySelector('.composer-box'),
      boards: () => simBoardsFor(ui.chat),
      boutFor,
      fighterOf: name => (rulesRunning() && rules.book.level === 'full' ? rules.play.fighterShown(rules.book, name) : null),
      sound: () => rules.sound,
      getContext: () => {
        const chat = ui.chat
        if (!chat || !simRunning() || chat.cardId !== sim.cardId) return null
        // The day is closed and sent at once: a closing still in the queue is one being written, or one that did not get through.
        const ops = simQueueOf(chat).filter(op => op.op !== 'open_day')
        const card = simCardFor(chat)
        const gameBook = rules.cardId === chat.cardId ? rules.book : null
        const gameOps = gameBook && rulesRunning() ? queueOf(chat) : null
        const result = sim.preview.read(
          { chat, rawBook: sim.book, card, gameBook, play: rules.play, ops, gameOps },
          () => simSourcesFor(chat, gameOps, card),
        )
        return { chat, ...result, ops, generating: ui.generating, time: simTimeOf(result.preview) }
      },
      setOps: ops => setSimQueue(ui.chat, ops),
      onOpenDay: closing => {
        if (!ui.chat || ui.generating) return
        setSimQueue(ui.chat, [...simQueueOf(ui.chat).filter(op => op.op !== 'open_day'), closing])
        send()
      },
      job: () => (ui.chat && ui.generating ? ui.busy.get(ui.chat.id) ?? null : null),
      onStop: () => stop(),
      rollScene: async (result, options) => (rules.play ?? await import('/game-play.js')).showRoll(el, result, rules.sound, null, options),
      endingsSeen: () => api(`/api/cards/${ui.chat.cardId}/sim/endings`),
      // 经营's moments: the card's 「经营结局·…」 and 「经营满好感·…」 CG, as the chat shows them now.
      momentCg: (kind, name) => {
        // An ending with someone goes by them.
        const sex = sexIn(ui.chat, kind === 'bond' ? name : sim.book?.endings?.find(ending => ending.name === name)?.who ?? '')
        const group = momentGroup(sim.cgs?.cardId === sim.cardId ? sim.cgs.groups : [], kind, [sex ? `${name}·${sex}` : '', name])
        if (!group) return null
        // One video, with a still of the group for where it cannot play; else the pictures.
        const urls = group.pictures.map(picture => vnUi.cgSrc(sim.cardId, picture))
        const video = urls.find(isVideoCg) ?? ''
        return { name: group.name.replace(MOMENT_GROUP, ''), note: group.note ?? '', motion: group.motion || 'calm', video, still: urls.find(url => !isVideoCg(url)) ?? null, urls: video ? [video] : urls }
      },
      playCg,
      onOpenSettings: () => {
        const card = ui.cards.find(c => c.id === ui.chat?.cardId)
        if (card) openCardSim(card)
      },
      faceFor: name => (ui.chat ? smallFace(ui.chat, name, false) : ''),
      // Someone's whole picture (立绘), for the page about them.
      portraitFor: name => (ui.chat ? vnUi.castFigure(ui.chat, name).catch(() => null) : Promise.resolve(null)),
      livesOn: () => vnUi.livesOn(),
      // The card's 界面图 by name: its 店景, people's faces for the board, its goods (shared/sim/look.js).
      pictureFor: name => (ui.chat ? itemShown(ui.chat)(name) : ''),
    })
    box.before(sim.board.root)
  } else if (!sim.board.root.isConnected) {
    sim.board.moved()
    box.before(sim.board.root)
  }
  loadSimCgs(ui.chat)
  sim.board.refresh()
  vnUi.showSim(sim.board.notice())
  // 怎么玩: before a venue's story has begun, once for each card. A moment later: the page is still being drawn, or a window is open.
  if (ui.chat.path.length === 1 && !ui.generating && sim.welcomed !== ui.chat.id) {
    const id = sim.welcomed = ui.chat.id
    const welcome = () => {
      if (ui.chat?.id !== id || ui.chat.path.length !== 1) return
      if (document.querySelector('dialog[open]')) setTimeout(welcome, 900)
      else sim.board?.welcome({ shows: () => vnUi.closeCompose() })
    }
    setTimeout(welcome, 900)
  }
}

function simFloorChanges(chat, node) {
  if (!sim.mod || !node?.sim?.lastReport) return null
  try {
    return sim.mod.renderSimFloorBadge(el, node, sim.book, (report, book) => {
      sim.mod.openSimReportModal({
        el, sound: rules.sound, report, book,
        onPrepareNext: () => {
          vnUi.compose?.()
          sim.board?.open()
        },
      })
    })
  } catch (error) {
    console.error(error)
    return null
  }
}

const { frameSheetFor, frameSimFor, pushSheet, pushSim } = gameplayViews({
  current: () => ui.chat, rules, rulesRunning, queueOf, sim, simRunning, simQueueOf, simSourcesFor, broadcastSheet, broadcastSim,
})

/** Under the latest reply: what it changed on the sheet. */
function sheetChanges(chat, node) {
  if (!rules.play || !node.game) return null
  // 按角色定开局: the opening changed nothing, it is where the story starts; it says how strong that is.
  if (node.id === 'root') {
    const held = node.game.startPick
    return held ? rules.play.noteChips(el, [{ kind: 'level', icon: '⭐', text: t`开局：${[rules.play.START_TIERS()[held.tier], held.rank].filter(Boolean).join(' · ')}` }]) : null
  }
  const before = replyBefore(chat, node)?.game
  const notes = [...rules.play.sheetNotes(before, node.game, rules.book, node.raw ?? node.text), ...rules.play.achievementNotes(chat.path, node.id)]
  // The reply that brought a level says what it came to, and where to go for what is left to choose.
  const levelUp = node.id === chat.path.at(-1)?.id ? rules.play.levelUpCard(el, before ?? sheetAt({}), node.game, rules.book, () => openBag('self')) : null
  if (!notes.length && !levelUp) return null
  return levelUp ? el('div', {}, [notes.length ? rules.play.noteChips(el, notes) : null, levelUp]) : rules.play.noteChips(el, notes)
}

// A reply's sheet; one from before the rules kept any has the story's opening sheet.
const sheetAt = reply => reply.game ?? rules.play.sheetFor({ path: [] }, rules.book)

const replyBefore = (chat, node) => chat.path.slice(0, Math.max(0, chat.path.findIndex(item => item.id === node.id))).findLast(item => item.role === 'assistant') ?? null

/**
 * The sheet the HUD shows at a reply. `next`, the reply after it, not read as far as its changes yet: what its turn
 * settled (a fight, a thing used) counts already. At the end of the story: what the turn being written settled, or what
 * is queued for the next one, as it is queued.
 */
function sheetShown(reply, next) {
  const chat = ui.chat
  if (next) return rules.play.turnSheet(rules.book, chat.path.slice(0, chat.path.findIndex(node => node.id === next.id)))
  if (reply.id !== chat.path.at(-1)?.id) return sheetAt(reply)
  return ui.busy.get(chat.id)?.sheet ?? rules.play.sheetFor(chat, rules.book, queueOf(chat))
}

/** The player's tracks for this card, for the sound to pick from. */
async function loadMusic(cardId, request = rulesRequest) {
  const view = await api(`/api/cards/${cardId}/music`).catch(() => null)
  if (request !== rulesRequest || rules.cardId !== cardId || !rules.sound) return
  const same = (a, b) => rules.play.normalizePlace(a) === rules.play.normalizePlace(b)
  rules.sound.setTracks((view?.tracks ?? []).map(track => ({ ...track, url: `/api/music/${cardId}/${track.file}` })), same)
}

// Fights among the choices have their chance worked out once: { key: chance }, for the reply at the tip.
let choiceChances = { tip: '', known: {} }

/** A fight among the choices as it would start. `text` is the choice: two of them are two fights. */
function choiceSetup(chat, gate, text, ops) {
  return rules.play.encounterSetup(rules.play.sheetFor(chat, rules.book, ops), rules.book, gate, chat.id, `${chat.path.at(-1).id}:${text}`)
}

/** What a choice shows beside it: its roll's chance, its fight's foes; with those about, the rest are the safe way. */
function choiceNoteOf(chat, { checks, fights }) {
  const fighting = rulesRunning() && rules.play.gateKinds(rules.book).includes('battle') && fights?.size
  if (!rulesRunning() || !(checks?.size || fighting)) return () => null
  const ops = queueOf(chat)
  const sheet = rules.play.sheetFor(chat, rules.book, ops)
  const tip = chat.path.at(-1).id
  if (choiceChances.tip !== tip) choiceChances = { tip, known: {} }
  // Who the choices offer to fight is drawn from now on: the picture may be there by the time they are picked.
  if (fighting) prepareFoes(chat, [...fights.values()])
  return text => {
    if (checks?.has(text)) return rules.play.checkNote(sheet, rules.book, checks.get(text))
    if (!fighting || !fights.has(text)) return rules.play.safeNote()
    const setup = choiceSetup(chat, fights.get(text), text, ops)
    const key = `${text}:${JSON.stringify(ops)}`
    choiceChances.known[key] = choiceChances.known[key] ?? (rules.play.chanceToWin(setup))
    return rules.play.fightNote(setup, choiceChances.known[key])
  }
}

/** A reply's own 1️⃣ choices, drawn in its text, with the chance of those that roll. */
function withChoiceNotes(body, noteOf) {
  for (const button of body.querySelectorAll('button.choice')) {
    const note = noteOf(button.dataset.choice)
    if (note) button.append(el('span', { class: `choice-risk ${note.risk}`, text: note.text }))
  }
  return body
}

/**
 * What the input box holds, as choices: the whole of it, else each line (点选项 puts each picked one on a line of its
 * own, so two or three go together).
 */
const picksOf = text => [text, ...String(text).split('\n').map(line => line.trim()).filter(Boolean)]

/**
 * The roll this text asks for, when it is a choice of the reply it follows, or holds one among the others picked with
 * it (the first that rolls). Changed by a word, it is the player's own action.
 */
function choiceCheck(text, parentId) {
  const chat = ui.chat
  const tip = chat.path.at(-1)
  if (!rulesRunning() || parentId !== tip?.id) return null
  const checks = replyDisplay(chat, tip, true).checks
  return picksOf(text).map(pick => checks?.get(pick)).find(Boolean) ?? null
}

/** The fight this text asks for, when it is a choice of the reply it follows, or holds one among the others picked. */
function fightOfChoice(text, parentId) {
  const chat = ui.chat
  const tip = chat.path.at(-1)
  if (!rulesRunning() || parentId !== tip?.id || !rules.play.gateKinds(rules.book).includes('battle')) return null
  const fights = replyDisplay(chat, tip, true).fights
  return picksOf(text).map(pick => fights?.get(pick)).find(Boolean) ?? null
}

/**
 * A choice as it is sent: its words, without the roll or the fight it asks for, as the built-in preset's buttons
 * send it. A preset's own page (狐策) sends the line with its 【检定|…】; what it asks for is rolled here and told
 * apart. Any other text goes as it was typed.
 */
function choiceWords(text, parentId) {
  if (!rulesRunning() || parentId !== tipId() || !/[【<[［〖〔]/.test(text)) return text
  const listed = replyDisplay(ui.chat, ui.chat.path.at(-1), true)
  const chosen = onlyChoices(text, listed.picks) || picksOf(text).some(pick => listed.checks?.has(pick) || listed.fights?.has(pick))
  return chosen ? rules.play.withoutGameMarks(text).trim() || text : text
}

/** Whether this text is only the reply's choices: the whole of it, or every line of it. */
const onlyChoices = (text, choices) => {
  if (!choices?.length) return false
  // A preset's own page sends a choice in its own way (the words in its <font>): it is the same choice by its words.
  const keyOf = rules.play?.choiceKey ?? (choice => choice)
  const keys = new Set(choices.map(keyOf))
  const isChoice = line => choices.includes(line) || keys.has(keyOf(line))
  return isChoice(text) || String(text).split('\n').map(line => line.trim()).filter(Boolean).every(isChoice)
}

// A fight picked from the choices, waiting for the player's word in front of its panel: { chatId, tip, gate }.
let fightPicked = null

/** The panel of a fight among the choices: nothing is sent until the player says so. */
function pickFight(chat, text, fight, by = []) {
  // Who wrote the choice goes with the turn the fight ends in (第十三次复核 R4).
  fightPicked = { chatId: chat.id, tip: chat.path.at(-1).id, gate: { ...fight, choice: text, ...(by.length ? { by } : {}) } }
  renderChat()
}

function dropPickedFight() {
  fightPicked = null
  renderChat()
}

/** The stop the story is waiting at, if any: where the reply stopped, or the fight the player picked from its choices. */
function pendingGate(chat = ui.chat) {
  const tip = chat?.path.at(-1)
  if (!rulesRunning() || tip?.role !== 'assistant') return null
  if (tip.gate) return tip.gate
  return fightPicked?.chatId === chat.id && fightPicked.tip === tip.id ? fightPicked.gate : null
}

// What a fight is kept and seeded by: the reply it stopped on, or that reply's choice.
const fightSpot = (gate, tip) => (gate.choice ? `${tip.id}:${gate.choice}` : tip.id)

/** The fight the story is waiting at, for the sheet with these operations done. */
const encounterOf = (chat, ops) => {
  const tip = chat.path.at(-1)
  const gate = pendingGate(chat)
  // 切磋: its experience goes by the story's day, as the server counts it.
  return rules.play.encounterSetup(rules.play.sheetFor(chat, rules.book, ops), rules.book, gate, chat.id, fightSpot(gate, tip), { day: gate?.spar ? rules.play.sparDayOf(chat.path) : null, inn: simInnFor(chat, ops) })
}

// The last chance worked out: 200 fights is quick, but not for every redraw.
let chance = { key: '', value: 0 }

function gateLineOf(chat) {
  const gate = pendingGate(chat)
  const ops = queueOf(chat)
  if (gate.kind === 'check') return rules.play.gateLine(rules.play.sheetFor(chat, rules.book, ops), rules.book, gate)
  const setup = encounterOf(chat, ops)
  const key = `${fightSpot(gate, chat.path.at(-1))}:${JSON.stringify(ops)}`
  if (chance.key !== key) chance = { key, value: rules.play.chanceToWin(setup) }
  return rules.play.encounterLine(setup, chance.value)
}

// A fight under way, on this device: nothing of it is settled yet, so all there is to keep is what was done. { replyId: { attempt, actions } }
const FIGHTS_KEY = 'cicatavern.fights'

function fightsKept() {
  try {
    return JSON.parse(localStorage.getItem(FIGHTS_KEY)) ?? {}
  } catch {
    return {}
  }
}

function keepFight(replyId, fight) {
  try {
    // Only the one under way: the fights before it are settled or gone.
    localStorage.setItem(FIGHTS_KEY, JSON.stringify(fight ? { [replyId]: fight } : {}))
  } catch {
    // Private mode: this fight is lost with the page, and starts again.
  }
}

// Foes asked about or drawn on this page: once each.
const foesSeen = new Set()
// Foes who are of the card's cast (楚子苓 met in a fight): card:name → a promise of their picture, '' for none.
const foesCast = new Map()
const castFoe = (chat, name) => {
  const key = `${chat.cardId}:${name}`
  if (!foesCast.has(key)) foesCast.set(key, (vnUi.castPicture?.(chat, name) ?? Promise.resolve('')).catch(() => ''))
  return foesCast.get(key)
}
// The pictures found so far, for what is drawn at once.
const castFoesShown = new Map()
// The fight on screen, for a picture finished while it goes on.
let fightOn = null

/** What the bestiary learned: the panel and a fight under way show it at once. */
function foesLearned(book) {
  rules.book = book
  fightOn?.showPictures()
  if (pendingGate() && !ui.generating) renderChat()
}

/**
 * The foes of these stops: what is not known yet is asked while the player reads the panel, and a picture drawn, which a
 * fight takes up when it comes. → a promise of when the cast's own pictures are found (a panel open drawn again then).
 */
function prepareFoes(chat, gates = [pendingGate(chat)]) {
  const names = [...new Set(gates.filter(gate => gate?.kind === 'battle').flatMap(gate => gate.foes.map(foe => foe.name)))]
  if (!names.length) return
  // One of the card's cast fights in their own picture (the visual novel's): none is drawn for them.
  // Drawn again only when a picture is new: a drawing calls this again, and a known picture comes back at once, so
  // redrawing for it every time would never let the page breathe (a fight against one of the cast froze the chat).
  return Promise.all(names.map(name => castFoe(chat, name).then(src => {
    const key = `${chat.cardId}:${name}`
    if (!src || castFoesShown.get(key) === src) return false
    castFoesShown.set(key, src)
    return true
  }))).then(found => {
    if (found.some(Boolean)) foesLearned(rules.book)
    learnFoes(chat, names)
  })
}

function learnFoes(chat, names) {
  // 异化流浪犬A is the bestiary's 异化流浪犬: no new entry for it, and no picture of its own.
  const kindOf = name => rules.play.bestiaryName(rules.book.foes, name)
  const unknown = names.filter(name => !kindOf(name) && !foesSeen.has(`${chat.cardId}:${name}`))
  const draw = () => {
    for (const name of [...new Set(names.map(name => kindOf(name) ?? name))]) {
      const seen = `draw:${chat.cardId}:${name}`
      const foe = rules.book.foes[name]
      if (!foe?.looks || foe.file || foesSeen.has(seen) || castFoesShown.has(`${chat.cardId}:${name}`)) continue
      foesSeen.add(seen)
      vnUi.drawFoe(chat.cardId, name, foesLearned)
    }
  }
  if (!unknown.length) return draw()
  unknown.forEach(name => foesSeen.add(`${chat.cardId}:${name}`))
  api(`/api/chats/${chat.id}/game/foes`, { method: 'POST', body: { names: unknown, auto: true } }).then(book => {
    rules.book = book
    draw()
  }).catch(error => {
    // Kept from the ChatGPT plan by its switch: asked again once it may be.
    if (error.code === 'chatgpt_not_allowed') unknown.forEach(name => foesSeen.delete(`${chat.cardId}:${name}`))
  })
}

/** What a fight shows of a foe: its moves and picture, as the bestiary has them now. */
const foeShown = cardId => name => {
  const foe = rules.book ? rules.book.foes[rules.play?.bestiaryName(rules.book.foes, name) ?? name] : null
  // The bestiary's picture first (drawn or uploaded for the fight), else the cast's own, else (that one still being
  // looked for) their face, so 切磋 with someone of the house never shows just a letter (user 2026-12-17: 切磋这里没头像).
  return { moves: foe?.moves ?? [], picture: foe?.file ? `/api/foes/${cardId}/${foe.file}` : castFoesShown.get(`${cardId}:${name}`) || companionFace(cardId, name) }
}

/**
 * Someone's small face, the same one wherever the page shows it small (the 游戏菜单's 队伍, the venue's board and its
 * pages): the card's own 头像·名字 as the board has it (shared/sim/look.js faceNames), else 角色名册's, else the
 * visual novel's picture of them (by their name, or one the card's rules say they go by). '' for nobody known.
 * @param own - whether to look for the card's 头像 here (the board looks for it itself, with its own sizes).
 */
function smallFace(chat, name, own = true) {
  if (!chat || !name) return ''
  const keys = rules.book?.companions?.[name]?.keys ?? []
  return (own && faceNames(name).map(itemShown(chat)).find(Boolean))
    || cardArt.faces(ui.cardDetails.get(chat.cardId), chat, rules.book)?.(name, [name])?.src
    || [name, ...keys].map(one => vnUi.pictureFor(one)).find(Boolean)
    || ''
}

/** One of the card's companions' face as the board shows it: the visual novel's, else the card's 界面图; '' for anyone else. */
function companionFace(cardId, name) {
  const mate = rules.book?.companions?.[name]
  if (!mate) return ''
  return [name, ...(mate.keys ?? [])].map(one => vnUi.pictureFor(one)).find(Boolean) ?? cardArt.faces(ui.cardDetails.get(cardId), ui.chat, rules.book)?.(name, [name])?.src ?? ''
}

/** 技能特写: a skill's own picture, as the rule book has it now; '' for one without. */
const skillShown = chat => name => {
  const { cardId } = chat
  const pictures = rules.book?.skillPictures ?? {}
  // One of the cast who may be a man or a woman in this story has a picture for each: 「快刀·男」 goes before 「快刀」.
  const owner = Object.keys(rules.book?.companions ?? {}).find(who => Object.hasOwn(rules.book.companions[who].skills ?? {}, name))
  const sex = owner ? sexIn(chat, owner) : ''
  const file = (sex && pictures[`${name}·${sex}`]) || pictures[name]
  return file ? `/api/skills/${cardId}/${file}` : ''
}

/** 界面图: the picture the card brings under an item's very name (frame-info's), '' for none. */
const itemShown = chat => {
  const find = name => itemPictureOf(ui.frameInfo?.chatId === chat.id ? ui.frameInfo.assets?.images : null, chat.cardId, name)
  return name => find(sexedPicture(chat, name, find))
}

/**
 * 头像·江离 for one the chat's variables say is a man, where the card draws them both ways: 头像·江离·男 (and its
 * moving one, 头像·江离·男·动, or none: never the other's). Any other name as it is.
 */
function sexedPicture(chat, name, find) {
  const face = /^(头像|face)·(.+?)(·动)?$/.exec(name) // i18n-ignore: names of a card's pictures
  const sex = face ? sexIn(chat, face[2]) : ''
  const still = sex ? `${face[1]}·${face[2]}·${sex}` : ''
  return still && find(still) ? `${still}${face[3] ?? ''}` : name
}

/** The picture of where the story is, for the fight to happen in front of. */
async function sceneBehind(chat) {
  const where = rules.play.latestPlace(chat.path)
  if (!where) return ''
  const view = await api(`/api/cards/${chat.cardId}/scenes`).catch(() => null)
  const scene = rules.play.matchScene(where.place, view?.scenes ?? [], rules.play.sceneTime(where))
  // 自选背景 stands in as it does behind the story.
  const shown = backdropFor(scene, view?.own)
  return shown ? `/api/scenes/${chat.cardId}/${shown.file}` : ''
}

const settleFight = guard(async (chat, tip, gate, ops, fight) => {
  if (ops.length) markQueueSent(chat)
  fightPicked = null
  // One from the choices was the player's action: those are the turn's words.
  const words = gate.choice ? { input: gate.choice } : {}
  const game = { settle: true, ops, battle: fight, ...(gate.choice ? { choice: gate.choice } : {}) }
  const simOps = simRunning() && sim.cardId === chat.cardId ? simQueueOf(chat) : []
  const done = await generate('turn', { parentId: tip.id, ...words, game, ...(simOps.length ? { sim: { ops: simOps } } : {}), marks: vnUi.marks(chat), ...(gate.choice && gate.by?.length ? { by: gate.by } : {}) }, gate.choice ?? t`战斗结束`, rules.play.fightOutcome(fight.over))
  if (done && simOps.length) markSimQueueSent(chat.id)
  if (done && gate.choice && !ui.busy.has(chat.id)) readingDevice?.sent(chat.id, gate.choice)
  if (done) keepFight(fightSpot(gate, tip), null)
})

/**
 * What the fight screen shows of a chat's card, for any fight in it: the foes' and companions' pictures, the scene, the
 * player's figure, the 技能特写, and the CG of its ends and 缠斗. `foes`: the names of those fought.
 */
async function fightScreen(chat, foes) {
  // Those of the cast among the foes: their pictures, before the fight shows them.
  await Promise.all(foes.map(name => castFoe(chat, name).then(src => { if (src) castFoesShown.set(`${chat.cardId}:${name}`, src) })))
  // The companions' pictures, those who have not stood on the stage yet too: a figure each in the party band.
  const companions = rules.book.companions ?? {}
  // With the visual novel off, the cast read first, and the player's figure found as it would find it.
  const hero = await vnUi.fightFigures?.(chat) ?? ''
  await vnUi.loadPictures?.(Object.entries(companions).flatMap(([name, companion]) => [name, ...(companion?.keys ?? [])]))
  const cardFaces = cardArt.faces(ui.cardDetails.get(chat.cardId), chat, rules.book)
  return {
    el,
    sound: rules.sound,
    foeShown: foeShown(chat.cardId),
    background: await sceneBehind(chat),
    energyName: rules.book.energyName,
    words: rules.book.words ?? {},
    // A companion's face from the visual novel's cast: their name, or one the card's rules say they go by; else (a pet
    // tamed from the bestiary, a 形态 the roster has no one for) its picture in the 敌人图鉴; else what the 随身册 shows.
    hero,
    faceFor: name => [name, ...(rules.book.companions?.[name]?.keys ?? [])].map(one => vnUi.pictureFor(one)).find(Boolean)
      ?? (rules.book.foes?.[name]?.file ? `/api/foes/${chat.cardId}/${rules.book.foes[name].file}` : cardFaces?.(name, [name])?.src ?? ''),
    skillPicture: skillShown(chat),
    itemPicture: itemShown(chat),
    // 战斗立绘: the card's 「战败·名字」/「胜利·名字」 CG as the fight ends.
    // 缠斗 (plans/29): a 沦陷 or 降服 has its own group, first; the rest as ever.
    fightCg: async ask => {
      // 卡的画风 (plans/37): each group's pictures in the style the chat shows now.
      const groups = await vnUi.cgsShown(chat.cardId)
      const own = [ask.fell ? holdCgFor(groups, { names: ask.fell.names, end: 'fall' })?.group : null, ...(ask.subdued ?? []).map(name => holdCgFor(groups, { side: 'holding', names: [name], end: 'subdue' })?.group)].filter(Boolean)
      return [...own, ...fightCgsFor(groups, ask).filter(group => !own.includes(group))].map(group => ({ name: group.name.replace(FIGHT_GROUP, ''), motion: group.motion, urls: group.pictures.map(picture => vnUi.cgSrc(chat.cardId, picture)) }))
    },
    // 缠斗的 CG at a 层: a video comes with a still of the group to fall back on.
    holdCg: async ask => {
      const found = holdCgFor(await vnUi.cgsShown(chat.cardId), ask)
      if (!found) return null
      const [first] = found.pictures
      const still = found.group.pictures.find(picture => !/\.(mp4|webm)$/i.test(picture.file))
      return { url: vnUi.cgSrc(chat.cardId, first), ...(still && still !== first ? { still: vnUi.cgSrc(chat.cardId, still) } : {}) }
    },
  }
}

/** Into the fight the story stopped on, or back into one left on this device. */
const startFight = guard(async () => {
  const chat = ui.chat
  const gate = pendingGate(chat)
  if (gate?.kind !== 'battle' || ui.generating) return
  const tip = chat.path.at(-1)
  const spot = fightSpot(gate, tip)
  const ops = queueToSend(chat, tip.id)
  const { openBattle } = await import('/game-battle.js')
  const screen = await fightScreen(chat, gate.foes.map(foe => foe.name))
  rules.sound?.setFighting(true)
  fightOn = openBattle({
    ...screen,
    setup: encounterOf(chat, ops),
    settled: op => rules.play.fightSettled(chat, rules.book, ops, op),
    forced: !canLeaveFight(chat, gate),
    resume: fightsKept()[spot] ?? null,
    onProgress: fight => keepFight(spot, fight),
    onEnd: ({ over, attempt, actions, tame, lure, house, spent }) => {
      fightOn = null
      refreshSlab()
      rules.sound?.setFighting(false)
      keepFight(spot, { attempt, actions })
      // 收服: which of those brought down the player tried for; the rules roll for it again.
      settleFight(chat, tip, gate, ops, { over, attempt, actions, ...(tame ? { tame, ...(lure ? { lure } : {}), ...(house ? { house } : {}) } : {}), ...(spent ? { spent } : {}) })
    },
  })
  refreshSlab()
})

/**
 * 试招 (CicaTavern.spar with practice): a bout with one of the bestiary on the fight screen, as the sheet stands, that
 * nothing comes of: nothing sent, nothing kept, no experience. One with a 擒技 opens with it (battle.js holdFirst), so
 * its QTE and CG can be seen again whenever the player likes.
 */
async function practiceFight(chat, name, tier) {
  const { openBattle } = await import('/game-battle.js')
  const gate = { kind: 'battle', foes: [{ name, count: 1, tier }], spar: true }
  const setup = { ...rules.play.encounterSetup(rules.play.sheetFor(chat, rules.book, queueOf(chat)), rules.book, gate, chat.id, `practice:${Date.now()}`), practice: true }
  const screen = await fightScreen(chat, [name])
  rules.sound?.setFighting(true)
  fightOn = openBattle({
    ...screen,
    setup,
    onEnd: () => {
      fightOn = null
      refreshSlab()
      rules.sound?.setFighting(false)
    },
  })
  refreshSlab()
}

/**
 * 动手 (shared/sim/bouts.js): a fight over something on the venue's board, fought before anything is sent. What it comes
 * to goes out with the board's own operations in one turn, and the server plays it through again as it does any other.
 * → { panel, line, resumes, start, leave } for the board to ask with, or { error }.
 */
function boutFor(op, { gate, spot: at, crew = [] }) {
  const chat = ui.chat
  if (!chat || ui.generating || fightOn) return { error: t`正在生成，稍后再试` }
  if (!rulesRunning() || rules.book.level !== 'full' || !gate) return { error: '' }
  if (pendingGate(chat)) return { error: t`故事正停在一个检定或战斗上，先把它了结` }
  const tip = chat.path.at(-1)
  if (tip?.role !== 'assistant') return { error: '' }
  const ready = prepareFoes(chat, [gate]) ?? Promise.resolve()
  const spot = `${tip.id}:${at}`
  const ops = queueToSend(chat, tip.id)
  const setup = rules.play.encounterSetup(rules.play.sheetFor(chat, rules.book, ops), rules.book, gate, chat.id, spot, { day: gate.spar ? rules.play.sparDayOf(chat.path) : null, inn: simInnFor(chat, ops), crew })
  const settle = guard(async fight => {
    if (ui.chat?.id !== chat.id || tipId() !== tip.id) return
    const simOps = [...simQueueOf(chat).filter(one => one.op !== 'open_day'), op]
    if (ops.length) markQueueSent(chat)
    const said = fight.over === 'story' ? t`（打理铺面）` : t`战斗结束`
    const done = await generate('turn', { parentId: tip.id, game: { settle: true, ops, battle: fight }, sim: { ops: simOps }, marks: vnUi.marks(chat) }, said, fight.over === 'story' ? null : rules.play.fightOutcome(fight.over))
    if (done) {
      keepFight(spot, null)
      markSimQueueSent(chat.id)
    }
  })
  return {
    panel: rules.play.encounterCards(el, setup, foeShown(chat.cardId), rules.book.words ?? {}),
    party: rules.play.fieldedOf(rules.play.sheetFor(chat, rules.book, ops)).map(member => member.name),
    line: rules.play.encounterLine(setup, rules.play.chanceToWin(setup)),
    resumes: Boolean(fightsKept()[spot]),
    // 切磋: whether the other gives the player the first blow, as one who is the stronger does (encounter.js).
    ahead: Boolean(setup.opening),
    // When the cast's own pictures are found: the panel asked for again then shows them.
    ready: ready.then(() => {}, () => {}),
    leave: () => settle({ over: 'story' }),
    start: guard(async () => {
      const { openBattle } = await import('/game-battle.js')
      const screen = await fightScreen(chat, gate.foes.map(foe => foe.name))
      rules.sound?.setFighting(true)
      fightOn = openBattle({
        ...screen,
        background: screen.background || sim.board?.scene() || '',
        setup,
        settled: done => rules.play.fightSettled(chat, rules.book, ops, done),
        forced: false,
        resume: fightsKept()[spot] ?? null,
        onProgress: fight => keepFight(spot, fight),
        onEnd: ({ over, attempt, actions, tame, lure, house, spent }) => {
          fightOn = null
          refreshSlab()
          rules.sound?.setFighting(false)
          keepFight(spot, { attempt, actions })
          settle({ over, attempt, actions, ...(tame ? { tame, ...(lure ? { lure } : {}), ...(house ? { house } : {}) } : {}), ...(spent ? { spent } : {}) })
        },
      })
      refreshSlab()
    }),
  }
}

/** Whether the fight the story is waiting at is one to settle without the screen: every foe far below the player. */
const fightBeneath = chat => rules.play.beneath(encounterOf(chat, queueOf(chat)))

/** 直接了结: a fight against those far below, played through as 自动 would and settled, without the screen. */
const quickFight = guard(async () => {
  const chat = ui.chat
  const gate = pendingGate(chat)
  if (gate?.kind !== 'battle' || ui.generating) return
  const tip = chat.path.at(-1)
  const ops = queueToSend(chat, tip.id)
  const fight = rules.play.playedOut(encounterOf(chat, ops))
  // The dice went against it after all: then it is a fight to be played.
  if (fight.over !== 'won') return startFight()
  keepFight(fightSpot(gate, tip), { attempt: fight.attempt, actions: fight.actions })
  settleFight(chat, tip, gate, ops, fight)
})

/** Whether the fight the story is waiting at can be left to the story: one taken from the choices, or one beyond the player. */
// A 切磋 can always be left: it is only a bout between friends.
const canLeaveFight = (chat, gate) => Boolean(gate?.choice) || Boolean(gate?.spar) || (gate?.kind === 'battle' && rules.play.beyond(encounterOf(chat, queueOf(chat))))

/** A fight taken from the choices can be left to the story; one the story forced cannot, unless there is no winning it. */
const leaveFight = () => {
  const chat = ui.chat
  const gate = pendingGate(chat)
  if (canLeaveFight(chat, gate) && !ui.generating) settleFight(chat, chat.path.at(-1), gate, queueToSend(chat, chat.path.at(-1).id), { over: 'story' })
}

const rollGate = guard(async () => {
  const chat = ui.chat
  const gate = pendingGate(chat)
  if (gate?.kind !== 'check' || ui.generating) return
  const tip = chat.path.at(-1)
  const ops = queueToSend(chat, tip.id)
  const result = rules.play.rollCheck(rules.play.sheetFor(chat, rules.book, ops), rules.book, gate, chat.id, tip.id, '')
  rules.play.showRoll(el, result, rules.sound, rules.book)
  markQueueSent(chat)
  await generate('turn', { parentId: tip.id, game: { settle: true, ops }, marks: vnUi.marks(chat) }, rules.play.checkLine(result), rules.play.rollOutcome(result, rules.book))
})

/** The panel in front of the fight the story is waiting at. */
const encounterPanel = chat => rules.play.encounterCards(el, encounterOf(chat, queueOf(chat)), foeShown(chat.cardId), rules.book.words ?? {})

function gateCard(chat) {
  prepareFoes(chat)
  const gate = pendingGate(chat)
  const line = el('span', { class: 'gate-line', text: gateLineOf(chat) })
  if (gate.kind === 'check') return el('div', { class: 'gate-card' }, [line, el('button', { type: 'button', class: 'btn primary small', text: t`掷骰`, disabled: ui.generating, onclick: rollGate })])
  return el('div', { class: 'gate-card' }, [
    encounterPanel(chat),
    line,
    gate.choice ? el('button', { type: 'button', class: 'btn small', text: t`换个选择`, disabled: ui.generating, onclick: dropPickedFight }) : null,
    canLeaveFight(chat, gate) ? el('button', { type: 'button', class: 'btn small', text: t`交给剧情`, title: gate.choice || gate.spar ? '' : t`对手比你强得多：不硬打，让故事自己写这一段怎么收场`, disabled: ui.generating, onclick: leaveFight }) : null,
    fightBeneath(chat) && !fightsKept()[fightSpot(gate, chat.path.at(-1))] ? el('button', { type: 'button', class: 'btn small', text: t`直接了结`, title: t`对手远弱于你：不进战斗画面，按自动战斗算出结果`, disabled: ui.generating, onclick: quickFight }) : null,
    el('button', { type: 'button', class: 'btn primary small', text: fightsKept()[fightSpot(gate, chat.path.at(-1))] ? t`继续战斗` : gate.spar ? t`开始切磋` : t`开始战斗`, disabled: ui.generating, onclick: startFight }),
  ])
}

function sendChoice(text, node = null) {
  putDraft(text, { by: choiceWriters(node), focus: false })
  send()
}

async function loadPresetDetail(presetId, intent = null) {
  if (!presetId || ui.presetDetails.has(presetId)) return
  try {
    const detail = await api(`/api/presets/${presetId}`)
    if (intent && !intent.current()) return
    ui.presetDetails.set(presetId, detail)
    // What its scripts may do, as the server keeps it now (another device may have answered).
    if (detail.scriptPermissions) presetAnswers.set(presetId, cleanEntry(detail.scriptPermissions))
  } catch (error) {
    if (!intent || intent.current()) ui.presetDetails.set(presetId, { regexScriptList: [], ...(error.status === 404 ? { gone: true } : {}) })
  }
}

/** The preset a chat uses was deleted: it goes on with the prefix it has, without the preset's regex and scripts. In the bin still, it is offered back. */
async function offerGonePreset(chat) {
  if (!chat.presetId) return
  await loadPresetDetail(chat.presetId)
  if (!ui.presetDetails.get(chat.presetId)?.gone || ui.chat?.id !== chat.id) return
  const entry = (await api('/api/trash').catch(() => [])).find(one => one.items.some(item => item.key === `preset:${chat.presetId}`))
  if (!entry || ui.chat?.id !== chat.id) return
  toast(t`这段对话用的预设「${entry.items[0].label}」在回收站里：它的正则和脚本停了，前缀还是原来的`, 12000, { action: { text: t`还原`, run: guard(async () => (await changesUi()).restore(entry.id)) } })
}

async function loadCardDetail(cardId, intent = null) {
  if (!cardId || ui.cardDetails.has(cardId)) return
  try {
    const card = await api(`/api/cards/${cardId}`)
    if (!intent || intent.current()) ui.cardDetails.set(cardId, card)
  } catch {
    if (!intent || intent.current()) ui.cardDetails.set(cardId, { regexScriptList: [] }) // card deleted: show plain text
  }
}

/**
 * 显示思考过程: the model's own thinking before a reply, folded above it. Open while the model is
 * still thinking (`thinking`); its text as plain text, kept apart from the story and never sent back.
 */
function reasoningFold(text, { thinking = false } = {}) {
  return el('div', { class: 'story msg-reasoning' }, el('details', { class: 'fold', open: thinking }, [
    el('summary', { text: thinking ? t`思考中…` : t`思考过程` }),
    el('div', { class: 'reasoning-text', text }),
  ]))
}

/** The streaming reply's thinking as far as it has come: the fold made on its first words, then filled in. */
function showLiveReasoning(article, job) {
  if (!article) return
  let fold = article.querySelector('.msg-reasoning')
  if (!job.reasoning) return fold?.remove()
  if (!fold) {
    fold = reasoningFold('', { thinking: true })
    article.querySelector('.msg-body')?.before(fold)
  }
  const box = fold.querySelector('.reasoning-text')
  const following = atBottom(box)
  box.textContent = job.reasoning
  if (following) box.scrollTop = box.scrollHeight
  // The answer has begun: it is the thinking that came before it now.
  if (job.text) fold.querySelector('summary').textContent = t`思考过程`
}

/** 直连对话's tools while the reply is under way: what has been done so far, above it. */
function showLiveSteps(article, job) {
  if (!article || !job.toolSteps?.length) return
  const list = stepList(job.toolSteps, { live: true })
  const old = article.querySelector('.tool-steps')
  if (old) old.replaceWith(list)
  else article.querySelector('.msg-body')?.before(list)
}

/** Message body: story text as markdown-lite, HTML in sandboxed frames, code as <pre>. */
/**
 * @param frameContext - what its frames may read (frameContextFor), or a function that gives it when a frame is made.
 * @param options.answer - a 直连对话 reply: Markdown, and HTML in it is text, not a frame to run.
 * @param options.lazy - its frames wait as slots until the message comes near the screen (render.js frameSlot).
 * @param options.group - 群聊显示 (groupFor): the lines someone says drawn as bubbles.
 */
function messageBody(text, frameContext = null, { answer = false, lazy = false, group = null, reasoningTags = [] } = {}) {
  const body = el('div', { class: 'msg-body' })
  const context = typeof frameContext === 'function' ? frameContext : () => frameContext
  if (answer && text) body.append(el('div', { class: 'story direct-text', html: renderAnswer(text, reasoningTags) }))
  else for (const part of segments(text)) {
    if (part.kind === 'html') {
      const timing = perf.start(lazy ? 'slots' : 'frames')
      // A frame that cannot be made is left out, never the rest of the reply with it (第五次复核 S3).
      try {
        body.append(lazy ? frameSlot(part.body, context) : htmlFrame(part.body, context()))
      } catch (error) {
        console.warn('[CicaTavern] a card frame left out:', error)
      }
      timing()
    }
    else if (part.kind === 'code') body.append(el('pre', { class: 'code' }, el('code', { text: part.body })))
    else body.append(el('div', { class: 'story', html: renderStory(part.body.trim(), { group, reasoningTags }) }))
  }
  if (group) paintFaces(body)
  if (!body.childNodes.length) body.append(el('div', { class: 'story muted', text: t`（空）` }))
  if (!answer) showStoryCgs(body, ui.chat?.cardId).catch(() => {})
  return body
}

function renderChat() {
  const timing = perf.start('render')
  try {
    drawChat()
  } finally {
    timing()
  }
}

/** The card frames hear whether the open chat is writing a reply, when that changes (or another chat is open). */
// var: asked before this line has run (a busy chat as the page starts) it is simply not told yet.
var busyTold = ''
function busyChanged() {
  const now = `${ui.chat?.id ?? ''}:${ui.generating}`
  if (now === busyTold) return
  busyTold = now
  broadcastBusy(ui.generating)
}

function drawChat() {
  const box = $('transcript')
  const chat = ui.chat
  renderQueue()
  // A book's chat (读小说) is read, not written in: the box says so.
  const locked = (!chat && !canDirect()) || ui.generating || ui.turnNeedsRefresh || Boolean(chat?.book || chat?.noticeEdited)
  $('input').disabled = locked
  $('send').disabled = Boolean(navigation.pending) || locked
  fitPlaceholder()
  $('stop').hidden = !ui.generating
  $('send').hidden = ui.generating
  busyChanged()
  $('edit-state').disabled = !chat || ui.generating || Boolean(chat.noticeEdited)
  const heading = $('chat-title')
  heading.textContent = chat ? chat.title : canDirect() ? t`直连对话` : ui.cardId ? t`点「新对话」开始` : t`选择一张角色卡开始`
  heading.classList.toggle('renamable', Boolean(chat))
  heading.title = chat ? t`点击重命名` : ''
  renderModelSelect()
  renderQuickButton()
  renderQuickReplies()
  renderSearchButton()
  renderDictateButton()
  renderGuide()
  renderPlot()
  renderGroupPill()
  $('topbar-row').hidden = !chat
  const presetPill = $('chat-preset')
  presetPill.hidden = !chat
  if (chat) {
    presetPill.textContent = usesBasic(chat) ? t`预设：${chat.presetId === VN_ID ? t`视觉小说预设` : t`基础预设`}` : chat.presetName ? t`预设：${presetNameIn(chat)}` : t`不用预设`
    presetPill.classList.toggle('unset', !chat.presetName)
    presetPill.disabled = ui.generating
  }
  renderMemoryPill()
  const compact = $('compact-chat')
  compact.hidden = !chat
  if (chat) {
    // Not compactable yet it still answers a click (compactNow says why), only dimmed.
    compact.disabled = ui.generating
    compact.classList.toggle('idle', !chat.compactable)
    const meter = contextMeter(chat)
    $('context-meter').hidden = !meter
    $('context-meter').textContent = meter?.text ?? ''
    compact.classList.toggle('near', Boolean(meter?.near || meter?.heavy))
    if (meter?.heavy && !toldHeavy.has(chat.id)) {
      toldHeavy.add(chat.id)
      toast(t`这个对话的固定前缀（角色卡、常驻世界书、预设）约 ${tokensText(chat.systemPromptTokens)} token，压缩压不掉，所以上下文会很快又满。把鼠标放在上面的「压缩上下文」上看详情。`, 9000)
    }
    const why = chat.compactable
      ? t`把前面的剧情压缩成一份存档（上次压缩后新增 ${chat.compactable} 轮），之后在新的上下文里接着写`
      : compactBlockText()[chat.compactBlock] ?? t`上次压缩之后还不到 2 轮新剧情，不用压缩`
    compact.title = meter ? `${why}\n\n${meter.title}` : why
  }
  renderDirect()
  if (!chat) {
    showEmpty()
    historyUi.refresh()
    vnUi.render(null)
    return
  }
  const lastAssistant = [...chat.path].reverse().find(n => n.role === 'assistant')
  // 直连对话 opens with nothing: there is no opening to show.
  // 继续生成: the reply being written on is out of sight meanwhile; the live one shows it with what comes.
  const job = ui.busy.get(chat.id)
  const continuing = job?.hides
  // 编辑重发 / 从这里分支: what came after the place it is sent from is out of sight while the new version is written,
  // the new words where the old ones were (the old version stays behind ‹ ›).
  const cutAt = job?.after ? chat.path.findIndex(node => node.id === job.after) : -1
  const cut = cutAt >= 0 ? new Set(chat.path.slice(cutAt + 1).map(node => node.id)) : null
  const blank = node => (chat.cardId === DIRECT_CARD && node.id === 'root' && !node.compaction) || node.id === continuing || Boolean(cut?.has(node.id))
  const range = chatWindow.range(chat)
  const nodes = drawMessages(chat, lastAssistant, blank, range)
  if (chat.folded > 0) {
    nodes.push(
      el('div', { class: 'folded-note' }, [
        el('span', { text: t`已回滚，后面 ${chat.folded} 轮收起了。接着写就从这里开新分支，原来的可以在下一条消息的 ‹ › 里切回。` }),
        el('button', { type: 'button', class: 'btn small', text: t`恢复`, disabled: ui.generating, onclick: () => restoreFolded() }),
      ]),
    )
  }
  // Reading a finished reply from its start: drawn again, it stays there, or where the reader has got to.
  const reading = ui.readFrom?.chatId === chat.id ? ui.readFrom : null
  const back = reading?.moved || (ui.busy.has(chat.id) && !follow.on) ? rememberPlace() : null
  const drawnAt = perf.start('dom', { messages: nodes.length })
  // Drawn from a later round (a long chat, plans/66): the bar that brings the earlier ones, in place of the 开场页.
  const cover = range.first ? null : coverFor(chat)
  for (const article of nodes) vnUi.keepOut(article)
  placeChildren(box, [...(range.first ? [earlierBar(range.first)] : cover ? [cover] : []), ...nodes, ...liveNodes(chat)])
  frameUi.sync()
  extensionsUi?.drawn(box)
  if (range.first) watchEarlier()
  lockWhileWriting(box)
  drawnAt()
  if (!box.children.length) showEmpty()
  chatPictures.mark(chat)
  markPicked()
  renderBranchNote()
  // Insert the round tags before measuring or anchoring the transcript.
  // Measuring first would lay it out twice, once without the tags.
  let historyTiming = perf.start('history')
  historyUi.refresh({
    omitted: index => range.omitted(index) && !blank(chat.path[index]),
    position() {
      historyTiming()
      if (back) back()
      else {
        if (!reading) follow.on = true
        const atCover = cover && chat.path.length === 1
        settleScroll(() => (reading ? showReplyStart(reading.nodeId) : (box.scrollTop = atCover ? 0 : box.scrollHeight)))
      }
      historyTiming = perf.start('history')
    },
  })
  historyTiming()
  const vnTiming = perf.start('vn')
  vnUi.render(chat)
  vnTiming()
}

// ─── Drawing a long chat again ──────────────────────────────────────────
// renderChat draws the transcript whenever something changes (a turn sent or written, the rules loaded, a change from
// another page). A message that shows the same as last time is kept as it was drawn instead of drawn anew: in a chat of
// hundreds of rounds, drawing them all again at each turn's start and end was what made the page stall.
// What a message shows comes from the message (its view from the server), its place (the latest reply, how deep for a
// regex with a depth range) and what is the same for the whole chat (drawingKey). The latest reply and what follows it
// are always drawn again; so is a message with a frame made already (it reads the latest floor and variables).
const EAGER_FRAMES = 3 // the newest messages' frames (a card's live panel) are made at once; older ones wait as slots
const KEPT_DRAWINGS = 3 // chats whose messages are kept, the open one and the last ones opened before it
const drawing = { lazy: false, chats: new Map() } // chat id → { key, messages: Map(node id → { sig, article }) }

// What of the settings and of a card's row in the list says nothing of how a message looks: changed (a model picked, the
// proxy, 长期记忆 turned on, a card pinned), the chat was drawn whole again, seconds in a long one on a phone. Anything not
// named here still counts, so a setting added later is on the safe side.
const UNDRAWN_SETTINGS = ['model', 'effort', 'thinking', 'language', 'uiLanguage', 'scanDepth', 'reinjectAfter', 'stateRefreshEvery', 'statePresent',
  'autoFillUpdate', 'autoFillChoices', 'autoContinue', 'replyToTop', 'dynamicStrip', 'worldRecursion', 'compaction', 'memory', 'toolPrompts', 'replyLength',
  'presetId', 'cardPresets', 'listen', 'subscription', 'proxy', 'privacyNotice', 'appearance', 'quickReplies', 'readModel', 'hideKeep']
const UNDRAWN_CARD = ['tags', 'group', 'archived', 'pinned', 'favorite', 'creatorNotes', 'creator', 'importedAt', 'greetings', 'bookEntries', 'bookEnabled', 'bookConstant', 'worldbookIds']
const drawnPart = (object, left) => {
  if (!object) return null
  const part = { ...object }
  for (const key of left) delete part[key]
  return part
}

/** What every message of `chat` is drawn with: when it changes, they are all drawn again. */
function drawingKey(chat, scripts) {
  return JSON.stringify([
    chat.id, chat.cardId, chat.names, chat.presetId ?? null, chat.frameVars ?? null,
    ui.frameInfo?.chatId === chat.id ? ui.frameInfo.globalVars ?? null : null,
    // The rule book but its 敌人图鉴: a foe learned or pictured (every few fights in a long chat) changes only the latest
    // reply's panel, which is drawn afresh anyway; with it here, every message of the chat was drawn again.
    scripts, drawnPart(ui.settings, UNDRAWN_SETTINGS), ui.blockWords ?? null, rules.book ? { ...rules.book, foes: null } : null, Boolean(rules.play),
    drawnPart(ui.cards.find(card => card.id === chat.cardId), UNDRAWN_CARD), mediaUi.settings?.() ?? null, ui.appVersion ?? '', document.documentElement.lang,
    // Not the card's pictures (card-art.js): only the latest reply's bar and the cover show them, both drawn afresh
    // anyway. With them here, a chat opened after a reload was drawn whole twice, the second time as they came in.
    document.documentElement.dataset.cardMotion ?? '',
    // What is trusted from the workshop, and the notices said 知道了 to: a held page and its bar follow them.
    regexTrust.all(), [...noticeSeen()], writersKey(), chat.pluginVars ?? [],
    // And the server's marks (loadTrustMarks): a 下架 read in a tab left open draws every message again, the ones whose
    // frames are not made yet included (the reviewer's 第 1 条 on 5233e11).
    trustMarksText,
    // 群聊显示: on or off, and (on) whether the cast is known yet; until it is, replies show as they always did.
    chat.group ? (groupFor(chat)?.stamp ?? 'waiting') : '',
  ])
}

// State and gameplay snapshots in a decoded view are immutable. The common
// redraw keeps their identity; a new reply can bring equal values in new
// objects. Only compare JSON when the rest of a reusable article matches.
// A length and a small hash are not equality (even "Aa" and "BB" collide).
function sameSnapshot(left, right) {
  return left === right || (left != null && right != null && JSON.stringify(left) === JSON.stringify(right))
}

/**
 * What one drawing of a chat reads once for all its messages: the regex it runs, the last compaction's place and
 * (asked for only once a message is drawn) the workshop's sources, which walk the whole chat. Each message asking for
 * these itself made opening a chat of thousands of rounds take seconds: every one of them walked every other.
 * Good for one go only (made, used and dropped with nothing awaited in between): none of it changes while a drawing runs.
 */
function drawingPass(chat, scripts = scriptsFor(chat), lastCompaction = chat.path.findLastIndex(node => node.compaction)) {
  let sources = null
  return { scripts, lastCompaction, sources: () => (sources = sources ?? workshopSources(chat, scripts)) }
}

/** The articles for `chat.path`: kept ones where nothing they show changed, the rest drawn (renderNode). */
function drawMessages(chat, lastAssistant, blank, range) {
  const timing = perf.start('messages', { messages: chat.path.length })
  const scripts = scriptsFor(chat)
  const key = drawingKey(chat, scripts)
  // A display regex limited to a depth draws a message differently as the chat grows under it, down to this depth.
  const deepest = Math.max(...[PLACEMENT.USER_INPUT, PLACEMENT.AI_OUTPUT].map(placement => depthWindow(scripts, { placement, target: 'display' })))
  const before = drawing.chats.get(chat.id)
  const kept = before?.key === key ? before.messages : new Map()
  const messages = new Map()
  const lastAt = chat.path.indexOf(lastAssistant)
  const lastCompaction = chat.path.findLastIndex(node => node.compaction)
  const pass = drawingPass(chat, scripts, lastCompaction)
  let reused = 0, drawn = 0
  drawing.lazy = true
  try {
    const out = []
    const plotted = plotMarks(chat)
    const savedDisplays = displayRenders.get(chat.path)
    chat.path.forEach((node, index) => {
      if (index === range.split && !blank(node)) out.push(middleBar(range.middle))
      if (range.omitted(index) || blank(node)) return
      drawn++
      const mark = plotted.get(node.id)
      if (mark?.before) out.push(mark.before)
      const depth = chat.path.length - 1 - index
      const fresh = lastAt < 0 || index >= lastAt || node.id === 'pending-user'
      // Everything renderNode reads of this message and its place.
      const sig = fresh ? '' : JSON.stringify([{ ...node, state: undefined, game: undefined, sim: undefined },
        depth <= deepest ? depth : null, index > lastCompaction, messageRoundStart(chat.path, index) >= 2, chat.path[index - 1]?.recalled ?? null])
      const old = kept.get(node.id)
      // A placeholder from a previous visit has no live request to repaint it.
      // Only reuse a templated article when this view also owns its render slot.
      const keep = !fresh && old && old.sig === sig && !old.article.querySelector('iframe') &&
        old.render === savedDisplays?.get(node.id) && sameSnapshot(old.state, node.state) &&
        sameSnapshot(old.game, node.game) && sameSnapshot(old.sim, node.sim)
      const article = keep ? old.article : renderNode(chat, node, node === lastAssistant, depth, pass, index)
      if (keep) {
        reused++
        if (!article.isConnected) article.classList.remove('enter', 'swap', 'found')
      }
      if (!fresh) messages.set(node.id, {
        sig, article, state: node.state, game: node.game, sim: node.sim,
        render: displayRenders.get(chat.path)?.get(node.id),
      })
      out.push(article)
    })
    // 剧本: a chapter line or an ending card after the reply it follows.
    if (plotted.size) {
      const marked = []
      for (const item of out) {
        marked.push(item)
        const after = item.dataset?.id ? plotted.get(item.dataset.id)?.after : null
        if (after) marked.push(after)
      }
      out.splice(0, out.length, ...marked)
    }
    foldHidden(chat, out, lastAt)
    drawing.chats.delete(chat.id)
    drawing.chats.set(chat.id, { key, messages })
    while (drawing.chats.size > KEPT_DRAWINGS) drawing.chats.delete(drawing.chats.keys().next().value)
    timing({ reused, drawn })
    settleNotices(out)
    return out
  } finally {
    drawing.lazy = false
  }
}

// The live tail and the reading range are projections only: the model,
// scripts, search and exports still see the complete path.
const chatWindow = transcriptWindow()

// Hide-before depends on the current position, not on the length at first draw.
function messageRoundStart(path, index) {
  return path[index]?.role !== 'user' && path[index - 1]?.role === 'user' ? index - 1 : index
}

function expandRounds(where) {
  if (!ui.chat) return
  const place = rememberPlace()
  chatWindow.expand(ui.chat, where)
  renderChat()
  follow.on = false
  place()
}

/** A search or memory jump positions its own target; cancel any old end-of-chat scroll. */
function ensureShown(nodeId) {
  if (!ui.chat || !chatWindow.reveal(ui.chat, nodeId)) return false
  ui.readFrom = null
  renderChat()
  settling++
  follow.on = false
  return true
}

function backToLatest() {
  if (!ui.chat || ui.busy.get(ui.chat.id)?.after || !chatWindow.latest(ui.chat)) return false
  ui.readFrom = null
  follow.on = true
  renderChat()
  return true
}

function middleBar(rounds) {
  const step = roundsToAdd(rounds)
  const button = (text, where) => el('button', { type: 'button', class: 'btn small ghost', 'data-expand': where, text, onclick: () => expandRounds(where) })
  return el('div', { class: 'earlier-bar middle-bar' }, [
    el('span', { class: 'earlier-text', text: t`中间还有 ${rounds} 轮没显示` }),
    button(t`接着看 ${step} 轮`, 'next'),
    step < rounds ? button(t`往前显示 ${step} 轮`, 'previous') : null,
    button(t`全部显示`, 'all'),
  ])
}

// The bar at the top of a chat drawn from a later round: what is above, a button for more, one for all. Coming near the
// screen as the reader goes up, it brings the next rounds by itself.
const earlier = { bar: null, watcher: null }
function earlierBar(rounds) {
  if (!earlier.bar) {
    earlier.bar = el('div', { class: 'earlier-bar' }, [
      el('span', { class: 'earlier-text' }),
      el('button', { type: 'button', class: 'btn small ghost earlier-more', onclick: () => expandRounds('earlier') }),
      el('button', { type: 'button', class: 'btn small ghost', text: t`全部显示`, title: t`很长的对话全部显示会慢一些`, onclick: () => expandRounds('all') }),
    ])
  }
  earlier.bar.querySelector('.earlier-text').textContent = t`前面还有 ${rounds} 轮没显示`
  earlier.bar.querySelector('.earlier-more').textContent = t`往前显示 ${roundsToAdd(rounds)} 轮`
  return earlier.bar
}
/** Watched again after each drawing: told at once whether the bar is near the screen, and the next time it comes near. */
function watchEarlier() {
  if (typeof IntersectionObserver === 'undefined') return
  earlier.watcher = earlier.watcher ?? new IntersectionObserver(entries => {
    // Only when the reader has gone up: a chat just opened is at its latest words, the bar far above.
    if (entries.some(entry => entry.isIntersecting) && !follow.on && earlier.bar.isConnected) expandRounds('earlier')
  }, { root: $('transcript'), rootMargin: '600px 0px 0px 0px' })
  earlier.watcher.unobserve(earlier.bar)
  earlier.watcher.observe(earlier.bar)
}

// 隐藏楼层: hidden rounds side by side (two or more) shown as one bar, opened to read them (this page, till it closes).
// var: a chat drawn before this line has run (as the page starts) finds it all the same.
var openFolds = new Set() // `${chat id}:${the run's first message id}`

/**
 * Runs of hidden rounds in `out` (the transcript's messages, drawMessages) folded behind a bar each: 「已隐藏 #a–#b ·
 * N 轮」, 展开 / 收起, 取消隐藏. The latest round is never folded away (its own notes say it is hidden). The messages stay
 * in the page, out of sight (`fold-away`, `data-fold` the run's first id: web/history.js measures them at their bar).
 */
function foldHidden(chat, out, lastAt) {
  const byId = new Map()
  for (const item of out) {
    if (!item.dataset?.id) continue
    byId.set(item.dataset.id, item)
    if (item.classList.contains('fold-away') || item.dataset.fold) {
      item.classList.remove('fold-away')
      delete item.dataset.fold
    }
  }
  const end = lastAt < 0 ? chat.path.length : chat.path[lastAt - 1]?.role === 'user' ? lastAt - 1 : lastAt
  for (const run of hiddenRuns(chat.path.slice(0, end))) {
    // Begun above the rounds drawn (plans/66): folded from the first one there is.
    const first = byId.get(run.ids.find(id => byId.has(id)))
    if (!first) continue
    const key = `${chat.id}:${run.ids[0]}`
    const opened = openFolds.has(key)
    for (const id of run.ids) {
      const article = byId.get(id)
      if (!article) continue
      article.classList.toggle('fold-away', !opened)
      article.dataset.fold = run.ids[0]
    }
    const back = roundsOf(chat.path, floorsIn([run.from, run.to]), false).replies
    const toggle = () => {
      if (opened) openFolds.delete(key)
      else openFolds.add(key)
      const place = rememberPlace()
      renderChat()
      place()
    }
    out.splice(out.indexOf(first), 0, el('div', { class: `hidden-fold${opened ? ' open' : ''}`, 'data-fold': run.ids[0] }, [
      el('span', { class: 'act-icon', html: ACTION_ICONS.hide }),
      el('span', { class: 'hidden-fold-text', title: t`这些回合留在对话里，但不再发给模型`, text: t`已隐藏 #${run.from}–#${run.to} · ${run.rounds} 轮，不发给模型` }),
      el('button', { type: 'button', class: 'btn small ghost', 'aria-expanded': String(opened), text: opened ? t`收起` : t`展开`, onclick: toggle }),
      back.length ? el('button', { type: 'button', class: 'btn small ghost', text: t`取消隐藏`, title: t`这 ${back.length} 轮重新发给模型`, ...busyOff(), onclick: () => unhideRun(chat.id, back) }) : null,
    ]))
  }
}

const unhideRun = guard(async (chatId, nodeIds) => {
  if (ui.generating) throw new Error(t`正在生成，稍后再试`)
  const back = rememberPlace()
  const view = await api(`/api/chats/${chatId}/hide`, { method: 'POST', body: { nodeIds, hidden: false } })
  if (!stillOpen(chatId)) return
  setChat(view)
  back()
  toast(t`取消隐藏了 ${nodeIds.length} 轮`)
})

/** Opens the fold a message is behind (web/history.js, jumping to a round in it). */
function unfold(article) {
  if (!ui.chat || !article?.dataset.fold) return
  openFolds.add(`${ui.chat.id}:${article.dataset.fold}`)
  renderChat()
}

/**
 * `box` holding `children`, in that order, moving as little as it can: what stays where it is is not taken out and
 * put back (a frame taken out starts over; hundreds of messages taken out and put back cost the page a stall).
 */
function placeChildren(box, children) {
  const wanted = new Set(children)
  for (const child of [...box.childNodes]) if (!wanted.has(child)) child.remove()
  let cursor = box.firstChild
  for (const child of children) {
    if (child === cursor) cursor = cursor.nextSibling
    else box.insertBefore(child, cursor)
  }
}

/** Buttons that do nothing while a turn is being written (data-busy): disabled then, on messages kept from before too. */
function lockWhileWriting(box) {
  for (const button of box.querySelectorAll('[data-busy]')) button.disabled = ui.generating || button.dataset.busy === 'always'
}

/** A button's `disabled` and its data-busy mark: off while a turn is written, and while `off` too. */
const busyOff = (off = false) => ({ disabled: off || ui.generating, 'data-busy': off ? 'always' : 'writing' })

/** The transcript with this reply's first line at the top. */
function showReplyStart(nodeId) {
  const box = $('transcript')
  const node = box.querySelector(`.msg[data-id="${CSS.escape(nodeId)}"]`)
  if (node) box.scrollTop += (node.getBoundingClientRect().top - box.getBoundingClientRect().top) / pageZoom() - REPLY_MARGIN
  else box.scrollTop = box.scrollHeight
}

// Messages out of view are laid out at a guessed height (style.css) and take their real one a frame or so
// after they come near the screen, so a place in the transcript holds only once that is over. Until then
// place() puts the reader there again; a hand on the transcript ends it.
// Following a reply as it comes: only from the very bottom. Scrolling up stops it at once, however little; reaching
// the bottom starts it again. A height that shrank (a tag hidden as it closes) moves the page too, and is nobody's doing.
const BOTTOM_GAP = 8
const atBottom = box => box.scrollHeight - box.scrollTop - box.clientHeight <= BOTTOM_GAP
const follow = { on: true, top: 0, height: 0, finger: 0, up: -Infinity }
{
  const box = $('transcript')
  box.addEventListener('wheel', event => {
    if (event.deltaY < 0) follow.up = performance.now()
    if (event.deltaY < 0 && box.scrollTop > 0) follow.on = false
    else if (event.deltaY > 0 && atBottom(box)) follow.on = true
  }, { passive: true })
  box.addEventListener('touchstart', event => { follow.finger = event.touches[0].clientY }, { passive: true })
  box.addEventListener('touchmove', event => {
    const y = event.touches[0].clientY
    if (y > follow.finger) follow.up = performance.now()
    if (y > follow.finger && box.scrollTop > 0) follow.on = false
    follow.finger = y
  }, { passive: true })
  box.addEventListener('keydown', event => {
    if (event.key === 'ArrowUp' || event.key === 'PageUp') follow.up = performance.now()
  }, { passive: true })
  box.addEventListener('scroll', () => {
    const { scrollTop: top, scrollHeight: height } = box
    if (top < follow.top - 1 && height >= follow.height) follow.on = false
    else if (top > follow.top && atBottom(box)) follow.on = true
    follow.top = top
    follow.height = height
  }, { passive: true })
}

// A card's frame and a picture load as they come into view and only then get their height. Off the screen the browser
// holds the reader still, but not when the thing itself is on screen: reading upward, a status bar coming in at the top
// would push the text below it down by its whole height. So while the reader goes up it grows upward instead. Going
// down, standing still (a card folding its own panel open) or low on the screen, it grows the way it always does.
const LOADS_LATE = '.card-frame, .reply-image img'
const GOING_UP_MS = 1500
const NEAR_SCREEN = '3000px 0px'
{
  const box = $('transcript')
  const near = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      target.classList.toggle('near', isIntersecting)
      if (isIntersecting) fillFrameSlots(target), fillBar(target)
    }
  }, { root: box, rootMargin: NEAR_SCREEN })
  const heights = new WeakMap()
  const growing = new ResizeObserver(entries => {
    // Just opened (or drawn again) and nobody has touched it yet: the place settleScroll put the reader at holds.
    if (keepPlace()) return
    const screen = box.getBoundingClientRect()
    const goingUp = performance.now() - follow.up < GOING_UP_MS
    for (const { target } of entries) {
      const height = target.offsetHeight
      const grew = height - (heights.get(target) ?? height)
      heights.set(target, height)
      if (!grew || !goingUp) continue
      const { top, bottom } = target.getBoundingClientRect()
      if (bottom - grew * pageZoom() > screen.top && top < screen.top + screen.height / 2) box.scrollTop += grew
    }
  })
  const watch = node => {
    if (node.nodeType !== Node.ELEMENT_NODE) return
    if (node.parentNode === box && node.matches('.msg')) near.observe(node)
    if (node.matches(LOADS_LATE)) growing.observe(node)
    for (const item of node.querySelectorAll(LOADS_LATE)) growing.observe(item)
  }
  new MutationObserver(records => {
    for (const record of records) record.addedNodes.forEach(watch)
  }).observe(box, { childList: true, subtree: true })
}

let settling = 0
// A card's frame or a picture may get its height seconds after the chat is drawn (its page loads a library, the
// frame is made again when the chat comes back from the server): long after the frames settleScroll watches. Until
// the reader does something, or this long, each one that grows puts them back where settleScroll put them (the latest
// reply), so opening a chat does not leave it a round or two up, by however long the card's frames took this time.
const KEEP_PLACE_MS = 10_000
let kept = null
function keepPlace() {
  if (!kept || kept.mine !== settling || performance.now() > kept.until) return false
  kept.place()
  return true
}
function settleScroll(place) {
  const box = $('transcript')
  const mine = ++settling
  kept = { mine, place, until: performance.now() + KEEP_PLACE_MS, chat: ui.chat?.id, moving: true }
  const now = kept
  let height = -1
  let calm = 0
  let frames = 0
  const step = () => {
    if (mine !== settling) return
    place()
    calm = box.scrollHeight === height ? calm + 1 : 0
    height = box.scrollHeight
    if (calm < 3 && ++frames < 60) requestAnimationFrame(step)
    else now.moving = false
  }
  step()
}
for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
  $('transcript').addEventListener(type, () => {
    settling++
    if (ui.readFrom) ui.readFrom.moved = true
  }, { passive: true })
}
// A click inside a card's frame reaches only the frame; the page loses focus to it.
addEventListener('blur', () => {
  if (document.activeElement?.tagName === 'IFRAME') settling++
})

/**
 * Where the reader is, for after the transcript is drawn again: the top message and how far it sits from the
 * top of the screen (an offset in the page means nothing then, the heights above it are guesses again).
 * A message that was swapped for another version is found by its place in the list.
 * Drawn again while still being put somewhere, the heights above are changing: what is on the screen just then is not where the
 * reader is, that place is (back in the iPhone app, the page was drawn twice within a few frames and stayed 200px off).
 */
function rememberPlace() {
  if (kept?.moving && kept.mine === settling && kept.chat === ui.chat?.id) {
    const { place } = kept
    return () => settleScroll(place)
  }
  const box = $('transcript')
  const screenTop = () => box.getBoundingClientRect().top
  // A message: a bar (the earlier rounds', a fold's) is drawn anew in another place.
  const index = [...box.children].findIndex(node => node.dataset.id && node.getBoundingClientRect().bottom > screenTop())
  if (index < 0) return () => {}
  const { id } = box.children[index].dataset
  const offset = box.children[index].getBoundingClientRect().top - screenTop()
  return () => settleScroll(() => {
    const node = (id && box.querySelector(`.msg[data-id="${CSS.escape(id)}"]`)) || box.children[index]
    if (node) box.scrollTop += (node.getBoundingClientRect().top - screenTop() - offset) / pageZoom()
  })
}

/** The turn being written in this chat, as far as it has come (also after switching back). */
/** How long a reply has been under way: 已等 until its first word (or thought) came, 已写 since. */
function waitText(job) {
  const s = Math.max(0, Math.floor((Date.now() - (job.startedAt ?? Date.now())) / 1000))
  const span = s < 60 ? t`${s} 秒` : t`${Math.floor(s / 60)} 分 ${s % 60} 秒`
  return job.firstAt ? t`已写 ${span}` : t`已等 ${span}`
}

// The server tells of an upstream gone quiet every 2 seconds: with nothing from it either for this long, it is the way
// between this page and the app that is cut.
const LINK_QUIET_MS = 9000
// Writing out of sight, and the app's own work after the reply, are said once they have gone on this long.
const TAIL_AFTER_MS = 1500
const OPEN_HIDDEN_TAG = /<(state|update(?:variable)?|choices)>(?![\s\S]*<\/\1>)/i

/**
 * What a turn waits for while nothing new shows, and on whose side: said at the end of the reply, where the reader is.
 * '' for nothing to say. job.tailWaits: something is held up (not just going on out of sight), so it is said plainly.
 */
function tailText(job) {
  const now = Date.now()
  job.tailWaits = false
  const model = job.by || ''
  const since = at => Math.max(0, Math.round((now - at) / 1000))
  if (job.phase === 'filling') return t`${model} 这轮没写变量更新，正在让它补写……（${since(job.phaseAt)} 秒）`
  if (job.phase === 'choosing') return t`${model} 这轮没写行动选项，正在让它补写……（${since(job.phaseAt)} 秒）`
  if (job.phase === 'written') return now - job.phaseAt >= TAIL_AFTER_MS ? t`模型已经写完，应用正在保存和更新状态……` : ''
  if (job.phase === 'continuing' && !job.quiet) return t`写到了输出上限，正在接着写……`
  // A note of its own says what is going on (a retry, a lookup, a tool).
  if (!job.sent || (job.noteBefore != null && job.phase !== 'continuing')) return ''
  job.tailWaits = Boolean((job.watch && now - job.heardAt > LINK_QUIET_MS) || job.quiet)
  if (job.watch && now - job.heardAt > LINK_QUIET_MS) return t`${since(job.heardAt)} 秒没有收到应用后台的消息：断在这台设备和应用之间，不是模型的问题`
  if (job.quiet) {
    const seconds = job.quiet.seconds + since(job.quiet.at)
    return job.quiet.begun ? t`上游 ${model} 已经 ${seconds} 秒没有发来新内容，在等它（不是应用卡住）` : t`上游 ${model} 还没有开始回复，已经等了 ${seconds} 秒（不是应用卡住）`
  }
  // What comes is not shown: how much of it there is.
  const shown = streamingText(job.text).length
  if (shown !== job.shownLength) Object.assign(job, { shownLength: shown, shownAt: now, shownFrom: job.text.length })
  const hidden = job.text.length - job.shownFrom
  if (hidden <= 0 || now - job.shownAt < TAIL_AFTER_MS) return ''
  const tag = OPEN_HIDDEN_TAG.exec(job.text)
  if (!tag) return t`${model} 正在写不显示的内容……（${fmt(hidden)} 字）`
  return /^choices$/i.test(tag[1]) ? t`正文写完了，${model} 正在写行动选项……（${fmt(hidden)} 字）` : t`正文写完了，${model} 正在写变量更新……（${fmt(hidden)} 字）`
}

/** The tail kept up with: on the reply being written (`article`), and on the job for the visual novel's wait. */
function showTail(article, job) {
  job.tail = tailText(job)
  if (!article) return
  let tail = article.querySelector('.live-tail')
  if (!job.tail) return tail?.remove()
  if (!tail) {
    tail = el('div', { class: 'live-tail', role: 'status' })
    article.append(tail)
  }
  if (tail.textContent !== job.tail) tail.textContent = job.tail
  tail.classList.toggle('waiting', Boolean(job.tailWaits))
  job.reveal?.nudge()
}

// How a reply that upstream did not end as it should is told: whose doing it was, and why (server/reply-end.mjs).
function upstreamEnd(node) {
  const known = ui.models.find(m => m.id === node.model)
  const model = known?.group ? `${known.group} · ${known.label}` : labelOf(node.model)
  if (node.truncated === 'timeout') return { chip: t`⚠ 上游停住，等到超时`, why: known?.plan ? t`上游问题：${model} 写到中途停住，一直没有发来新内容，应用等了十分钟才断开。写好的部分留下了，可以继续生成或重新生成。` : t`上游问题：${model} 写到中途停住，一直没有发来新内容，应用等到「超时」才断开（供应商的「高级」里可以调）。写好的部分留下了，可以继续生成或重新生成。` }
  if (node.truncated === 'filtered') return { chip: t`⚠ 上游审查，没写完`, why: t`上游问题：${model} 的内容审查在这里截住了回复（停止原因 ${node.stop}），不是应用停的。可以改写最近的输入或换个模型重新生成；直接继续生成，常常会停在同一个地方。` }
  if (node.truncated === 'dropped') {
    return {
      chip: t`⚠ 上游中断，没写完`,
      why: node.stop
        ? t`上游问题：${model} 没写完就停了（停止原因 ${node.stop}），不是应用停的。可以继续生成或重新生成；总是这样就换个模型或供应商。`
        : t`上游问题：${model} 没写完就结束了连接，也没说停止原因（模型、供应商或中转站那边断的），不是应用停的。可以继续生成或重新生成；总是这样就换个模型或供应商。`,
    }
  }
  if (node.truncated === 'halfway') {
    return {
      chip: t`⚠ 上游停在半句`,
      why: node.stop
        ? t`多半是上游问题：${model} 报的是正常写完（停止原因 ${node.stop}），但文字停在半句；应用收到的就这么多。有些供应商会把内容审查的截断也报成正常结束。可以继续生成或重新生成。`
        : t`多半是上游问题：${model} 报的是正常写完，但文字停在半句；应用收到的就这么多。有些供应商会把内容审查的截断也报成正常结束。可以继续生成或重新生成。`,
    }
  }
  return null
}

function liveNodes(chat, { animate = false } = {}) {
  const job = ui.busy.get(chat.id)
  if (!job || job.kind === 'compact' || job.kind === 'fill' || job.kind === 'fixVars' || job.kind === 'choices') return []
  const nodes = []
  if (job.echo || job.pictures?.length) {
    // A plugin's message (第十次复核 Y3) is held while it is written too.
    const echo = renderNode(chat, { id: 'pending-user', role: 'user', text: job.echo, sending: job.pictures, siblingCount: 1, ...(job.by.length ? { pluginEdits: job.by } : {}) }, false)
    if (animate) echo.classList.add('enter')
    nodes.push(echo)
  }
  const grouped = Boolean(groupFor(chat))
  const live = el('article', { class: `msg assistant streaming${animate ? ' enter' : ''}${grouped ? ' grouped' : ''}` }, [
    el('div', { class: 'msg-head' }, [grouped ? null : speakerFace(chat, 'assistant'), grouped ? null : el('span', { class: 'name', text: chat.names.char }), el('span', { class: 'live-note', text: job.note }), el('span', { class: 'live-dots', 'aria-hidden': 'true' }, [el('i'), el('i'), el('i')]), el('span', { class: 'live-time', title: t`从发出到现在：出第一个字之前是等待，之后是在写`, text: waitText(job) })]),
    // What the player's action came to stays in sight while the story is written on from it.
    job.outcome ? el('div', { class: `roll-record ${job.outcome.tier}`, text: job.outcome.text }) : null,
    job.reasoning ? reasoningFold(job.reasoning, { thinking: !job.text }) : null,
    job.toolSteps?.length ? stepList(job.toolSteps, { live: true }) : null,
    // As far as 出字效果 has shown it: drawn again (switching back), the reply does not jump ahead.
    el('div', { class: 'msg-body', html: job.text ? liveHtml(chat, job.reveal ? job.reveal.text() : job.text) : '' }),
  ])
  if (job.kind === 'turn') showTail(live, job)
  nodes.push(live)
  return nodes
}

/** Opened a chat the server is still writing (started from an earlier page or another device): wait for it. */
function followServerTurn(view, tags = view.runningTags, notice = null) {
  if (!view.running || ui.busy.has(view.id)) return
  if (notice) notice.following = true
  // This turn's thinking tags (the server's, or the dropped connection's start): what of it is drawn folds by them.
  ui.busy.set(view.id, { kind: 'server', text: '', reasoningTags: Array.isArray(tags) ? tags : [], note: t`正在生成（另一个页面或设备发起的，写完会自动显示）` })
  lookAtChat()
  const poll = async () => {
    const fresh = await api(`/api/chats/${view.id}`).catch(() => null)
    if (fresh?.running) return setTimeout(poll, 2000)
    ui.busy.delete(view.id)
    try {
      if (ui.chat?.id === view.id && fresh) setChat(fresh)
      else renderChats()
    } finally {
      notice?.end()
      lookAtChat()
    }
  }
  setTimeout(poll, 2000)
}

// ─── Changes made elsewhere ────────────────────────────────────────────
// The server says on the presence stream which chat or card was saved, by this page or another (a phone on the
// local network playing the same story): the list and the open chat are read again, a moment later, and redrawn
// only when they did change. Not while this page is writing, editing a message or showing a dialog: then later.
const changes = { cards: false, chats: false, chat: false, activity: false, timer: 0 }
// key → the times of its changes.
const libraryKeys = new Map()
let libraryTimer = 0

function noteChange(change) {
  if (change.kind === 'memorySetting') {
    if (ui.settings?.memory) ui.settings.memory.enabled = change.enabled
    if (memoryUi.view?.settings) memoryUi.view.settings.enabled = change.enabled
    if ($('memory-dialog').open) renderMemory()
    renderMemoryPill()
    if (ui.chat) noticeFrames({ chatId: ui.chat.id, nodeId: null, revision: null, eventId: `memory-toggle-${Date.now()}-${Number(change.enabled)}`, kind: 'memory' })
    return
  }
  // 直连对话's tools: something waits for a yes, or no longer does.
  if (change.kind === 'tools') {
    if (change.id === ui.chat?.id) toolsUi?.then(tools => tools.load()).catch(() => {})
    return
  }
  // A preset, a lorebook, a persona changed by a script or taken back, here or on another page (server/changes.mjs).
  if (change.kind === 'library') {
    libraryKeys.set(change.key, [...libraryKeys.get(change.key) ?? [], change.at])
    // At once, a reply being written or not: a click there saves the whole list it shows.
    regexUi.changedElsewhere([change.key])
    clearTimeout(libraryTimer)
    libraryTimer = setTimeout(applyLibrary, 300)
    return
  }
  // The global scripts switched, imported, taken out or allowed somewhere else: this page's frames and buttons follow.
  if (change.kind === 'global-scripts') {
    api('/api/global-scripts').then(globalScriptsChanged).catch(() => {})
    return
  }
  // Which plugins from the workshop wrote into chats changed (here or on another device): read it again, and the open
  // chat drawn with it (第十次复核 Y1).
  if (change.kind === 'pluginWriters') {
    reloadWriters()
    return
  }
  if (change.deleted && navigation.pending && (
    (change.kind === 'card' && change.id === navigation.pending.cardId) ||
    (change.kind === 'chat' && change.id === navigation.pending.chatId)
  )) cancelNavigation()
  if (change.kind === 'card') changes.cards = true
  if (change.kind === 'chat' && (!change.cardId || change.cardId !== ui.cardId)) changes.activity = true
  if (change.kind === 'chat' && (!change.cardId || change.cardId === ui.cardId)) changes.chats = true
  if (change.kind === 'chat' && change.id === ui.chat?.id) changes.chat = true
  clearTimeout(changes.timer)
  changes.timer = setTimeout(applyChanges, 700)
}

/** What changed of the presets, lorebooks, personas: read again. It may draw the chat again, so it waits as applyChanges does. */
function applyLibrary() {
  if (document.querySelector('#transcript .msg.editing') || (ui.chat && ui.busy.has(ui.chat.id)) || frameGenerations.size || frameFetches.size) {
    libraryTimer = setTimeout(applyLibrary, 3000)
    return
  }
  const keys = [...libraryKeys.keys()]
  const times = [...libraryKeys.values()].flat()
  libraryKeys.clear()
  const told = times.every(at => followedChanges.has(at))
  for (const at of times) followedChanges.delete(at)
  libraryChanged(keys, { told }).catch(() => {})
}

/** Everything this page shows, read again: after a while away (the page hidden, the stream cut). */
function noteAllChanged() {
  // What changed meanwhile may be who wrote too (第十一次复核 Z4).
  reloadWriters()
  noteChange({ kind: 'card' })
  if (ui.chat) noteChange({ kind: 'chat', id: ui.chat.id })
}

async function applyChanges() {
  const chat = ui.chat
  // Nor while a card's frame is calling the model or an address: drawn again, the frame would go, and its call with it
  // (watchCallFrames). A frame that saves the chat as it goes (its world book) then has the model write was cut off this way.
  const waiting = document.hidden || document.querySelector('dialog[open], #transcript .msg.editing') || (chat && ui.busy.has(chat.id)) || frameGenerations.size || frameFetches.size
  if (waiting) {
    // Hidden: looked at again when it shows (visibilitychange); otherwise in a little while.
    if (!document.hidden) changes.timer = setTimeout(applyChanges, 3000)
    return
  }
  const { cards, chats, activity } = changes
  const open = changes.chat
  Object.assign(changes, { cards: false, chats: false, chat: false, activity: false })
  if (activity) activityStale = true
  try {
    if (cards) await refreshCards()
    if (chats || cards) await refreshChats()
    if (activityStale && cardSort === 'recent') void refreshActivity()
    if (!open || !chat || ui.chat !== chat) return
    const view = await api(`/api/chats/${chat.id}`).catch(() => null)
    if (!view || ui.chat !== chat || ui.busy.has(chat.id)) return
    // The record it brings counts even when the chat itself did not change (第十一次复核 Z4).
    const writersBefore = writersKey()
    if (view.pluginWriters) takeWriters(view.pluginWriters, view.pluginWritersStamp)
    if (writersKey() !== writersBefore) renderChat()
    if (view.updatedAt === chat.updatedAt && !view.running && Boolean(view.tidying) === Boolean(chat.tidying) && view.memoryError === chat.memoryError) return
    // Where the reader is stays put, unless the story went on (a new turn shows at the bottom).
    const back = rememberPlace()
    const sameTip = view.path.at(-1)?.id === chat.path.at(-1)?.id
    followServerTurn(view)
    setChat(view)
    if (sameTip) back()
  } catch {}
}

/** A small portrait before the speaker's name: the card's avatar for the character, your initial for you. */
function speakerFace(chat, role) {
  // A one-character name (the default 你) would just be repeated.
  if (role === 'user') return [...(chat.names.user ?? '')].length > 1 ? el('span', { class: 'face user', 'aria-hidden': 'true', text: [...chat.names.user][0] }) : null
  const card = ui.cards.find(c => c.id === chat.cardId)
  if (card?.hasAvatar) return el('img', { class: 'face', src: avatarThumb(card), alt: '', decoding: 'async' })
  return el('span', { class: 'face', 'aria-hidden': 'true', text: (chat.names.char || '?').slice(0, 1) })
}

// ─── 复制: a message's text without the name and buttons ─────────────────
// Selecting a long reply on a phone runs on past the transcript (the scroller jumps); this copies it whole, or a part.

/**
 * Copies through the clipboard API, or (a phone on the local network: not a secure page) the old way. Called in the tap
 * itself: iOS and Safari refuse a write that comes later. `text` may be a promise (a reply's parts are read as promises):
 * the write starts at once with the text to follow (a ClipboardItem of a promise, which they allow); where that is
 * refused, the text is written once it is there (others allow a few seconds after the tap).
 */
async function copyText(text) {
  let copied = false
  if (typeof text !== 'string' && window.ClipboardItem && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': Promise.resolve(text).then(value => new Blob([value], { type: 'text/plain' })) })])
      copied = true
    } catch {}
  }
  if (!copied) {
    const value = String(await text)
    try {
      await navigator.clipboard.writeText(value)
      copied = true
    } catch {
      const area = (document.querySelector('dialog.sync[open]') ?? document.body).appendChild(el('textarea', { readonly: true, style: 'position: fixed; top: 0; opacity: 0; pointer-events: none; font-size: 16px' }))
      area.value = value
      area.select()
      // iOS selects nothing with select() alone.
      area.setSelectionRange(0, value.length)
      try {
        copied = document.execCommand('copy')
      } catch {}
      area.remove()
    }
  }
  toast(copied ? t`已复制` : t`复制失败，请长按文字选择`)
}

// Without the pictures standing in it (media.js placePictures): their buttons have words.
function shownText(element) {
  const pictures = [...element.querySelectorAll('.reply-images:not([hidden])')]
  for (const box of pictures) box.hidden = true
  // 群聊显示: a bubble read as 名字：台词.
  const text = readingBubbles(element, () => element.innerText.trim())
  for (const box of pictures) box.hidden = false
  return text
}

/** A reply's parts as it shows them, in order: the time box, the story, the card's frames, the status bar, the options. */
function replyParts(article, choices) {
  const parts = []
  for (const child of article.children) {
    // Line by line, without the bar's own buttons (收起).
    if (child.classList.contains('time-box') || child.classList.contains('status-bar')) parts.push({ kind: 'status', text: async () => readableText(child) })
    if (child.classList.contains('msg-body')) {
      for (const part of child.children) {
        if (part.classList.contains('card-frame')) parts.push({ kind: 'status', text: () => frameText(part) })
        else if (part.classList.contains('frame-slot')) parts.push({ kind: 'status', text: async () => slotText(part) })
        // A ``` block: where many cards that write their status into the story put it.
        else if (part.matches('pre.code')) parts.push({ kind: 'status', text: async () => shownText(part) })
        else if (!part.classList.contains('muted')) parts.push({ kind: 'story', text: async () => shownText(part) })
      }
    }
  }
  if (choices.length) parts.push({ kind: 'choices', text: async () => choices.map((choice, i) => `${choiceLetter(i)}. ${choice}`).join('\n') })
  return parts
}

/** A message's parts for 复制 and 导出文本: a reply's as replyParts sorts them, a player's message whole as its story. */
function messageParts(article, node, choices) {
  return node.role !== 'user' ? replyParts(article, choices) : [{ kind: 'story', text: async () => shownText(article.querySelector('.msg-body')) }]
}

/** A message's text by kind of part (messageParts), `kind` null for all of it. */
async function partsText(parts, kind) {
  const texts = await Promise.all(parts.filter(part => !kind || part.kind === kind).map(part => part.text()))
  return texts.filter(Boolean).join('\n\n')
}

/** 复制 under a message: the whole of the player's, the story of a reply (all of it where there is no story apart). The icon ticks. */
async function copyMessage(button, node, choices) {
  const parts = messageParts(button.closest('.msg'), node, choices)
  await copyText(partsText(parts, node.role !== 'user' && parts.some(part => part.kind === 'story') ? 'story' : null).then(text => text || node.text))
  const icon = button.querySelector('.act-icon')
  if (!icon) return
  icon.innerHTML = ACTION_ICONS.done
  button.classList.add('on')
  setTimeout(() => {
    icon.innerHTML = ACTION_ICONS.copy
    button.classList.remove('on')
  }, 1300)
}

/**
 * 复制… under a reply: all of it, or only its story, status or options. Status is what the page can tell apart (the time
 * box, the status bar, a card's panels, ``` blocks); one a card writes as plain story lines stays in the story, and the
 * menu says so.
 */
function copyMenu(anchor, article, node, choices) {
  const parts = messageParts(article, node, choices)
  // `now`: in the tap, not after the phone's sheet has gone (copyText).
  const copy = kind => () => copyText(partsText(parts, kind).then(text => text || node.text))
  const kinds = new Set(parts.map(part => part.kind))
  const entries = [{ label: t`全部`, now: true, onClick: copy(null) }]
  if (kinds.has('story') && kinds.size > 1) entries.push({ label: t`仅正文`, now: true, onClick: copy('story') })
  if (kinds.has('status')) entries.push({ label: t`仅状态`, hint: t`时间地点、状态栏、角色卡画的面板和代码块`, now: true, onClick: copy('status') })
  if (kinds.has('choices')) entries.push({ label: t`仅选项`, now: true, onClick: copy('choices') })
  const input = $('input').value.trim()
  if (input) entries.push('-', { label: t`输入框里的内容`, now: true, onClick: () => copyText(input) })
  const note = kinds.has('status') ? [] : ['-', { header: t`没认出状态栏：写在正文里的状态分不出来，要的话复制「全部」` }]
  popMenu(anchor, [{ header: t`复制` }, ...entries, ...note], { sheet: true, left: true })
}

/** An icon button of a message's bar. `label` names it (and shows, with `text`); the title says more where there is more to say. */
function actButton(icon, label, onclick, { text = false, cls = '', title = label, ...attrs } = {}) {
  return el('button', { type: 'button', class: `act${cls ? ` ${cls}` : ''}`, title, 'aria-label': label, onclick, ...attrs }, [
    el('span', { class: 'act-icon', html: ACTION_ICONS[icon] }),
    text ? el('span', { class: 'act-text', text: label }) : null,
  ])
}

// Bars not made yet: a message out of view (hundreds of them in a long chat) gets its buttons as it comes near the screen,
// with its frames. Nothing moves: a bar has its height, or stands out of the flow, without them.
const barsToMake = new WeakMap() // .msg-tools → () => its children

function messageBar(build, later) {
  const bar = el('div', { class: 'msg-tools' })
  if (later) barsToMake.set(bar, build)
  else bar.append(...build())
  return bar
}

function fillBar(article) {
  const bar = article.querySelector(':scope > .msg-tools')
  const build = bar && barsToMake.get(bar)
  if (!build) return
  barsToMake.delete(bar)
  bar.append(...build())
}

/** What there is to know of a message, put away behind one word at the end of its bar: [{ text, detail, warn }]. */
function factsButton(facts) {
  if (!facts.length) return null
  const first = facts.find(fact => fact.warn) ?? facts[0]
  const entries = facts.flatMap(fact => [{ header: fact.text }, ...String(fact.detail ?? '').split('\n').filter(Boolean).map(line => ({ line }))])
  const text = facts.length > 1 ? `${first.text} +${facts.length - 1}` : first.text
  return el('button', { type: 'button', class: `msg-facts${first.warn ? ' warn' : ''}`, title: facts.map(fact => [fact.text, fact.detail].filter(Boolean).join('\n')).join('\n\n'), 'aria-haspopup': 'menu', onclick: event => popMenu(event.currentTarget, entries, { sheet: true }) }, [el('span', { class: 'act-icon', html: ACTION_ICONS.facts }), el('span', { class: 'msg-facts-text', text })])
}

/** What the latest reply needs a hand with, each with the button that does it: [{ text, detail, quiet, icon, act: { label, onClick, attrs } }]. */
function fixRows(rows) {
  if (!rows.length) return null
  return el('div', { class: `msg-fixes${rows.every(row => row.quiet) ? ' calm' : ''}`, role: 'group' }, rows.map(row => {
    const detail = row.detail ? el('small', { text: row.detail, title: t`点一下看全文`, onclick: event => event.currentTarget.classList.toggle('open') }) : null
    return el('div', { class: `fix-row${row.quiet ? ' quiet' : ''}` }, [
      el('span', { class: 'act-icon', html: ACTION_ICONS[row.icon ?? (row.quiet ? 'facts' : 'warn')] }),
      el('span', { class: 'fix-text' }, [el('span', { text: row.text.replace(/^⚠\s*/, '') }), detail]),
      row.act ? el('button', { type: 'button', class: 'btn small', text: row.act.label, ...(row.act.attrs ?? {}), onclick: row.act.onClick }) : null,
    ])
  }))
}

/** Who says a message: the player's persona or the card. The default persona name is the Chinese 你 (for the model); an English page says You. */
function speakerName(chat, node) {
  return node.role === 'user' ? (chat.names.user === zh`你` ? t`你` : chat.names.user) : chat.names.char
}

/** What 「⚠ 写到输出上限，被截断」 says: where the reply stopped, whose limit that was, and what to do. */
function capTitle(node) {
  const { tokens = 0, from = '' } = node.cap ?? {}
  const told = [
    tokens ? t`模型写到了单次输出的上限（${fmt(tokens)} token，思考也算在里面），回复后半段没写出来，常见的是变量更新、行动选项这些放在最后的块。` : t`模型写到了单次输出的上限（思考也算在里面），回复后半段没写出来，常见的是变量更新、行动选项这些放在最后的块。`,
    node.more ? t`程序已经自动接着写了 ${node.more} 次，还是没写完。` : '',
    from === 'provider' ? t`这个上限是供应商「高级」里填的「最大输出 token」，可以填大一点。`
      : from === 'model' ? t`这是模型或中转站自己的上限，调大没有用：换一个单次能写更多的模型，或者把思考调低、正文写短些。`
        : from === 'default' ? t`没有填过上限，用的是默认值。在「模型供应商」这个供应商的「高级」里可以填「最大输出 token」（比如 32000）。`
          : t`上限取预设的「最大回复长度」；供应商「高级」里填了「最大输出 token」时以那个为准。`,
    t`先点「继续生成」让它从断开的地方接着写完；调大上限还在同样的地方断，就是模型或中转站自己压低了。`,
  ]
  return told.filter(Boolean).join('\n')
}

/**
 * `pass` and `index`: a whole chat drawn in one go (drawMessages) hands in what it read once (drawingPass) and the
 * message's place in the path; one message drawn on its own looks them up itself. Neither is kept by what is drawn.
 */
function renderNode(chat, node, isLastAssistant, depth = 0, pass = null, index = null) {
  const isUser = node.role === 'user'
  const name = speakerName(chat, node)
  const { shown, raw, time, choices, checks, fights, cardStatus } = replyDisplay(chat, node, isLastAssistant, depth, pass)
  const latest = !isUser && isLastAssistant
  const pending = node.id === 'pending-user'
  const whole = node.id !== 'root' && !pending && !node.compaction // a round's own message, not the opening or a compaction
  const own = whole && !node.auto
  // With the player's message deleted there is nothing to write it from again. A book's chapters (读小说) are read, not written.
  const again = latest && node.id !== 'root' && !chat.book && chat.path.some(other => other.id === node.parent)
  const at = index ?? chat.path.findIndex(n => n.id === node.id)
  const lastCompaction = pass ? pass.lastCompaction : chat.path.findLastIndex(n => n.compaction)
  const articleOf = event => event.currentTarget.closest('.msg')
  const article = () => document.querySelector(`#transcript .msg[data-id="${CSS.escape(node.id)}"]`)

  // ── What there is to say of it: what needs a hand, on the latest reply, with its button; the rest behind 「状态 4 项」.
  const facts = []
  const fixes = []
  const onward = again ? { label: t`继续生成`, attrs: busyOff(), onClick: () => continueReply(node.id) } : null
  const say = (text, detail = '', { act = null, warn = false, quiet = !warn, icon } = {}) =>
    (latest && (act || warn) ? fixes.push({ text, detail, quiet, icon, act }) : facts.push({ text, detail, warn }))
  if (!isUser && node.stateChanges?.length) {
    const changes = node.stateChanges
    const inline = changes.join(t`、`)
    facts.push({ text: changes.length <= 3 && inline.length <= 24 ? t`状态：${inline}` : t`状态更新 ${changes.length} 项`, detail: changes.join('\n') })
  }
  if (isUser && node.injected?.length) facts.push({ text: t`世界书 ${node.injected.length} 条`, detail: [t`本轮注入的世界书`, ...node.injected].join('\n') })
  if (!isUser && node.globalWriteFailed) say(t`全局变量未保存`, saveWarningText(), { warn: true })
  const endedBy = isUser ? null : upstreamEnd(node)
  if (endedBy) say(endedBy.chip, endedBy.why, { act: onward, warn: true })
  else if (!isUser && node.truncated === 'stopped') say(t`已停止，没写完`, t`你在这里停止了生成，写好的部分留下了。想要完整的一版可以重新生成。`, { act: onward })
  else if (!isUser && node.truncated === 'broken') say(t`⚠ 上游中断，没写完`, t`回复写到中途被上游断开了（连接被对方服务器、代理或网络切断，或者对方返回了错误），写好的部分留下了。可以重新生成。具体原因在 设置 → 更多 → 错误日志。`, { act: onward, warn: true })
  else if (!isUser && node.truncated === 'paused') say(t`⚠ 联网搜索中途停了，没写完`, t`联网搜索时模型中途暂停了（搜了很多次的时候会这样），这条回复没写完。可以重新生成。`, { act: onward, warn: true })
  else if (!isUser && node.truncated) say(t`⚠ 写到输出上限，被截断`, capTitle(node), { act: onward, warn: true })
  else if (!isUser && node.more) facts.push({ text: t`自动续写 ${node.more} 次`, detail: t`模型写到了单次输出的上限，程序从断开的地方自动接着写了 ${node.more} 次，拼成了这一条。常这样的话，在「模型供应商」这个供应商的「高级」里把「最大输出 token」填大，一次写完更省。不想自动接着写，在「设置 → 世界书与状态」里关。` })
  // A reply stopped at a roll has its update and choices still to come, in the turn that settles it.
  const closed = latest && node.id !== 'root' && !node.compaction && !node.gate && !chat.book
  if (closed && missingUpdate(chat, node)) {
    const filling = ui.busy.get(chat.id)?.kind === 'fill'
    say(node.updateUnread ? t`⚠ 变量更新读不出来` : t`⚠ 这轮没写变量更新`, node.updateUnread ? t`这一轮模型写了变量更新块，但格式坏得一条也读不出来，状态没跟着剧情变。「补写变量」让模型重写这一块，正文不动。` : t`这张卡每轮结尾要写 <UpdateVariable> 变量更新块，这一轮模型没写，状态不会跟着剧情变。「补写变量」让模型只补这一块，正文不动。`, {
      warn: true,
      act: { label: filling ? t`补写中…` : t`补写变量`, attrs: busyOff(), onClick: () => fillUpdate(node.id) },
    })
  }
  // 这轮变量没更新上 (server/turn-vars.mjs): each thing wrong, one line; 修好 has the model write the update again.
  const issues = isUser ? [] : node.varIssues ?? []
  const fixingVars = ui.busy.get(chat.id)?.kind === 'fixVars'
  if (issues.length) {
    say(t`⚠ 这轮有 ${issues.length} 处变量没更新上`, issues.map(varIssueLine).join('\n'), {
      warn: true,
      act: { label: fixingVars ? t`修复中…` : t`修好`, attrs: { ...busyOff(fixingVars), title: t`让模型照着卡的规则重写这一轮的变量更新，正文不动。修完能撤销` }, onClick: () => fixVars(node.id) },
    })
  } else if (latest && node.schemaProblem) say(t`⚠ 变量规则这轮没生效`, `${t`这一轮的变量不符合卡的变量规则，所以规则这轮整个没生效：数值范围、默认值和清理都没做，变量先按模型写的留着。不改掉的话下一轮还会这样。可以重新生成这一轮，或者在状态面板里改掉下面这些字段。`}\n\n${node.schemaProblem}`, { warn: true })
  if (latest && node.varFix?.undo) {
    const { count, changed } = node.varFix
    const lines = changed.map(item => t`${item.path}：${item.from || t`（没有）`} → ${item.to || t`（去掉了）`}`)
    if (count > changed.length) lines.push(t`还有 ${count - changed.length} 项`)
    // 已修好 only when nothing is left wrong; else what the rewrite did.
    const said = !count ? t`已重写这轮的变量更新，变量没有变化` : issues.length ? t`已重写这轮的变量更新，${count} 项变了` : t`已修好这轮变量，${count} 项变了`
    say(said, lines.join('\n'), {
      icon: 'facts',
      act: { label: t`撤销`, attrs: { ...busyOff(fixingVars), title: t`换回修之前的变量更新和变量` }, onClick: () => undoFix(node.id) },
    })
  }
  const rewrite = closed && chat.asksChoices ? choicesRewrite(chat, node, raw, choices) : null
  if (rewrite?.missing) say(t`⚠ 这轮没写选项`, t`模型这一轮没有在结尾写行动选项。「补写选项」让模型只写这四项，正文不动。`, { warn: true, act: rewrite })
  if (node.templateErrors?.length) say(t`⚠ ${node.templateErrors.length} 条 EJS 模板出错`, node.templateErrors.join('\n'), { warn: true })
  // 长期记忆: the 记忆簿 entries this round's message brought back (a line of their own, below); the tidy after the latest reply.
  const recalled = !isUser ? chat.path[at - 1]?.recalled : null
  if (latest && chat.tidying) say(t`整理记忆中…`, '', { act: { label: t`停止整理`, onClick: () => cancelTidy() } })
  else if (latest && chat.memoryFull) say(t`记忆簿已满，这次有 ${chat.memoryFull} 条没记`, '', { warn: true })
  else if (latest && chat.memoryError) say(t`⚠ 整理记忆没成功`, chat.memoryError, { warn: true, act: { label: t`查看`, onClick: () => openMemory() } })
  // 隐藏这一轮: replies after the last compaction (the model reads the ones before only as its archive).
  const hideable = !isUser && whole && at > lastCompaction
  // The round's first floor: the player's line, or the reply when it has none before it.
  const roundStart = messageRoundStart(chat.path, at)
  if (!isUser && node.hidden) {
    say(t`已隐藏：不发给模型`, t`这一轮（你的输入和这条回复）不发给模型，只留在对话里`, {
      icon: 'hide',
      act: hideable ? { label: t`取消隐藏`, attrs: busyOff(), onClick: () => hideRound(node.id, false) } : null,
    })
  }
  if (!isUser && node.historyTrim?.removedChars > 0) facts.push({ text: t`上下文精简 ${fmt(node.historyTrim.removedChars)} 字`, detail: t`按角色卡的「仅发送」正则，这条回复在之后的上下文里去掉了这些内容（比如变量更新块），显示不受影响` })
  if (node.picturesLeft) facts.push({ text: t`有 ${node.picturesLeft} 张图没发给模型`, detail: t`写这条回复的模型看不了图片，或者图片的文件不在这台设备上。前面消息里的图换成了一句说明，文字照常发。` })
  if (node.edited) facts.push({ text: t`已修改`, detail: t`${new Date(node.edited.at).toLocaleString(locale)} 改过${node.edited.count > 1 ? t` ${node.edited.count} 次` : ''}` })

  // ── What can be done with it: the usual on a row of icons, the rest behind ⋯ (a phone's sheet has the usual as tiles).
  // An article can be reused for hundreds of turns. Its listeners and deferred
  // frames must not retain the whole path at the time the article was built.
  // Even when this floor's text didn't change, its neighbours and depth can.
  const { id: chatId, cardId } = chat
  const currentFloor = action => {
    const view = ui.chat
    if (view?.id !== chatId || view.cardId !== cardId) return
    const i = view.path.findIndex(item => item.id === node.id)
    if (i >= 0) return action(view, view.path[i], i)
  }
  const editThis = box => currentFloor((view, floor) => openEditor(view, floor, box))
  const resendThis = guard(async () => {
    // A message a plugin wrote goes back as its (第十二次复核 AA4).
    putDraft(node.text, { by: floorWriters(node), focus: false })
    branchFrom(node.parent, t`编辑重发：将作为这一轮的新版本`)
    chatPictures.bring(chatId, node)
    // 直连对话: the message's files come back with it, to send again or take off.
    if (node.files) {
      const { files } = await api(`/api/chats/${chatId}/messages/${node.id}/files`)
      currentFloor(() => {
        ui.directFiles = files
        renderDirectFiles()
      })
    }
  })
  const branchHere = () => branchFrom(node.id, t`从「${node.text.slice(0, 16)}…」之后分支`)
  const entries = {
    resend: isUser && !node.auto && !pending && { icon: 'resend', label: t`编辑重发`, sub: t`改了再发一次，作为这一轮的新版本`, busy: true, onClick: resendThis },
    edit: own && { icon: 'edit', label: t`修改`, sub: t`直接改原文，不重新生成`, busy: true, onClick: () => editThis(article()) },
    // `now`: in the tap, as 复制…'s entries (iOS 26 refuses a clipboard write once the sheet has slid away).
    copy: !pending && { icon: 'copy', label: t`复制`, now: true, onClick: () => { const button = article()?.querySelector('.act.copy'); if (button) copyMessage(button, node, choices) } },
    copyPart: !isUser && { icon: 'copy', label: t`复制…`, sub: t`全部，或只要正文、状态、选项`, onClick: () => { const box = article(); if (box) copyMenu(box.querySelector('.msg-more') ?? box, box, node, choices) } },
    onward: again && { icon: 'onward', label: t`继续生成`, sub: t`从停下的地方接着写，成为新的一版`, hint: t`从这条回复停下的地方接着写（写到上限被截断、你停止了、或中途断开时用）。写完是这条回复的新版本，原来那版在 ‹ › 里还能翻到`, busy: true, onClick: () => continueReply(node.id) },
    branch: !isUser && !isLastAssistant && !pending && { icon: 'branch', label: t`从这里分支`, sub: t`就在这段对话里另写一条线`, busy: true, onClick: branchHere },
    fork: !isUser && (node.id !== 'root' || node.compaction) && { icon: 'fork', label: t`分支到新对话`, sub: t`带上到这里的剧情开一个新对话`, hint: t`开一个新对话，只带上到这一条为止的剧情（之后的对话和其他版本都不带），原对话不变`, busy: true, onClick: () => forkChat(node.id) },
    back: !isUser && !isLastAssistant && !pending && { icon: 'back', label: t`回滚到这里`, sub: t`收起之后的对话，随时能恢复`, hint: t`收起之后的对话，状态也回到这一轮；随时可以恢复`, busy: true, onClick: () => rollbackTo(node.id) },
    checkVars: latest && closed && !issues.length && hasUpdate(chat, node) && { icon: 'facts', label: t`核对这轮变量`, sub: t`变量和剧情对不上时，让模型重写这一轮的变量更新`, hint: t`让模型对照这条回复的剧情，重写这一轮的变量更新：漏了的补上，写错的改掉。正文不动，修完能撤销`, busy: true, onClick: () => fixVars(node.id) },
    floor: !isUser && !isLastAssistant && !pending && Object.keys(node.state ?? {}).length > 0 && { icon: 'facts', label: t`这一轮的状态`, sub: t`看这条回复写完时的变量，只看不改`, onClick: () => currentFloor(showFloorState) },
    hide: hideable && {
      icon: node.hidden ? 'show' : 'hide',
      label: node.hidden ? t`取消隐藏` : t`隐藏这一轮`,
      sub: node.hidden ? t`这一轮重新发给模型` : t`留在对话里，不再发给模型`,
      hint: node.hidden ? '' : t`这一轮（你的输入和这条回复）留在对话里，但之后不再发给模型，比如一直触发模型内容审查的一轮。变量不会回退；隐藏中间的回合，下一轮会重新写一次缓存。重新生成这条回复后，新版本照常发送`,
      busy: true,
      onClick: () => hideRound(node.id, !node.hidden),
    },
    // 隐藏楼层 on everything before this round (its player's line and reply stay): the window, to see it first.
    hideBefore: !pending && roundStart >= 2 && {
      icon: 'hide',
      label: t`隐藏这之前的…`,
      sub: t`开场白之后到这一轮之前，都不再发给模型`,
      busy: true,
      onClick: () => currentFloor((view, _floor, i) => {
        const first = messageRoundStart(view.path, i)
        return openHideFloors({ mode: 'keep', keep: view.path.length - first })
      }),
    },
    export: latest && (node.id !== 'root' || node.compaction) && { icon: 'save', label: t`导出存档`, sub: t`存成文件，以后或换新版卡接着写`, hint: t`把剧情存档、最近几轮原文和变量存成文件，可以在新对话或新版本的角色卡里接着写`, busy: true, onClick: () => exportStory(node) },
    remove: own && { icon: 'remove', label: t`删除这一条`, sub: t`模型之后不再看到它，变量不回退`, danger: true, busy: true, onClick: () => deleteMessage(node.id) },
  }
  // What plugins and the card put in this menu (web/frame-ui.js), and what a press tells them.
  const role = isUser ? 'user' : 'assistant'
  const pluginEntries = text => frameUi.entries('message', () => currentFloor((_view, floor, i) => ({ messageId: i, nodeId: floor.id, role, text })), role)
  const groups = (...lists) => lists.map(list => list.filter(Boolean)).filter(list => list.some(entry => !entry.header)).flat()
  const openMore = event => {
    const current = ui.chat
    if (current?.id !== chatId || current.cardId !== cardId) return
    const button = event.currentTarget
    const picked = selectedIn(article())
    const touch = FINGER.matches
    const pictures = isUser || pending ? [] : mediaUi.menuFor(node)
    const { draw, library, pick, wear, read } = Object.fromEntries(pictures.map(entry => [entry.id, entry]))
    // 换画风 (plans/37): a card with a few styles (frame-info says which), from the newest message on.
    const artStyle = latest && !isUser && !pending && hasArtStyles(current) && { icon: 'picture', label: t`换画风…`, sub: t`整张卡或某个人用哪种画风，从这里起生效`, onClick: () => currentFloor(view => openArtStyleOf(view)) }
    const factLines = touch && facts.length ? [{ icon: 'facts', label: t`这一轮的情况`, sub: facts.map(fact => fact.text).join(t`、`), onClick: () => popMenu(button, facts.flatMap(fact => [{ header: fact.text }, ...String(fact.detail ?? '').split('\n').filter(Boolean).map(line => ({ line }))]), { sheet: true }) }] : []
    const tiles = (isUser ? [entries.resend, entries.copy, entries.edit] : latest ? [entries.edit, entries.copyPart, draw, entries.onward] : [entries.copy, entries.edit, draw, read]).filter(Boolean).map(entry => ({ ...entry, sub: '' }))
    const shownAs = touch ? tiles.map(tile => tile.icon + tile.label) : []
    const left = entry => entry && !shownAs.includes(entry.icon + entry.label)
    const list = groups(
      [!isUser && left(entries.copyPart) && entries.copyPart, isUser && entries.edit && left(entries.edit) && entries.edit],
      // Beside 配图 its arrow has them, but not for a finger.
      touch ? [{ header: t`画面` }, left(library) && library, left(pick) && pick, latest && wear, artStyle] : [artStyle],
      [{ header: t`故事` }, left(entries.onward) && entries.onward, touch && left(entries.branch) && entries.branch, entries.fork, entries.back, entries.checkVars, entries.floor, entries.hide, entries.hideBefore, entries.export, ...factLines],
      pending ? [] : pluginEntries(picked),
      pending ? [] : extensionsUi?.entries('message', () => currentFloor((_view, floor, i) => ({ nodeId: floor.id, messageId: i, role, text: floor.text ?? '', picked, element: article() }))) ?? [],
    )
    popMenu(button, entries.remove ? [...list, ...(list.length ? ['-'] : []), entries.remove] : list, { sheet: true, tiles, left: !isUser || !touch })
  }
  const hasMore = !pending && (Object.entries(entries).some(([key, entry]) => entry && !(key === 'copy' || key === 'branch' || (isUser && key === 'resend'))) || !isUser || extensionsUi?.entries('message').length)
  const buildTools = () => [
    node.siblingCount > 1
      ? el('span', { class: 'pager' }, [
          actButton('left', t`上一个版本`, () => selectNode(node.siblingIds[node.siblingIndex - 1]), busyOff(node.siblingIndex === 0)),
          el('span', { class: 'swipe', text: `${node.siblingIndex + 1} / ${node.siblingCount}` }),
          actButton('right', t`下一个版本`, () => selectNode(node.siblingIds[node.siblingIndex + 1]), busyOff(node.siblingIndex === node.siblingCount - 1)),
        ])
      : null,
    again ? actButton('redo', t`重新生成`, () => regenerate(node.parent), { text: true, cls: 'lead', ...busyOff() }) : null,
    entries.branch ? actButton('branch', t`从这里分支`, branchHere, { title: t`从这里分支：就在这段对话里另写一条线`, ...busyOff() }) : null,
    entries.resend ? actButton('resend', t`编辑重发`, resendThis, { ...busyOff() }) : null,
    actButton('copy', t`复制`, event => copyMessage(event.currentTarget, node, choices), { cls: 'copy', title: isUser ? t`复制这条消息的文字` : t`复制这条回复的正文；全部、状态或选项在「⋯」里` }),
    own && !isUser ? actButton('edit', t`修改`, event => editThis(articleOf(event)), { cls: 'edit', title: t`直接改这条消息的原文，模型之后看到的也是改过的；不重新生成`, ...busyOff() }) : null,
    isUser ? null : mediaUi.toolsFor(node),
    hasMore ? actButton('more', t`更多`, openMore, { cls: 'msg-more', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }) : null,
    el('span', { class: 'msg-gap' }),
    factsButton(facts),
  ].filter(Boolean)
  const bar = !isUser && isLastAssistant && !cardStatus ? statusFor(chat, node) : null
  const imported = node.compaction?.imported
  const recap = !isUser && node.compaction
    ? el('div', { class: 'compaction-note' }, [
        el('span', {
          text: imported
            ? t`从剧情存档接着写：「${imported.title || imported.card || t`导入的故事`}」前 ${node.compaction.turns} 轮 → ${fmt(node.compaction.chars)} 字存档，上面是存档里的最后一轮。`
            : node.compaction.kept
              ? t`已压缩上下文：只保留了最近两轮原文，之前的 ${node.compaction.kept} 轮没有写进存档（模型读不下全文）。可以在存档里补写要记住的内容。`
              : t`已压缩上下文：前 ${node.compaction.turns} 轮 → ${fmt(node.compaction.chars)} 字剧情存档，之后在新的上下文里接着写。` + asksLine(node.compaction.asks) + (node.compaction.memorySkipped ? t`这个位置后面还有别的分支，这次没写记忆` : ''),
        }),
        el('button', { type: 'button', class: 'btn small', text: node.compaction.editable ? t`查看 / 修改` : t`查看`, onclick: () => openRecap(node) }),
      ])
    : null
  const group = groupFor(chat)
  // 群聊显示: a reply with lines in it of which none could be told whose (no marks, no good guess) shows as a story.
  if (!isUser && group && node.id !== 'root' && !node.auto && (shown.match(/[「“『]/g)?.length ?? 0) >= 2 && !bubblesIn(shown, group)) {
    facts.push({ text: t`台词没画成气泡`, detail: t`这条回复没按群聊格式给台词标上说话人（【名字|表情】「台词」），也猜不出是谁说的，所以按普通正文显示。重新生成一般就好了。` })
  }
  const drawn = el('article', { class: `msg ${isUser ? 'user' : 'assistant'}${isLastAssistant ? ' latest' : ''}${node.hidden ? ' hidden-round' : ''}${group ? ' grouped' : ''}`, 'data-id': node.id }, [
    el('div', { class: 'msg-head' }, [
      // 群聊显示: a reply is everyone's, each line with its own face.
      group && !isUser ? null : speakerFace(chat, node.role),
      group && !isUser ? null : el('span', { class: 'name', text: name }),
      node.id === 'root' ? el('span', { text: imported ? t`剧情存档` : t`开场` }) : null,
      // Seen without hovering (the round's buttons show only then): this round is not sent.
      node.hidden && !isUser ? el('span', { class: 'chip hidden-tag', title: t`这一轮（你的输入和这条回复）不发给模型，只留在对话里`, text: t`已隐藏` }) : null,
    ]),
    time ? timeBox(el, time) : null,
    !isUser && node.reasoning && ui.settings?.showReasoning ? reasoningFold(node.reasoning) : null,
    !isUser && node.steps?.length ? stepList(node.steps, { run: node.fileRun, undone: node.fileUndone }) : null,
    chatPictures.row(chat, node),
    node.files ? el('div', { class: 'msg-files', text: t`附文件：${node.files.map(file => file.name).join(t`、`)}` }) : null,
    !pending ? cardHeldNotice(chat, node) : null,
    !isUser && !pending ? regexNotice(chat, node) : null,
    isUser && !pending ? regexNotice(chat, node, { own: true }) : null,
    // The message sent, while the reply is written: its pages wait with their scripts off (第十一次复核 Z1, Z5).
    pending && segments(shown).some(part => part.kind === 'html') ? regexNotice(chat, node) ?? el('div', { class: 'regex-notice muted small', text: t`等回复写完，这条消息里的界面才会运行脚本。` }) : null,
    // Pictures sent with no words: nothing under them, but where 修改 puts its box.
    node.auto ? null : isUser && !node.text?.trim() && (node.sending ?? node.pictures)?.length ? el('div', { class: 'msg-body' }) : withChoiceNotes(messageBody(shown, () => currentFloor(frameContextFor) ?? { scriptsOff: true, cardId, hosts: [] }, { answer: !isUser && chat.cardId === DIRECT_CARD, lazy: drawing.lazy && depth > EAGER_FRAMES, group: isUser ? null : group, reasoningTags: node.reasoningTags ?? [] }), choiceNoteOf(chat, { checks, fights })),
    node.check ? el('div', { class: `roll-record ${node.check.tier}`, text: rules.play?.rollLine(node.check) ?? node.text }) : null,
    node.battle ? el('div', { class: 'roll-record', text: rules.play?.battleLine(node.battle, rules.book) ?? node.text }) : null,
    isLastAssistant && !isUser ? sheetChanges(chat, node) : null,
    !isUser ? simFloorChanges(chat, node) : null,
    isUser ? null : mediaUi.gallery(chat, node),
    bar,
    choices.length ? withRewrite(choiceList(el, choices, { onFill: text => pickChoice(text, node), onSend: text => sendChoice(text, node), disabled: ui.generating, noteOf: choiceNoteOf(chat, { checks, fights }) }), rewrite) : null,
    isLastAssistant && !isUser && pendingGate(chat) ? gateCard(chat) : null,
    fixRows(fixes),
    pending ? null : messageBar(buildTools, drawing.lazy && depth > EAGER_FRAMES),
    recalled?.length ? recallLine(node.id, recalled) : null,
    !isUser && node.search ? searchSources(node.search) : null,
    !isUser && node.lookups?.length ? lookupList(node.lookups) : null,
    recap,
  ])
  if (!isUser) mediaUi.placePictures(drawn, node)
  if (!pending) frameUi.place(drawn, node.id)
  return drawn
}

/**
 * A reply as the transcript draws it, without what is done to a message there (its head, its row of buttons, its
 * notes): 看全文 in the visual novel (web/vn-page.js).
 */
function replyPage(chat, node) {
  const latest = chat.path.findLast(item => item.role === 'assistant')
  const article = renderNode(chat, node, node === latest, chat.path.length - 1 - chat.path.indexOf(node))
  // The one in the transcript answers to the message's id.
  article.removeAttribute('data-id')
  article.classList.remove('hidden-round')
  for (const part of [...article.children]) if (part.matches('.msg-head, .msg-tools, .msg-fixes, .msg-reasoning, .tool-steps, .recall-line, .compaction-note')) part.remove()
  return article
}

// When each reply's 想起 line first showed on this page: its entrance plays once. The transcript is drawn
// again often (a refresh right after opening, say), so a line drawn anew picks the entrance up where it was.
const recallShown = new Map()
const RECALL_ENTRANCE_S = 2.5

/** 想起 under a reply: the 记忆簿 entries its round brought back, surfacing one by one the first time; a click opens the book. */
function recallLine(nodeId, titles) {
  if (!recallShown.has(nodeId)) recallShown.set(nodeId, performance.now())
  const elapsed = (performance.now() - recallShown.get(nodeId)) / 1000
  const surfacing = elapsed < RECALL_ENTRANCE_S
  return el('button', { type: 'button', class: `recall-line${surfacing ? ' surfacing' : ''}`, style: surfacing ? `--t: ${(-elapsed).toFixed(2)}s` : undefined, title: t`长期记忆：这一轮从记忆簿里想起了这些，附在发给模型的消息里。点开记忆簿`, onclick: () => openMemory() }, [
    el('span', { class: 'recall-mark', 'aria-hidden': 'true', text: '✦' }),
    el('span', { class: 'recall-label', text: t`想起` }),
    ...titles.map((title, i) => el('span', { class: 'recall-item', style: `--i: ${i}`, text: title })),
  ])
}

/** What a reply shows (the transcript and the visual novel view): text after the card's regex, its time box, its choices. */
function replyDisplay(chat, node, isLastAssistant, depth = 0, pass = null) {
  const isUser = node.role === 'user'
  const scripts = pass ? pass.scripts : scriptsFor(chat)
  const cardStatus = usesStatusPlaceholder(scripts)
  const variables = { local: chat.frameVars ?? {}, global: ui.frameInfo?.chatId === chat.id ? ui.frameInfo.globalVars ?? {} : {} }
  const regexTiming = perf.start('regex')
  let shown = renderedDisplay(chat, node, displayOf(node, { scripts, names: chat.names, depth, withStatus: isLastAssistant && cardStatus, variables }))
  // Regex from the workshop (a 正则集 on the card, the chat's preset): the pages it built or changed run with their
  // scripts off. The pages the same reply shows without it are the trusted ones; any other is its (render.js htmlFrame).
  // Both passes drawn the same way (its templates too: 第四次复核 P4), the second without the workshop's regex.
  const sources = pass ? pass.sources() : workshopSources(chat, scripts)
  // A plugin from the workshop that wrote this message, or the variables a page may show: every page of the message is
  // held until it is trusted (专门复核 W1; which part came from it cannot be told apart).
  const wholly = sources.filter(source => (source.kind === 'plugin' || source.kind === 'unknown') && (source.vars || source.nodes?.has(node.id)))
  // The message a plugin is sending, not in the chat yet (第十次复核 Y3).
  if (node.id === 'pending-user') for (const by of node.pluginEdits ?? []) {
    const held = !wholly.some(source => source.key === by) && pluginHeld(chat, by)
    if (held) wholly.push({ ...held, vars: false, nodes: new Set([node.id]), regex: false })
  }
  if (wholly.length) {
    trustedFrames.set(node.id, new Set())
    const pages = segments(shown).some(part => part.kind === 'html')
    if (pages) frameBlame.set(node.id, wholly)
    else frameBlame.delete(node.id)
  } else if (sources.length) {
    const pagesOf = text => new Set(segments(text).filter(part => part.kind === 'html').map(part => part.body))
    const without = drop => pagesOf(renderedDisplay(chat, node, displayOf(node, { scripts: scriptsFor(chat, { drop: new Set(drop) }), names: chat.names, depth, withStatus: isLastAssistant && cardStatus, variables })))
    const trusted = without(sources.map(source => source.key))
    trustedFrames.set(node.id, trusted)
    // Which of them changed a page: one whose leaving out alone takes a changed page away (all of them when none does
    // alone: pieces of more than one).
    const changed = [...pagesOf(shown)].filter(body => !trusted.has(body))
    const blamed = !changed.length ? [] : sources.length === 1 ? sources : sources.filter(source => { const rest = without([source.key]); return changed.some(body => !rest.has(body)) })
    if (changed.length) frameBlame.set(node.id, blamed.length ? blamed : sources)
    else frameBlame.delete(node.id)
  } else {
    trustedFrames.delete(node.id)
    frameBlame.delete(node.id)
  }
  regexTiming()
  // The time box and choice buttons are shown too: the 屏蔽词 apply to them.
  const raw = blockShown(node.raw ?? node.text)
  let choices = !isUser && isLastAssistant ? choicesOf(raw) : []
  // A card's or preset's own options (🩶探索选项🩶：…, <w2g>, a 请选择… list) as the same buttons,
  // unless its display regex already drew them.
  // The preset's own 选项的标签名或类名 (预设 → 选项的写法), read before the formats the page knows.
  const preset = !isUser && isLastAssistant ? ui.presetDetails.get(chat.presetId) : null
  const choiceNames = preset?.choiceNames ?? []
  const hideChoiceButtons = preset?.hideChoiceButtons === true
  // Don't cut the preset's own rendered elements out of the reply. Still match rolls against the raw actions.
  if (!isUser && isLastAssistant && !hideChoiceButtons && !choices.length) {
    const other = otherChoices(shown, choiceNames)
    if (other.choices.length) ({ choices, text: shown } = other)
    // A display regex turned the named block into something else: its choices from the reply as written.
    else choices = choicesByName(raw, choiceNames)
  }
  // A choice with a roll shows as its words; what it rolls is looked up by them.
  const play = isLastAssistant && !isUser ? rules.play : null
  if (play) choices = choices.map(text => play.parseChoice(text).text)
  // The choices a sent text is matched against: those shown, or those a preset's display regex drew in a page of its own.
  const picks = play && !choices.length ? otherChoices(raw, choiceNames).choices.map(text => play.parseChoice(text).text) : choices
  return { shown, raw, cardStatus, time: isUser ? null : timeBoxOf(raw), hideChoiceButtons, choices: hideChoiceButtons ? [] : choices, picks, checks: play?.choiceChecks(raw) ?? null, fights: play?.choiceFights(raw) ?? null }
}

// 楼层渲染: EJS left in what a message shows (a card's display regex writes `<%= getvar(…) %>`) is rendered
// on the server with that floor's variables, once per text; then only that message is drawn again.
const displayRenders = new WeakMap() // path → node id → snapshots and exact input texts
const EJS = /<%[\s\S]*?%>/g
const displayWaiting = new Map() // completed slots on the active path awaiting redraw
let displayRedraw = 0

/** One message drawn again in place; the others, and the card frames in them, keep running. */
function redrawMessage(nodeId) {
  const chat = ui.chat
  const index = chat ? chat.path.findIndex(n => n.id === nodeId) : -1
  const old = index < 0 ? null : $('transcript').querySelector(`.msg[data-id="${CSS.escape(nodeId)}"]`)
  if (!old) return
  const lastAssistant = [...chat.path].reverse().find(n => n.role === 'assistant')
  const fresh = renderNode(chat, chat.path[index], chat.path[index] === lastAssistant, chat.path.length - 1 - index)
  // Its page is being looked at in the visual novel (web/vn-frames.js): not made a second time here.
  vnUi.keepOut(fresh)
  patchKeepingFrames(old, fresh)
  if (extensionsUi) extensionsUi.drawn(old.isConnected ? old : fresh, true)
}

// A frame that is moved or taken out of the page starts again (its card loses what it was doing), so the
// frames still in the new drawing (same content, same order) stay where they are and what is around them changes.
const frameKeysIn = node => node.nodeType !== 1 ? [] : node.matches('iframe.card-frame') ? [node.dataset.key] : [...node.querySelectorAll('iframe.card-frame')].map(frame => frame.dataset.key)

function patchKeepingFrames(old, fresh) {
  if (old.nodeName !== fresh.nodeName) return old.replaceWith(fresh)
  for (const { name } of [...old.attributes]) if (!fresh.hasAttribute(name)) old.removeAttribute(name)
  for (const { name, value } of [...fresh.attributes]) if (old.getAttribute(name) !== value) old.setAttribute(name, value)
  let cursor = old.firstChild
  for (const kid of [...fresh.childNodes]) {
    const keys = frameKeysIn(kid)
    let match = null
    for (let at = cursor; keys.length && at && !match; at = at.nextSibling) if (at.nodeName === kid.nodeName && frameKeysIn(at).some(key => keys.includes(key))) match = at
    if (!match) {
      old.insertBefore(kid, cursor)
      continue
    }
    while (cursor !== match) { const next = cursor.nextSibling; cursor.remove(); cursor = next }
    if (match.nodeName !== 'IFRAME') patchKeepingFrames(match, kid)
    cursor = match.nextSibling
  }
  while (cursor) { const next = cursor.nextSibling; cursor.remove(); cursor = next }
}

// Reuse only entries still reachable on this path. Each pending request owns
// its slot; a response from another branch cannot overwrite a newer result.
function carryDisplayRenders(before, next) {
  if (!before || !next || before.id !== next.id || before.cardId !== next.cardId ||
      before.path === next.path || displayRenders.has(next.path)) return
  const old = displayRenders.get(before.path)
  if (!old) return
  const retained = new Map()
  for (const node of next.path) if (old.has(node.id)) retained.set(node.id, old.get(node.id))
  displayRenders.set(next.path, retained)
}

function renderedDisplay(chat, node, shown) {
  if (!/<%[\s\S]*?%>/.test(shown)) return shown
  if (ui.generating && node.id === chat.path.at(-1)?.id) return shown.replace(EJS, '')
  let entries = displayRenders.get(chat.path)
  if (!entries) displayRenders.set(chat.path, (entries = new Map()))
  const latest = node.id === chat.path.findLast(item => item.role === 'assistant')?.id
  const tip = latest ? chat.state : null
  let slot = entries.get(node.id)
  if (!slot || slot.latest !== latest || !sameSnapshot(slot.state, node.state) || !sameSnapshot(slot.tip, tip)) {
    slot = { state: node.state, latest, tip, texts: new Map() }
    entries.set(node.id, slot)
  }
  // A held workshop page can need several versions of the same message
  // (with and without some of its display regexes). Keep them separate.
  if (!slot.texts.has(shown)) askDisplay(chat.id, node.id, slot, shown)
  return slot.texts.get(shown) ?? heldDisplay(node, shown)
}

const requestDisplay = createDisplayQueue((chatId, body) => api(`/api/chats/${chatId}/display-render`, { method: 'POST', body }), () => ui.displayBatch)

function askDisplay(chatId, nodeId, slot, shown) {
  slot.texts.set(shown, null)
  const asked = requestDisplay(chatId, nodeId, shown)
    .then(({ texts }) => slot.texts.set(shown, typeof texts?.[0] === 'string' ? texts[0] : shown.replace(EJS, '')))
    .catch(() => slot.texts.set(shown, shown.replace(EJS, '')))
    .finally(() => {
      displayAsked.delete(asked)
      if (displayRenders.get(ui.chat?.path)?.get(nodeId) !== slot) return
      displayWaiting.set(nodeId, slot)
      if (!displayRedraw) displayRedraw = setTimeout(flushDisplays, 30)
    })
  displayAsked.add(asked)
}

function flushDisplays() {
  displayRedraw = 0
  const active = displayRenders.get(ui.chat?.path)
  let changed = false
  for (const [id, slot] of displayWaiting) {
    if (active?.get(id) !== slot) continue
    redrawMessage(id)
    changed = true
  }
  displayWaiting.clear()
  if (changed && ui.chat && vnUi.isOn(ui.chat.cardId)) vnUi.render(ui.chat)
}

// The renders still on their way: 导出文本 waits for them (it reads messages that were never drawn).
const displayAsked = new Set()

// Until the render comes back: a message already on screen is drawn without the EJS, so the card frames in it
// that stay the same keep running; a new one waits (a moment), so its frames start once, with the rendered text.
function heldDisplay(node, shown) {
  const at = `.msg[data-id="${CSS.escape(node.id)}"]`
  const onScreen = $('transcript').querySelector(`${at} iframe.card-frame, ${at} .frame-slot`)
  return onScreen ? shown.replace(EJS, '') : '…'
}

/**
 * What a bar or a 开场页 takes from the card's 界面图 and from 模拟经营: people's faces drawn for the interface (头像·<名字>),
 * the pictures of things, and the season the story is in.
 */
function ownArt(chat, node, art) {
  const picture = itemShown(chat)
  const small = name => {
    const src = faceNames(name).map(picture).find(Boolean)
    return src ? { src, zoom: false } : null
  }
  const season = node?.sim?.ending ? seasonOfDay(node.sim.ending.day, sim.cardId === chat?.cardId ? sim.book : null) : node?.sim?.season
  return { ...(art ?? {}), small, good: picture, ...(season ? { season } : {}) }
}

/** The built-in status bar under a reply, or null (cards that draw their own use their regex). */
function statusFor(chat, node) {
  const timing = perf.start('status')
  const spec = statusSpecFor(chat, node)
  // 立绘 and 场景图 on top of it, where the layout asks and the card has the pictures.
  const card = ui.cardDetails.get(chat.cardId)
  const art = spec && card?.id ? cardArt.barArt(card, spec, chat, node, rules.cardId === chat.cardId ? rules.book : null) : null
  const bar = spec ? statusBar(el, spec, node.state ?? {}, { previous: previousState(chat, node), art: ownArt(chat, node, art), seen: `${chat.id}:${node.id}` }) : null
  timing()
  return bar
}

// ─── 开场页 ──────────────────────────────────────────────────────────────
// A card creator card's cover (web/cover.js), above the opening. Kept as drawn while what it shows stays the same:
// the page is drawn again at every change, and the cover's letters should come in once.

// What a card's bar and cover show of the app's pictures (web/card-art.js); a change in them draws the chat again
// (the latest reply and the cover: the messages before show none of them).
const cardArt = initCardArt({
  api,
  sexIn: (chat, name) => sexIn(chat, name),
  onLoaded: cardId => {
    if (ui.chat?.cardId !== cardId) return
    renderChat()
    renderSide()
  },
})
// Pictures are drawn and changed in windows (角色名册, 修改角色卡, 创作角色卡, 视觉小说的立绘和场景, a picture's own window):
// one of those closing may have changed them. Any other window closing has not.
const PICTURE_WINDOWS = /^(?:media|card-edit|forge|library|image|image-view|card-check)(?:-dialog)?$/
document.addEventListener('close', event => {
  const id = event.target?.id ?? ''
  const pictures = !id || PICTURE_WINDOWS.test(id) || event.target.closest?.('#vn')
  if (pictures) cardArt.forget()
  // And what the card's frames get (CicaTavern.assetUrl, its 卡片界面代码 in a world book): frames made from now on get the new ones.
  const chatId = ui.frameInfo?.chatId
  if (chatId && (pictures || id === 'book-dialog') && ui.frameInfo.avatarKey) {
    api(`/api/chats/${chatId}/frame-info`).then(info => {
      if (info && ui.frameInfo?.chatId === chatId) ui.frameInfo = { ...ui.frameInfo, assets: info.assets ?? null, frameUi: info.frameUi ?? null }
    }).catch(() => {})
  }
}, true)

// 卡片动效 turned on or off (主题): the bar and the cover on the page are drawn again, with or without what drifts.
window.addEventListener('cardmotion', () => {
  renderChat()
  renderSide()
})

const coverDrawn = { key: '', page: null, picks: new Map(), folds: new Map(), choices: new Map() }

/** 开局选择 as the chat's variables have them: one for each of the cover's, '' where none is written yet. */
const coverValues = (chat, choices) => choices.map(choice => {
  const value = plainValue(getPath(chat.state, choice.path))
  return typeof value === 'string' ? value.trim() : ''
})

/**
 * 开局选择 written into the chat's variables before the story starts (`wanted`: index → option), kept for it so that
 * another opening picked after, whose <initvar> starts the variables again, has them too.
 */
const chooseOnCover = guard(async (chat, wanted) => {
  const choices = ui.cardDetails.get(chat.cardId)?.cover?.choices ?? []
  const kept = { ...coverDrawn.choices.get(chat.id), ...wanted }
  coverDrawn.choices.set(chat.id, kept)
  const now = ui.chat?.id === chat.id ? ui.chat : chat
  const state = structuredClone(now.state ?? {})
  let changed = false
  for (const [index, option] of Object.entries(kept)) {
    const choice = choices[index]
    const keys = choice ? splitPath(choice.path) : []
    if (!keys.length || !writablePath(keys) || coverValues({ state }, [choice])[0] === option) continue
    let at = state
    for (const key of keys.slice(0, -1)) at = at[key] = at[key] && typeof at[key] === 'object' && !Array.isArray(at[key]) ? at[key] : {}
    at[keys.at(-1)] = option
    changed = true
  }
  if (!changed) return
  const view = await api(`/api/chats/${chat.id}/state`, { method: 'PUT', body: { state } })
  if (stillOpen(chat.id)) setChat(view)
})
const coverWatch = globalThis.IntersectionObserver ? new IntersectionObserver(entries => {
  for (const entry of entries) entry.target.classList.toggle('offstage', !entry.isIntersecting)
}) : null

/** 掌柜的样子 for the cover: whom the player may be at the card's venue, with their faces, and the one picked so far. */
function keeperChoice(chat) {
  const keepers = simRunning() && sim.cardId === chat.cardId ? sim.book?.keepers ?? [] : []
  if (keepers.length < 2) return { keepers: [], picked: '' }
  const picture = itemShown(chat)
  const figure = cardArt.faces(ui.cardDetails.get(chat.cardId), chat)
  const queued = simQueueOf(chat).findLast(op => op.op === 'look')?.id
  return {
    keepers: keepers.map(({ id, name, who }) => ({ id, name, portrait: figure?.(who, [who])?.src ?? '', face: picture(`头像·${who}`) || picture(`face·${who}`) || '', moving: (vnUi.livesOn() && picture(`头像·${who}·动`)) || '' })), // i18n-ignore: names of a card's pictures
    picked: queued ?? chat.path.findLast(node => node.sim)?.sim.look ?? '',
  }
}

/** The cover above a chat's opening, or null (the card has none, or the chat no longer starts at its opening). */
function coverFor(chat) {
  const card = ui.cardDetails.get(chat.cardId)
  const root = chat.path[0]
  if (!card?.cover || chat.cardId === DIRECT_CARD || root?.id !== 'root' || root.compaction) return null
  const openings = card.greetingTexts ?? []
  const canPick = chat.path.length === 1 && !ui.generating
  const gallery = card.cover.layout === 'gallery'
  const picture = itemShown(chat)
  // 画屏式: a venue's own picture stands behind the name, where the card has one.
  const venue = gallery && !card.coverArt && !card.remoteCover ? sceneNames('spring', 'day').map(one => picture(one.name)).find(Boolean) : ''
  const art = venue ? { ...cardArt.coverArt(card, chat), backdrop: venue, soft: false, portrait: '' } : cardArt.coverArt(card, chat)
  const doorPicture = title => [`开场·${title}`, `opening·${title}`].map(picture).find(Boolean) ?? '' // i18n-ignore: names of a card's pictures
  const palette = card.statusBar?.palette ?? null
  const skin = card.statusBar?.skin ?? null
  const self = keeperChoice(chat)
  const choices = card.cover.choices ?? []
  // A 开局选择 of someone drawn both ways: each option's face (头像·江离·男; the first, the card's own, may be 头像·江离),
  // the moving one where the player lets pictures move. Looked up as named, not as the chat's variables would turn them.
  const asNamed = name => itemPictureOf(ui.frameInfo?.chatId === chat.id ? ui.frameInfo.assets?.images : null, chat.cardId, name)
  const lives = vnUi.livesOn()
  const choicePictures = choices.map(choice => (choice.who ? choice.options.map((option, i) => {
    const name = [`头像·${choice.who}·${option}`, ...(i === 0 ? [`头像·${choice.who}`] : [])].find(one => asNamed(one)) // i18n-ignore: names of a card's pictures
    return name ? { src: asNamed(name), moving: (lives && asNamed(`${name}·动`)) || '' } : null // i18n-ignore: names of a card's pictures
  }) : []))
  const key = JSON.stringify([chat.id, self.keepers, choicePictures, card.name, card.creator, card.tags, card.cover, palette, skin?.css ?? '', art, gallery ? (card.cover.openings ?? []).map(one => doorPicture(one.title)) : 0, document.documentElement.dataset.cardMotion ?? '', openings.length, canPick, document.documentElement.lang])
  if (coverDrawn.key !== key) {
    coverDrawn.page?.node && coverWatch?.unobserve(coverDrawn.page.node)
    coverDrawn.key = key
    coverDrawn.page = coverPage(el, {
      name: card.name,
      // What kind of story it is, over the name; a card with no tags says who made it.
      by: (card.tags ?? []).slice(0, 3).join(' · ') || card.creator,
      cover: card.cover,
      palette,
      skin,
      art,
      look: 'spring-day',
      keepers: self.keepers,
      keeper: self.picked,
      small: image => crisp(image, image.src),
      // Kept with the first turn's other orders; the board and its pages show it at once.
      values: coverValues(chat, choices),
      choicePictures,
      onChoose: (index, option) => chooseOnCover(chat, { [index]: option }),
      onKeeper: id => {
        setSimQueue(chat, [...simQueueOf(chat).filter(op => op.op !== 'look'), { op: 'look', id }])
        coverDrawn.page?.markKeeper(id)
      },
      doorPicture,
      openings,
      canPick,
      foldable: true,
      onFold: folded => coverDrawn.folds.set(chat.id, folded),
      onPick: guard(async index => {
        const view = await api(`/api/chats/${chat.id}/opening`, { method: 'POST', body: { index } })
        coverDrawn.picks.set(chat.id, index)
        if (stillOpen(chat.id)) setChat(view)
        // The new opening's variables start again: what was chosen on the cover goes back in.
        if (coverDrawn.choices.has(chat.id) && stillOpen(chat.id)) await chooseOnCover(view, {})
      }),
    })
    coverWatch?.observe(coverDrawn.page.node)
  }
  coverDrawn.page.markKeeper(self.picked)
  coverDrawn.page.markChoices(coverValues(chat, choices))
  coverDrawn.page.mark(coverDrawn.picks.get(chat.id) ?? pickedOpening(openings, root.raw ?? root.text))
  // Once the story has begun the cover is one line at the top, till it is opened by hand (and as it was left after).
  coverDrawn.page.fold(coverDrawn.folds.get(chat.id) ?? chat.path.length > 1)
  return coverDrawn.page.node
}

// ─── Editing a message in place ─────────────────────────────────────────

// Whole tagged blocks in a reply (thinking, status, variable updates…): offered for one-tap removal.
const BLOCK = /<([A-Za-z_][\w~:.-]*)(?:\s[^<>]*)?>[\s\S]*?<\/\1>\s*/g
const blockPattern = tag => {
  const name = tag.replace(/\./g, '\\.')
  return new RegExp(`<${name}(?:\\s[^<>]*)?>[\\s\\S]*?</${name}>\\s*`, 'g')
}

function tagBlocks(text) {
  const sizes = new Map()
  for (const match of text.matchAll(BLOCK)) {
    const tag = match[1]
    if (INLINE_TAGS.has(tag.toLowerCase())) continue
    sizes.set(tag, (sizes.get(tag) ?? 0) + match[0].length)
  }
  // A block that is most of the message (<content>) is the story itself, not something to drop.
  return [...sizes].filter(([, size]) => size < text.length * 0.7).sort((a, b) => b[1] - a[1]).slice(0, 6)
}

function openEditor(chat, node, article) {
  if (navigation.pending || !stillOpen(chat.id)) return
  if (article) fillBar(article)
  if (!article || article.classList.contains('editing')) return
  const original = node.raw ?? node.text
  const body = article.querySelector('.msg-body')
  const tools = article.querySelector('.msg-tools')
  const area = el('textarea', { class: 'edit-text', spellcheck: 'false', 'aria-label': t`消息原文` })
  area.value = original
  const fit = () => {
    area.style.height = 'auto'
    area.style.height = `${Math.min(area.scrollHeight + 2, (innerHeight / pageZoom()) * 0.62)}px`
  }
  const count = el('span', { class: 'edit-count' })
  const blocks = el('div', { class: 'edit-blocks' })
  const refresh = () => {
    const now = area.value.length
    count.textContent = now === original.length ? t`${fmt(now)} 字` : t`${fmt(original.length)} → ${fmt(now)} 字`
    const found = tagBlocks(area.value)
    blocks.hidden = !found.length
    blocks.replaceChildren(
      el('span', { class: 'edit-blocks-label', text: t`整块删掉` }),
      ...found.map(([tag, size]) =>
        el('button', {
          type: 'button',
          class: 'edit-block',
          title: t`删掉所有 <${tag}>…</${tag}>`,
          onclick: () => {
            area.focus()
            area.select()
            // execCommand keeps the browser's undo (Ctrl+Z) working.
            const next = area.value.replace(blockPattern(tag), '').replace(/\n{3,}/g, '\n\n').trim()
            if (!document.execCommand('insertText', false, next)) area.value = next
            refresh()
            fit()
          },
        }, [el('code', { text: tag }), el('span', { text: t`${fmt(size)} 字` })]),
      ),
    )
  }
  const close = () => {
    editor.remove()
    body.hidden = false
    if (tools) tools.hidden = false
    article.classList.remove('editing')
  }
  const save = guard(async () => {
    if (navigation.pending || !stillOpen(chat.id)) return
    const text = area.value.trim()
    if (text === original.trim()) return close()
    saveButton.disabled = true
    try {
      const back = rememberPlace()
      const view = await api(`/api/chats/${chat.id}/messages/${node.id}`, { method: 'PUT', body: { text } })
      if (navigation.pending || !stillOpen(chat.id)) return
      const outcome = view.edit ?? {}
      await publishMessage(view, TAVERN_EVENTS.MESSAGE_EDITED, node.id, () => {
        back()
        $('transcript').querySelector(`[data-id="${node.id}"]`)?.classList.add('swap')
        toast(
          outcome.behindCompaction
            ? t`已修改。这条在剧情存档之前，模型现在读的是存档，所以只改了显示`
            : outcome.missed && subscriptionPage
              ? subscriptionPage.EDIT_MISSED
              : outcome.promptMissed
                ? t`已修改显示，但在这轮发出的内容里没找到原文，模型之后可能还会看到旧内容；可以从这条之后分支或重新生成`
                : t`已修改。之后每轮按改过的内容发送，下一轮从这条起重新写一次缓存`,
          6000,
        )
      })
    } finally {
      saveButton.disabled = false
    }
  })
  const saveButton = el('button', { type: 'button', class: 'btn small primary', text: t`保存`, onclick: save })
  const editor = el('div', { class: 'msg-editor' }, [
    blocks,
    area,
    el('div', { class: 'edit-foot' }, [
      el('span', { class: 'edit-note', text: node.role === 'user' ? t`改的是你这条输入；模型之后看到的也是改过的。` : t`这是发给模型的原文，隐藏的状态块也在里面。删掉的内容之后不会再进上下文，已经算好的变量不变。` }),
      count,
      el('span', { class: 'edit-actions' }, [
        el('button', { type: 'button', class: 'btn small ghost', text: t`取消`, onclick: close }),
        saveButton,
      ]),
    ]),
  ])
  area.addEventListener('input', () => { refresh(); fit() })
  area.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); save() }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
  })
  article.classList.add('editing')
  body.hidden = true
  if (tools) tools.hidden = true
  body.after(editor)
  refresh()
  fit()
  area.focus()
  area.setSelectionRange(0, 0)
  area.scrollTop = 0
}

// ─── Tavern Helper stand-in for card HTML (web/compat.js) ───────────────

/**
 * What a message's HTML may read: its floor, the messages (all of them for the
 * latest two floors, where a card's live UI is; nearby ones elsewhere),
 * variables, the books this chat uses and saved storage.
 */
/** frameContextFor as the chat is when a frame is made (a slot made into one later reads the chat as it is by then). */
function frameContextNow(chat, node) {
  const now = ui.chat?.id === chat.id ? ui.chat : chat
  const at = now.path.find(item => item.id === node.id)
  // A message not in the chat yet (the one sent, while the reply is written): its pages wait with their scripts off and
  // no address, until it is a floor of the chat (第十一次复核 Z1). They had no floor, so no trust check and no limits.
  if (!at) return { scriptsOff: true, cardId: chat.cardId, hosts: [] }
  return frameContextFor(now, at)
}

function frameContextFor(chat, node) {
  const index = chat.path.findIndex(n => n.id === node.id)
  if (index < 0) return null
  const last = chat.path.length - 1
  let floors = [...new Set([0, index - 1, index, last - 1, last].filter(i => i >= 0))]
  if (index >= last - 1) {
    const first = firstFrameFloor(chat.path)
    floors = Array.from({ length: last - first + 1 }, (_, i) => first + i)
  }
  // Their variables only within a budget: a big state on every floor was megabytes into each frame (compat.js).
  const withState = floorsWithState(chat, floors, [0, index - 1, index, last - 1, last])
  const card = ui.cards.find(c => c.id === chat.cardId)
  const info = ui.frameInfo?.chatId === chat.id ? ui.frameInfo : null
  return {
    app: ui.appVersion ?? '',
    messageId: index,
    nodeId: node.id,
    lastId: last,
    chatId: chat.id,
    cardId: chat.cardId,
    scanDepth: ui.settings?.scanDepth,
    names: chat.names,
    // A reply being written for it now (Tavern Helper's isGenerating; later changes come by broadcastBusy).
    generating: ui.busy.has(chat.id),
    // With the key that lets a frame (no cookie of its own) read the avatar on a phone too.
    card: { avatar: card?.hasAvatar ? `${location.origin}/api/cards/${chat.cardId}/avatar${info?.avatarKey ? `?fk=${info.avatarKey}` : ''}` : '' },
    persona: { description: info?.persona?.description ?? '' },
    // The card's pictures by name and the key they open with (CicaTavern.assetUrl, web/shared/frame-assets.js).
    // 卡的画风 (plans/37): the styles shown at this message (shared/art-styles.js stylesOn), for the frame to pick its pictures.
    assets: info?.assets ? { ...info.assets, key: info.avatarKey ?? '', ...(info.assets.artStyles ? { shown: stylesOn(chat.path.slice(0, index + 1), info.assets.artStyles) } : {}) } : null,
    // 游戏规则: the player's sheet as the 游戏菜单 shows it, for the card's pages to show (CicaTavern.sheet()); null with the rules off.
    ...frameBoards(frameSheetFor(chat), frameSimFor(chat)),
    // The card's 卡片界面代码 (@frame-ui), by address, for a frame whose HTML asks for it (render.js frameDocument).
    frameUi: info?.frameUi ? { src: `${location.origin}/api/cards/${chat.cardId}/frame-ui.js?fk=${info.avatarKey ?? ''}&v=${info.frameUi.v}`, libs: info.frameUi.libs ?? [] } : null,
    books: info?.books ?? { own: '', mounted: [], global: [] },
    ...namesFor(chat.cardId),
    // 回复里的卡面由卡脚本接管 (plans/63): the card's own markup its scripts look for; a frame with some sends a copy to the
    // card's scripts' window (compat.js frameMirror).
    mirrorAnchors: Array.isArray(info?.mirrorAnchors) && info.mirrorAnchors.length ? info.mirrorAnchors : null,
    vars: {
      message: node.state ?? {},
      latest: chat.state ?? {},
      ...storedVariables({ presetId: chat.presetId, cardId: chat.cardId, cardVars: info?.cardVars }),
      global: info?.globalVars ?? {},
      chat: chat.frameVars ?? info?.vars ?? {},
    },
    messages: floors.sort((a, b) => a - b).map(i => {
      const n = chat.path[i]
      // A tag the thinking only names is no block for a page that looks for one in the raw message (quietMentions).
      const out = { message_id: i, name: n.role === 'user' ? chat.names.user : chat.names.char, role: n.role, message: quietMentions(n.raw ?? n.text ?? '') }
      if (withState.has(i)) out.state = n.state ?? {}
      // 显示思考过程: the model's own thinking before the reply, as SillyTavern keeps it (extra.reasoning; compat.js).
      if (n.reasoning) out.reasoning = n.reasoning
      // 隐藏楼层: SillyTavern's is_hidden / is_system for a script that leaves hidden floors out.
      if (n.hidden) out.hidden = true
      return out
    }),
    storage: storedFrameStorage(chat.cardId),
    storageRoom: frameStorageRoom(chat.cardId),
    // 脚本 off: its HTML as a page, none of its code (render.js framePolicy). From the workshop: the hosts it may reach.
    // Held by the workshop for now too (深渊区 not open, 成人内容 off: the server's workshopHeld).
    scriptsOff: card?.scriptsOff === true || Boolean(card?.workshopHeld),
    hosts: card?.workshopHosts ?? null,
    // With regex from the workshop on: the pages this reply shows without it. Any other page of it was built or changed by
    // that regex, and runs with its scripts off and no address (render.js htmlFrame; the player's choice, 2026-12-05).
    trustedFrames: trustedFrames.get(node.id) ?? null,
    // Direct API calls: this app's own address is never relayed; the addresses allowed for this card go through it at once.
    appOrigin: location.origin,
    relay: framePermissions.allowedOrigins(chat.cardId),
    // A chat still on its opening can switch to another of the card's (a welcome page's swipe).
    openings: last === 0 ? card?.greetings ?? 0 : 0,
    openingTexts: last === 0 ? info?.openingTexts : undefined,
    input: $('input').value,
    viewport: { width: innerWidth, height: innerHeight },
  }
}

/** The books a chat's card frames see by name, the app's global variables and the player's description. */
/** 卡的画风 (plans/37): the open chat's card has more than one (its frame-info lists them). */
const hasArtStyles = chat => (ui.frameInfo?.chatId === chat?.id ? ui.frameInfo.assets?.artStyles?.styles?.length ?? 0 : 0) > 1

/** 换画风… (web/art-style.js), loaded when first opened. */
const openArtStyleOf = guard(async chat => {
  const { openArtStyle } = await import('/art-style.js')
  await openArtStyle({ api, el, toast, guard, images: ui.frameInfo?.chatId === chat.id ? ui.frameInfo.assets?.images ?? [] : [], saved: artStyleSaved }, chat)
})

/** A chat's styles changed (换画风…, the library's 画风 switch): its path again, then whatever shows pictures. */
async function artStyleSaved(chatId) {
  const view = await api(`/api/chats/${chatId}`)
  if (ui.chat?.id !== chatId) return
  ui.chat.path = view.path
  vnUi.artStyleChanged(chatId)
}

async function loadFrameInfo(chatId) {
  // Asked once per chat, even when it fails: frames then see no book names.
  const requested = ui.frameInfo = { chatId }
  const info = await api(`/api/chats/${chatId}/frame-info`).catch(() => null)
  if (info && ui.frameInfo === requested) ui.frameInfo = { ...info, chatId }
  return ui.frameInfo
}

function setDraft(text, focus = true, how = {}) {
  putDraft(text, { ...how, focus })
}

/**
 * Everything put in the input box goes through here (第十二次复核 AA1–AA6): a plugin's or a card's frame, a slash
 * command (/setinput, a /send waiting for /trigger), a choice, 编辑重发, the player's own buttons.
 * @param how.context - a frame or a script asking: a plugin's needs 改消息 or 自己发送, and a workshop plugin is kept as
 *   a writer of what it put there.
 * @param how.by - writers that come with the text (plugin:<id>): a choice from a floor a plugin wrote, a message it wrote.
 * @param how.value - the whole box after (a choice added on a line of its own), when it is not just `text`.
 */
function putDraft(text, { context = null, by = [], value = null, focus = true } = {}) {
  if (context) writersNeed(context, null, ['messages', 'send'])
  const input = $('input')
  input.value = value ?? text
  fitInput()
  broadcastInput(input.value)
  if (focus) input.focus()
  // A new writer never clears an older one (AA2); each is kept once, however often it writes (R3).
  if (String(text).trim()) for (const one of [...by, ...workshopWritersOf(context)]) draftWriters.add(one)
  renderDraftWriters()
  readingDevice?.edited()
}

let lastFrameSend = 0

/**
 * A card asked to send what is in the input box: once per few seconds, never
 * mid-generation. A slash command it typed there (`/sendas … <fight>`) runs as
 * a command instead of going to the model as text. Right after a click in the
 * card's interface it is the player sending; without one, the card is asked about once.
 * @param context - who asked (compat.js installFrameBridge): { card, clicked }.
 */
async function frameSend(context = {}) {
  if (!ui.chat || ui.generating) throw new Error(t`正在生成，稍后再试`)
  const draft = $('input').value.trim()
  if (draft.startsWith('/')) {
    // A command in the box runs only when everyone who wrote into the box is trusted, and then as all of theirs too
    // (第十三次复核 R1): never as the frame that sends it alone.
    const writers = draftWritersNow()
    const held = heldDraftWriters(writers)
    if (held.length) {
      sayDraftHeld(held)
      throw new Error(t`输入框里的命令是插件放进来的，没有执行`)
    }
    setDraft('', false)
    draftWriters.clear()
    renderDraftWriters()
    await runFrameSlash(draft, writers.length ? { ...context, writers } : context)
    return
  }
  frameMaySend(context)
  // A plugin's: the player's message it sends is marked as its (第十次复核 Y3), as what it writes otherwise is.
  nextSendBy = workshopWritersOf(context)
  try {
    await send()
  } finally {
    nextSendBy = null
  }
}
// Who sends the next message when not the player (frameSend): read once, at the start of send.
let nextSendBy = null
// Who wrote into the input box (putDraft): plugin:<id> each once. Whole box (第十三次复核 R3, R6): one that wrote into it
// at all, till a message goes from it, makes that message its, whatever the player did to the text since. Kept when the
// box is emptied (an undo may bring it back: 第十二次复核 AA5); let go once a message is sent (AA6).
const draftWriters = new Set()
const draftWritersNow = () => [...draftWriters]
/** Who a frame's write is, as sent to the server: the plugins from the workshop (one from a file is the player's). */
const writersBody = context => {
  const list = workshopWritersOf(context)
  return list.length > 1 ? list : list[0]
}
/** A writer's name as the page shows it. */
/** A writer as the page says it: 插件「名字」, or one uninstalled, or one the server could not tell (针对性复核 G3). */
function writerName(by) {
  if (by === UNKNOWN_WRITER || by === UNKNOWN_GLOBALS) return t`一个认不出来的插件`
  const plugin = pluginById(by.slice('plugin:'.length))
  return plugin ? t`插件「${plugin.name}」` : t`一个已卸载的插件`
}
/**
 * Under the input box: which plugins wrote into it (第十四次复核 F3, F5), and × to say what is there now is the player's own
 * (only the player's click lets them go: an undo can still bring their text back).
 */
function renderDraftWriters() {
  const note = $('draft-writers')
  if (!note) return
  const list = draftWritersNow()
  note.hidden = !list.length
  if (!list.length) return note.replaceChildren()
  note.replaceChildren(
    el('span', { text: t`${list.map(writerName).join(t`、`)}往这里写过` }),
    el('button', { type: 'button', text: '×', title: t`这是我自己写的：清掉这个记录。输入框里的命令照常执行，发出的消息不算插件的`, 'aria-label': t`清掉插件写过的记录`, onclick: () => {
      draftWriters.clear()
      renderDraftWriters()
    } }),
  )
}
/** A command in the box held back (F2, F3): said with whose, and a way to trust the one plugin when it is one. */
function sayDraftHeld(held) {
  const names = held.map(writerName).join(t`、`)
  // Trust is offered for one installed plugin only: one gone or not told has nothing to trust (G3).
  const one = held.length === 1 && ui.chat ? pluginHeld(ui.chat, held[0]) : null
  const trustable = one && !one.unknownWriter && !one.gone && !regexTrust.held(one.print, one.key)
  toast(trustable ? t`输入框里的命令是${names}放进来的，没有执行。是你自己写的话，点输入框上面那行的 ×；信得过它就信任它` : t`输入框里的命令是${names}放进来的，没有执行。是你自己写的话，点输入框上面那行的 ×`, 9000, trustable ? { action: { text: t`信任这个插件`, run: async () => {
    if (!askUnreviewed([one])) return
    await regexTrust.trust(one.key, one.print)
    dispatchEvent(new Event('agentTavernTrustChanged'))
  } } } : undefined)
}
/** The writers in the box the player has not trusted (pluginHeld): none of a command put there by one of them runs. */
const heldDraftWriters = (writers = draftWritersNow()) => writers.filter(by => !ui.chat || pluginHeld(ui.chat, by))
/** A frame's plugin when it is one from the workshop (one from a file is the player's), with what it carries. */
function workshopWritersOf(context) {
  return [].concat(pluginWriter(context) ?? []).filter(by => context?.writers?.includes(by) || pluginById(by.slice('plugin:'.length))?.workshopPrint)
}
/** The writers of a floor (the plugins from the workshop that wrote or changed it). */
const floorWriters = node => (Array.isArray(node?.pluginEdits) ? node.pluginEdits.filter(by => /^plugin:/.test(by)) : [])
/** A choice's writers: its floor's, or the latest reply's (where choices are shown) when it does not say. */
function choiceWriters(node = null) {
  if (node) return floorWriters(node)
  const path = ui.chat?.path ?? []
  for (let i = path.length - 1; i >= 0; i--) if (path[i].role === 'assistant') return floorWriters(path[i])
  return []
}

/**
 * Whether a card's interface may start a turn now (send, /trigger, /regenerate): once per few seconds; right after
 * a click in it, it is the player; without one, the card is asked about once. One click, one turn.
 */
function frameMaySend(context) {
  if (Date.now() - lastFrameSend < 3000) throw new Error(t`发送太频繁`)
  const cardId = context.card ?? ui.chat.cardId
  // The player's own command (typed in the input box, a 快捷回复 button): theirs to send.
  const clicked = context.clicked === true || context.player === true
  context.clicked = false
  writersNeed({ ...context, card: cardId }, 'send')
  if (pluginOfOwner(cardId)) {
    if (!clicked && !permitted(cardId, 'send', t`插件「${pluginOfOwner(cardId).name}」想自己把输入框里的内容发出去（你没有点它），每发一次按一轮对话计费。\n\n允许这个插件这样做吗？`)) {
      throw new Error(t`没有允许这个插件自己发送`)
    }
  } else if (isGlobalOwner(cardId)) {
    if (!clicked && !permitted(cardId, 'send', t`全局脚本「${globalScriptOf(cardId)}」想自己把输入框里的内容发出去（你没有点它），每发一次按一轮对话计费。\n\n允许这个脚本这样做吗？`)) {
      throw new Error(t`没有允许全局脚本自己发送`)
    }
  } else if (presetOwnerId(cardId)) {
    if (!clicked && !permitted(cardId, 'send', t`预设「${presetNameOf(cardId)}」的酒馆助手脚本想自己把输入框里的内容发出去（你没有点它），每发一次按一轮对话计费。\n\n允许这个预设的脚本这样做吗？`)) {
      throw new Error(t`没有允许这个预设的脚本自己发送`)
    }
  } else if (!clicked && !permitted(cardId, 'send', t`「${cardName(cardId)}」的卡片界面想自己把输入框里的内容发出去（你没有点它），每发一次按一轮对话计费。\n\n允许这张卡这样做吗？`)) {
    throw new Error(t`没有允许这张卡的界面自己发送`)
  }
  lastFrameSend = Date.now()
}

// What a slash command needs of a plugin's list (pluginNeeds) is SLASH_NEEDS (shared/th-api.js, which the workshop's
// scan reads too); one that starts a turn asks in frameMaySend.

// Commands a card's interface used that this app does not have: told once a page, noted in 错误日志 once.
const slashSkipped = new Set()

/**
 * STscript from card HTML (triggerSlash, or a `/…` sent from the input box), run by web/stscript.js; what reaches
 * the chat is answered here. `/send`, `/sys` and `/narrator` wait in the input box until `/trigger` sends them as
 * the player's message; `/sendas` adds to the latest reply; `/cut`, `/del`, `/hide` take the last floors; the chat
 * and global variables are the frames' own. One a card, a plugin or an extension registered is theirs to run
 * (web/slash-commands.js). A command nobody has is skipped, the rest of the script runs. Another chat opened meanwhile
 * ends the script: what is left of it was meant for the chat it began in.
 * @param context - who asked (compat.js installFrameBridge): { frame, card, node, clicked }.
 */
async function runFrameSlash(command, context = {}) {
  const { runScript } = await import('/stscript.js').catch(() => {
    throw new Error(t`卡片界面的命令要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`)
  })
  let staged = null
  const before = ui.chat
  const chatId = before?.id
  let redrawn = false
  const stopped = () => redrawn || (chatId !== undefined && !stillOpen(chatId))
  const chatVars = () => ({ ...(ui.chat?.frameVars ?? ui.frameInfo?.vars ?? {}) })
  const globals = async () => (ui.chat && ui.frameInfo?.chatId !== ui.chat.id ? await loadFrameInfo(ui.chat.id) : ui.frameInfo)?.globalVars ?? {}
  // Each plugin that wrote the command into the input box is held to what it declared too (第十四次复核 F1).
  const needs = need => writersNeed(context, need)
  const output = await runScript(command, {
    stopped,
    registered: slashCommands.shape,
    call: (name, asked) => slashCommands.run(name, { ...asked, chatId: chatId ?? '', by: context.player ? 'player' : 'script' }).catch(error => {
      // A card's page in a reply is drawn anew when its command sent a turn or changed a message: that is no failure to
      // tell the player of. What came after it in the script is not run (its answer went with the page).
      if (error.code === 'gone' && error.inReply && context.player && (ui.generating || ui.chat !== before)) redrawn = true
      // Its frame went with the chat it was for: the script ends there, and nothing went wrong.
      if (error.code === 'gone' && stopped()) return ''
      throw error
    }),
    getVar: key => chatVars()[key],
    // Who wrote it goes with each write (第九次复核 X1): a plugin's frame's /setvar, /setglobalvar, /sendas are its.
    setVar: (key, value) => needs('vars') ?? frameHandlers.chatVars({ value: { ...chatVars(), [key]: value }, set: { [key]: value } }, context),
    deleteVar: key => {
      needs('vars')
      const value = chatVars()
      delete value[key]
      return frameHandlers.chatVars({ value, unset: [key] }, context)
    },
    getGlobal: async key => (await globals())[key],
    setGlobal: (key, value) => needs('vars') ?? frameHandlers.globalVars(null, { set: { [key]: value } }, context),
    deleteGlobal: key => needs('vars') ?? frameHandlers.globalVars(null, { unset: [key] }, context),
    macro: slashMacro,
    toast: text => toast(text),
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    unknown: name => (context.player ? toast(t`没有 /${name} 这个命令，跳过了`, 5000) : skipSlash(name)),
    command: async (name, { named, text }) => {
      needs(SLASH_NEEDS[name])
      switch (name) {
        case 'setinput':
          putDraft(text, { context })
          return ''
        // A narrator's line (`/sys`) has no place of its own here: it goes as the player's message, as `/send` does
        // (a character-creation page's 「开局信息 | /trigger」 starts the story with it).
        case 'send':
        case 'sys':
        case 'narrator':
          staged = text
          return ''
        case 'trigger':
          // Put in the box as the frame's (its abilities asked, its name kept), before /trigger may be refused (AA1).
          if (staged !== null) putDraft(staged, { context, focus: false })
          staged = null
          await frameSend(context)
          return ''
        // A note that stays out of what the model reads: shown, not kept.
        case 'comment':
          if (text) toast(text, 6000)
          return ''
        case 'sendas':
          await frameHandlers.createMessages({ messages: [{ role: 'assistant', text }] }, context)
          return ''
        case 'regenerate': {
          if (!ui.chat || ui.generating) throw new Error(t`正在生成，稍后再试`)
          const [user, tip] = ui.chat.path.slice(-2)
          if (tip?.role !== 'assistant' || user?.role !== 'user') throw new Error(t`没有可以重新生成的回复`)
          frameMaySend(context)
          await regenerate(user.id)
          return ''
        }
        case 'continue': {
          if (!ui.chat || ui.generating) throw new Error(t`正在生成，稍后再试`)
          const [user, tip] = ui.chat.path.slice(-2)
          if (tip?.role !== 'assistant' || user?.role !== 'user') throw new Error(t`没有可以继续生成的回复`)
          frameMaySend(context)
          await continueReply(tip.id)
          return ''
        }
        case 'stop':
          frameHandlers.stopGenerate({})
          if (ui.generating) await stop()
          return ''
        // `/cut 3`, `/cut 2-4`: the last floors, as deleteMessages takes them. The opening stays (a chat starts from
        // it): a creation page cutting its own floor before it starts the story leaves it in place.
        case 'cut': {
          const ids = floorsOf(text).filter(id => id > 0)
          if (ids.length) await frameHandlers.deleteMessages({ ids })
          return ''
        }
        case 'del': {
          const last = (ui.chat?.path.length ?? 1) - 1
          const count = Math.min(Math.max(0, Math.floor(Number(text) || 1)), last)
          if (count) await frameHandlers.deleteMessages({ ids: Array.from({ length: count }, (_, i) => last - count + 1 + i) })
          return ''
        }
        case 'hide':
        case 'unhide': {
          const done = await hideFloors(floorsOf(text), name === 'hide')
          if (context.player) toast(hiddenNote(done, name === 'hide'), 6000)
          return ''
        }
        // `/hideold 10`: all but the last ten floors hidden (the opening stays), for a summary written by hand.
        case 'hideold': {
          // A number, or nothing done: an /input closed without an answer leaves it empty, which is not 0.
          const keep = /^\d+$/.test(String(text).trim()) ? Number(String(text).trim()) : NaN
          if (!(keep >= 0)) {
            if (context.player) toast(t`写上要留下的层数，比如 /hideold 10`, 5000)
            return ''
          }
          const last = (ui.chat?.path.length ?? 1) - 1
          const done = last - keep >= 1 ? await hideFloors(floorsOf(`1-${last - keep}`), true) : { changed: 0, skipped: 0 }
          if (context.player) toast(hiddenNote(done, true), 6000)
          return ''
        }
        case 'messages':
        case 'message': {
          const names = !/^(off|false)$/i.test(String(named.names ?? 'on'))
          return floorsOf(text || `${(ui.chat?.path.length ?? 1) - 1}`)
            .map(id => ui.chat?.path[id])
            .filter(Boolean)
            .map(node => {
              const said = String(node.role === 'user' ? node.text ?? '' : node.display ?? node.text ?? '').trim()
              return names ? `${node.role === 'user' ? ui.chat.names.user : ui.chat.names.char}: ${said}` : said
            })
            .join('\n\n')
        }
        case 'getchatname':
          return ui.chat?.title ?? ''
        // The model, as Tavern Helper's generate / generateRaw: asked about per card, the answer back as the pipe.
        case 'gen':
        case 'genraw': {
          const raw = name === 'genraw'
          const system = String(named.system ?? '')
          const config = raw ? { user_input: text, ordered_prompts: system ? [{ role: 'system', content: system }, 'user_input'] : ['user_input'] } : { user_input: text }
          return asText(await frameHandlers.generate({ id: `slash-${Date.now()}`, raw, config }, { frame: context.frame, window: null, card: context.card }))
        }
        case 'setentryfield':
          await frameHandlers.worldbook({ action: 'field', name: String(named.file ?? ''), uid: Number(named.uid), field: String(named.field ?? 'content'), value: text }, context)
          return ''
        case 'getentryfield':
        case 'findentry': {
          const entries = (await frameHandlers.worldbook({ action: 'get', name: String(named.file ?? '') })) ?? []
          const field = String(named.field ?? (name === 'findentry' ? 'key' : 'content'))
          const valueOf = entry => (field === 'key' ? entry.strategy?.keys?.join(', ') : field === 'comment' ? entry.name : entry[field])
          if (name === 'getentryfield') return asText(valueOf(entries.find(entry => String(entry.uid) === String(named.uid ?? text)) ?? {}))
          const found = entries.find(entry => asText(valueOf(entry)).toLowerCase().includes(text.toLowerCase()))
          return found ? String(found.uid) : ''
        }
        case 'popup':
          await slashDialog({ text, buttons: [t`好`] })
          return ''
        // The player's own (a 快捷回复, the input box): opens on what they answered last time to the same question, says
        // the latest floor (a command about floors needs it), and a number moves with − + and the arrow keys.
        case 'input': {
          const asked = String(named.default ?? '')
          const prior = context.player ? inputAnswers.get(text) : undefined
          const start = prior ?? asked
          const answer = await slashDialog({
            text, input: start, buttons: [t`取消`, t`确定`],
            number: /^\d+$/.test(start.trim()),
            note: context.player && ui.chat ? [t`最新一层是 #${ui.chat.path.length - 1}`, prior !== undefined && prior !== asked ? t`已填上次的回答` : ''].filter(Boolean).join(t` · `) : '',
          })
          if (answer?.button === 1 && context.player) keepInputAnswer(text, answer.input)
          return answer?.button === 1 ? answer.input : ''
        }
        case 'buttons': {
          let labels = []
          try {
            labels = JSON.parse(String(named.labels ?? '[]'))
          } catch {
            labels = String(named.labels ?? '').split(',')
          }
          labels = labels.map(label => asText(label).trim()).filter(Boolean)
          if (!labels.length) return ''
          const answer = await slashDialog({ text, buttons: labels })
          return answer ? labels[answer.button] : ''
        }
      }
      return undefined
    },
  })
  if (stopped()) return ''
  // `/send` without `/trigger` adds a message in SillyTavern; here it waits in the input box, as the frame's (AA1).
  if (staged !== null) putDraft(staged, { context })
  return output
}

/**
 * /hide, /unhide: the rounds those floors are in, as 隐藏这一轮 does (a player's message goes with its reply), in one
 * request. Rounds before the last compaction are left as they are (the model reads the archive for them), and counted.
 */
async function hideFloors(ids, hidden) {
  const chat = ui.chat
  if (!chat || ui.generating) throw new Error(t`正在生成，稍后再试`)
  const { replies, skipped } = roundsOf(chat.path, ids, hidden)
  if (replies.length) {
    const view = await api(`/api/chats/${chat.id}/hide`, { method: 'POST', body: { nodeIds: replies, hidden } })
    if (stillOpen(chat.id)) setChat(view)
  }
  return { changed: replies.length, skipped }
}

/**
 * 隐藏楼层 (web/hide-floors.js, loaded when first opened): 只留最近 N 层, a span, or all back, for the open chat.
 * `options`: what it opens on ({ mode, keep, span }), else this chat's last 只留最近, else the last anywhere.
 */
const openHideFloors = guard(async (options = {}) => {
  const chat = ui.chat
  if (!chat) throw new Error(t`先打开一个对话`)
  if (ui.generating) throw new Error(t`正在生成，稍后再试`)
  const { openHideFloors: open } = await import('/hide-floors.js').catch(() => {
    throw Object.assign(new Error(t`隐藏楼层窗口要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。现在可以先在输入框里打 /hideold 10。`), { status: 404 })
  })
  open({
    el, chat, lastKeep: ui.settings?.hideKeep ?? null, ...options,
    apply: async ({ nodeIds, hidden, keep }) => {
      if (ui.generating) throw new Error(t`正在生成，稍后再试`)
      const back = rememberPlace()
      const view = await api(`/api/chats/${chat.id}/hide`, { method: 'POST', body: { nodeIds, hidden, ...(keep === undefined ? {} : { keep }) } })
      if (keep !== undefined && ui.settings) ui.settings.hideKeep = keep
      if (stillOpen(chat.id)) {
        setChat(view)
        back()
      }
    },
    done: text => toast(text, 5000),
    failed: error => toast(error.message, 6000),
  })
})

/** What /hide and /unhide did, said to the player who typed them. */
function hiddenNote({ changed, skipped }, hidden) {
  const done = changed ? (hidden ? t`隐藏了 ${changed} 轮，之后不再发给模型` : t`取消隐藏了 ${changed} 轮`) : hidden ? t`没有要隐藏的回合` : t`没有隐藏着的回合`
  return skipped ? done + t`（${skipped} 轮在上次压缩之前，模型只读剧情存档，没动）` : done
}

// The input box's own commands (shared/slash-names.js) and those registered (web/slash-commands.js): a line starting with
// one of these runs as STscript, as SillyTavern's box does. Anything else starting with a slash (`/me 挥手`) goes to the
// model as written. /continue is send's, typed alone.
const PLAYER_COMMANDS = new Set(TYPED_COMMANDS.filter(name => name !== 'continue'))
const commandTyped = text => /^\/([^\s|]+)/.exec(text)?.[1].toLowerCase() ?? ''
const playerCommand = text => PLAYER_COMMANDS.has(commandTyped(text)) || slashCommands.has(commandTyped(text))
// The text send held back because its command is not up (its frame still loading, its plugin off): sent as words when sent again.
let heldCommand = ''

/** A command of the player's own (the input box, a 快捷回复): never asked about, as a card's would be. */
async function runPlayerSlash(text, writers = []) {
  if (!ui.chat) throw new Error(t`先打开一个对话`)
  // `/hideold` with no number: the 隐藏楼层 window, on the number used last.
  if (/^\/hideold\s*$/i.test(text.trim())) return openHideFloors()
  // Commands plugins put in the input box: only when the player trusts all of them (send checks), and marked as all of
  // theirs (第十三次复核 R2).
  await runFrameSlash(text, { card: ui.chat.cardId, player: true, ...(writers.length ? { writers } : {}) })
}

/** `{{user}}`, `{{char}}`, `{{input}}`, `{{lastMessage}}`… in a card's script; undefined leaves one as written. */
function slashMacro(name) {
  const chat = ui.chat
  const path = chat?.path ?? []
  const said = node => String(node?.role === 'user' ? node?.text ?? '' : node?.display ?? node?.text ?? '')
  switch (name.toLowerCase()) {
    case 'user':
      return chat?.names.user ?? ''
    case 'char':
      return chat?.names.char ?? ''
    case 'input':
      return $('input').value
    case 'lastmessage':
      return said(path.at(-1))
    case 'lastmessageid':
      return String(Math.max(0, path.length - 1))
    case 'lastusermessage':
      return said(path.findLast(node => node.role === 'user'))
    case 'lastcharmessage':
      return said(path.findLast(node => node.role === 'assistant'))
  }
  return undefined
}

/** A command this app does not have: once a page, a notice and a line in 错误日志's operations (which card, which command). */
function skipSlash(name) {
  if (slashSkipped.has(name)) return
  slashSkipped.add(name)
  toast(t`卡片界面用了 /${name}，CicaTavern 没有这个命令，跳过了这一步（其余照常执行）`, 6000)
  fetch('/api/diagnostics/page', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' },
    body: JSON.stringify({ level: 'warn', kind: 'slash', message: `/${name}` }),
  }).catch(() => {})
}

/** /popup, /input, /buttons: a small dialog; resolves to { button, input } (the button's index), or null when closed. */
// /input's answers to the player's own questions, by the question: the next time opens on them (this device, the last 50).
const INPUT_ANSWERS_KEY = 'cicatavern.inputAnswers'
const inputAnswers = new Map((() => {
  try {
    const kept = JSON.parse(localStorage.getItem(INPUT_ANSWERS_KEY))
    return Array.isArray(kept) ? kept.filter(pair => Array.isArray(pair) && pair.every(part => typeof part === 'string')) : []
  } catch {
    return []
  }
})())

function keepInputAnswer(question, answer) {
  inputAnswers.delete(question)
  inputAnswers.set(question, String(answer).slice(0, 2000))
  try {
    localStorage.setItem(INPUT_ANSWERS_KEY, JSON.stringify([...inputAnswers].slice(-50)))
  } catch {
    // Private mode: for this page only.
  }
}

/**
 * A question of a script's (/popup, /input, /buttons): `buttons` in a row, the last the one Enter presses in the
 * field. `number`: the field holds a whole number, moved with − +, ↑ ↓ (Shift: ten) and the wheel. `note`: a line
 * under the field.
 */
function slashDialog({ text, input = null, buttons, number = false, note = '' }) {
  return new Promise(resolve => {
    const field = input === null ? null : el('input', { type: 'text', value: input, ...(number ? { inputmode: 'numeric', class: 'hf-number' } : {}) })
    const step = by => {
      field.value = String(Math.max(0, (Number.parseInt(field.value, 10) || 0) + by))
      field.focus()
    }
    field?.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        finish({ button: buttons.length - 1, input: field.value })
      } else if (number && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault()
        step((event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 10 : 1))
      }
    })
    if (number) {
      field.addEventListener('wheel', event => {
        if (document.activeElement !== field) return
        event.preventDefault()
        step(event.deltaY < 0 ? 1 : -1)
      }, { passive: false })
    }
    const fieldRow = !field ? null : number
      ? el('div', { class: 'hf-stepper slash-dialog-stepper' }, [
          el('button', { type: 'button', class: 'btn hf-step', text: '−', 'aria-label': t`减一`, onclick: () => step(-1) }),
          field,
          el('button', { type: 'button', class: 'btn hf-step', text: '+', 'aria-label': t`加一`, onclick: () => step(1) }),
        ])
      : field
    const dialog = el('dialog', { class: 'dialog slash-dialog' }, [
      el('p', { text }),
      fieldRow,
      note ? el('p', { class: 'slash-dialog-note', text: note }) : null,
      el('div', { class: 'row slash-dialog-actions' }, buttons.map((label, index) => el('button', {
        type: 'button',
        class: index === buttons.length - 1 ? 'btn primary' : 'btn',
        text: label,
        // The answer on the click: a dialog's close event does not come while the page is hidden.
        onclick: () => finish({ button: index, input: field?.value ?? '' }),
      }))),
    ])
    let done = false
    const finish = answer => {
      if (done) return
      done = true
      dialog.close()
      dialog.remove()
      resolve(answer)
    }
    dialog.addEventListener('cancel', () => finish(null))
    document.body.append(dialog)
    dialog.showModal()
    field?.focus()
    field?.select()
  })
}

/** A value as STscript's pipe holds it. */
const asText = value => (value === undefined || value === null ? '' : typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value) : String(value))

// What a card's interface may do without a click (send, call the model, reach an address through the app): asked
// once per card, the answer kept either way; changed in the card's menu (卡片界面权限).
const framePermissions = createFramePermissions(
  (() => {
    try {
      return localStorage
    } catch {
      return null
    }
  })(),
)
const PERMISSION_NOTE = t`\n\n不管允许还是不允许，之后都不再问；要改的话，在角色卡菜单的「卡片界面权限」里改。`
const GLOBAL_PERMISSION_NOTE = t`\n\n不管允许还是不允许，这个脚本之后都不再问，所有对话都照这个来；别的全局脚本各问各的。要改的话，在 设置 → 写作 → 酒馆助手脚本 里这个脚本的「权限」里改。`
const PLUGIN_PERMISSION_NOTE = t`\n\n不管允许还是不允许，这个插件之后都不再问，所有对话都照这个来。要改的话，在 设置 → 更多 → 插件 里这个插件的「权限」里改。`
const PRESET_PERMISSION_NOTE = t`\n\n不管允许还是不允许，之后都不再问，用这个预设的对话都照这个来；要改的话，在「预设」里这个预设的「脚本权限」里改。`
const cardName = cardId => ui.cards.find(c => c.id === cardId)?.name ?? ''

// A preset's scripts (web/card-scripts.js) ask as `preset:<id>`: their answers are kept with the preset on the server
// (GET/PUT /api/presets/:id/script-permissions), so every chat that uses it, on this device or another, goes by them.
// A card's answers do not cover its preset's scripts, nor the other way round. The global scripts ask as `global`,
// their answers kept with them (PUT /api/global-scripts/permissions).
const GLOBAL_OWNER = 'global'
// Each global script asks as itself (global:<name>): allowing one does not allow the others.
const isGlobalOwner = owner => owner === GLOBAL_OWNER || String(owner ?? '').startsWith(`${GLOBAL_OWNER}:`)
const globalScriptOf = owner => String(owner ?? '').slice(GLOBAL_OWNER.length + 1)
const presetOwnerId = owner => /^preset:([\w-]+)$/.exec(String(owner ?? ''))?.[1] ?? null
// 插件 (plans/19 第八节 5; web/plugins.js): global scripts with pages of their own, whose frames ask, keep their answers
// and their storage as the plugin (`plugin:<id>`, from its record: never its name, which a script of the player's could
// have too: the reviewer's 6 on 51e5c05), and may do only what it declared (pluginGate).
const PLUGIN_OWNER = /^plugin:(.+)$/
const pluginsList = () => (Array.isArray(ui.globalScripts?.plugins) ? ui.globalScripts.plugins : [])
const pluginById = id => pluginsList().find(plugin => plugin.id === id) ?? null
/** Whose a frame storage owner key is, as the player knows it: a card's, a plugin's (plugin:<id>), a global script's, else the key. */
const storageOwnerName = owner => cardName(owner) || pluginsList().find(plugin => `plugin:${plugin.id}` === owner)?.name || (isGlobalOwner(owner) && globalScriptOf(owner)) || owner
const pluginOfOwner = owner => {
  const id = PLUGIN_OWNER.exec(String(owner ?? ''))?.[1]
  return id ? pluginById(id) : null
}
/** Who a frame's write is, for the server to keep (专门复核 W1): `plugin:<id>` for a plugin's frame, from its owner (never what it says). */
const pluginWriter = context => {
  const plugin = pluginOfOwner(context?.card)
  // A command from the input box carries who wrote it there too (第十三次复核 R1, R2): one, or a list.
  const all = [...new Set([plugin ? `plugin:${plugin.id}` : null, ...(context?.writers ?? [])].filter(Boolean))]
  if (all.length > 1) return all
  return all[0]
}
// What a plugin may do (shared/abilities.js), as a refusal names it; 'card' is what only a card's own frames may ask.
const PLUGIN_NEED_WORDS = () => {
  const all = abilityWords({ t })
  return { ...Object.fromEntries(ABILITIES.map(code => [code, wordsOf(code, all).short])), card: t`卡自己的功能` }
}
// What each request of a frame needs of its plugin's list: frameNeed (shared/th-api.js, which the workshop's scan reads
// too).
// A plugin's refusals told in the error log once each (plugin and what it tried), so its author can be told.
const pluginRefusalsSeen = new Set()
/** Throws when `owner` is a plugin's frame and its plugin did not declare `need` (`undeclared`), or the player turned it off (`not-allowed`). */
function pluginNeeds(owner, need) {
  const plugin = need ? pluginOfOwner(owner) : null
  if (!plugin || plugin.uses?.includes(need)) return
  // Turned off by the player in its 权限: refused, and said nowhere.
  if (plugin.off?.includes(need)) throw Object.assign(new Error(t`玩家在权限里关掉了插件「${plugin.name}」的「${PLUGIN_NEED_WORDS()[need] ?? need}」，没有执行`), { code: 'not-allowed' })
  const text = t`插件「${plugin.name}」没有声明「${PLUGIN_NEED_WORDS()[need] ?? need}」，没有执行`
  const key = `${plugin.id}|${need}`
  if (!pluginRefusalsSeen.has(key) && pluginRefusalsSeen.size < 200) {
    pluginRefusalsSeen.add(key)
    // Said once on the page too: some calls (an injection) do not wait for an answer, and the plugin says nothing.
    toast(text, 6000)
    fetch('/api/diagnostics/page', { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ kind: t`插件`, message: text }) }).catch(() => {})
  }
  throw Object.assign(new Error(text), { code: 'undeclared' })
}
/**
 * As pluginNeeds, for the frame asking and for every plugin that wrote the command it runs into the input box
 * (context.writers, 第十四次复核 F1): a command put there by a trusted plugin still does only what that plugin declared.
 * One that is gone has nothing declared any more.
 */
function writersNeed(context, need, either = null) {
  const check = owner => (either ? pluginNeedsEither(owner, either) : pluginNeeds(owner, need))
  check(context?.card)
  for (const by of context?.writers ?? []) {
    const plugin = pluginById(by.slice('plugin:'.length))
    if (!plugin) throw new Error(t`往输入框里写这条命令的插件已经卸载，没有执行`)
    check(`plugin:${plugin.id}`)
  }
}
/** As pluginNeeds, for something either of two declared abilities allows (the input box: 改消息 or 自己发送). */
function pluginNeedsEither(owner, needs) {
  const plugin = pluginOfOwner(owner)
  if (!plugin || needs.some(need => plugin.uses?.includes(need))) return
  pluginNeeds(owner, needs.find(need => plugin.off?.includes(need)) ?? needs[0])
}
/** compat.js installFrameBridge asks this before each request of a frame. */
function pluginGate(op, args, context) {
  if (String(op).startsWith('plugin') && !pluginOfOwner(context.card)) throw new Error(t`只有插件能用这个`)
  // The input box takes either of two (第十一次复核 Z2); a script's own variables need nothing.
  const need = frameNeed(op, args)
  if (Array.isArray(need)) return pluginNeedsEither(context.card, need)
  // CicaTavern.navigation, .library and .ui.open say one turned off in their own word (plugin-library.js reach: NOT_ALLOWED).
  if (op === 'pluginReach' && pluginOfOwner(context.card)?.off?.includes(need)) return
  // A declared macro too: kept on the chat and not put in while it is off (card-scripts.mjs applyMacros), there once it is on.
  if (op === 'macroLike' && pluginOfOwner(context.card)?.off?.includes(need)) return
  pluginNeeds(context.card, need)
}
const presetAnswersOf = id => presetAnswers.get(id) ?? cleanEntry(ui.presetDetails.get(id)?.scriptPermissions)
const presetNameOf = owner => ui.presetDetails.get(presetOwnerId(owner))?.name ?? ''
/** Where an owner's answers are kept on the server, and what they are now; null for a card's (kept on this device). */
function keptAnswers(owner) {
  // A plugin's, by its id (scriptPermissions.byPlugin).
  const plugin = pluginOfOwner(owner)
  if (plugin) {
    const keep = saved => {
      const now = ui.globalScripts ?? { helperList: [] }
      ui.globalScripts = { ...now, scriptPermissions: { ...(now.scriptPermissions ?? {}), byPlugin: { ...(now.scriptPermissions?.byPlugin ?? {}), [plugin.id]: saved } } }
    }
    return { url: '/api/global-scripts/permissions', entry: cleanEntry(ui.globalScripts?.scriptPermissions?.byPlugin?.[plugin.id]), keep, body: { plugin: plugin.id } }
  }
  if (PLUGIN_OWNER.test(String(owner ?? ''))) return { url: null, entry: {}, keep: () => {}, gone: true }
  if (isGlobalOwner(owner)) {
    const script = globalScriptOf(owner)
    const keep = saved => {
      const now = ui.globalScripts ?? { helperList: [] }
      ui.globalScripts = { ...now, scriptPermissions: { ...(now.scriptPermissions ?? {}), byScript: { ...(now.scriptPermissions?.byScript ?? {}), [script]: saved } } }
    }
    return { url: '/api/global-scripts/permissions', entry: cleanEntry(ui.globalScripts?.scriptPermissions?.byScript?.[script]), keep, body: { script } }
  }
  const id = presetOwnerId(owner)
  return id ? { url: `/api/presets/${id}/script-permissions`, entry: presetAnswersOf(id), keep: saved => presetAnswers.set(id, cleanEntry(saved)) } : null
}
const scriptPermissions = {
  decision(owner, kind, origin) {
    const kept = keptAnswers(owner)
    return kept ? entryDecision(kept.entry, kind, origin) : framePermissions.decision(owner, kind, origin)
  },
  decide(owner, kind, decision, origin) {
    const kept = keptAnswers(owner)
    if (!kept) return framePermissions.decide(owner, kind, decision, origin)
    // A plugin no longer here: nothing to keep.
    if (kept.gone) return
    kept.keep(decideEntry(kept.entry, kind, decision, origin))
    return api(kept.url, { method: 'PUT', body: { ...(kept.body ?? {}), kind, decision, origin } })
      .then(saved => kept.keep(cleanEntry(saved)))
      .catch(error => toast(error.message, 6000))
  },
  allowedOrigins(owner, kind = 'relay') {
    const kept = keptAnswers(owner)
    if (!kept) return framePermissions.allowedOrigins(owner, kind)
    return Object.entries(kept.entry[kind] ?? {}).filter(([, decision]) => decision === 'allow').map(([origin]) => origin)
  },
  of(owner) {
    const kept = keptAnswers(owner)
    if (!kept) return framePermissions.of(owner)
    const { entry } = kept
    return { send: entry.send, generate: entry.generate, request: entry.request, relay: { ...entry.relay }, local: { ...entry.local }, play: { ...entry.play } }
  },
}

/** Whose code it is, as the player knows it, and its place among the others: the card's first, then the plugins as they are listed, then the extensions. */
const codeOwnerName = owner => (presetOwnerId(owner) ? presetNameOf(owner) : storageOwnerName(owner)) || t`脚本`
const codeOwnerOrder = owner => (owner.startsWith('ext:') ? pluginsList().length : pluginsList().findIndex(plugin => `plugin:${plugin.id}` === owner))
/** Whether it is code of the open chat: its card's, its preset's, or one that is in every chat (a plugin or a global script still here, an extension). */
const codeOwnerHere = owner => {
  if (owner === ui.chat?.cardId || owner.startsWith('ext:')) return true
  if (presetOwnerId(owner)) return presetOwnerId(owner) === ui.chat?.presetId
  if (PLUGIN_OWNER.test(owner)) return Boolean(pluginOfOwner(owner))
  // The second global script of a name runs as 名字#2 (server/card-scripts.mjs uniqueNames).
  const script = globalScriptOf(owner)
  return isGlobalOwner(owner) && (ui.globalScripts?.helperList ?? []).some(({ name }) => name === script || name === script.replace(/#\d+$/, ''))
}

// What a card's or a plugin's code puts on this page: a message's ⋯, by the input box, under a message, a dialog
// (web/frame-ui.js; CicaTavern.ui, plans/80).
function showFrameMenu() { $('frame-menu').hidden = !frameUi.has('chat') && !extensionsUi?.entries('input').length }
const frameUi = initFrameUi({
  el,
  getChat: () => ui.chat,
  transcript: $('transcript'),
  nameOf: codeOwnerName,
  orderOf: codeOwnerOrder,
  steady: change => {
    const box = $('transcript')
    const stay = follow.on && atBottom(box)
    change()
    if (stay) box.scrollTop = box.scrollHeight
  },
  pages: () => pluginsList().filter(plugin => plugin.pages?.page && pluginRunnable(plugin)).map(plugin => ({
    owner: `plugin:${plugin.id}`, label: plugin.pages.page.title || t`打开页面`, open: guard(async () => (await loadPlugins()).openWhole(plugin.id)),
  })),
  onMenu: showFrameMenu,
  showMessage: nodeId => !vnUi.isOn(ui.chat?.cardId) && showMessage(nodeId),
})
$('frame-menu').addEventListener('click', event => popMenu(event.currentTarget, [...frameUi.entries('chat'), ...(extensionsUi?.entries('input') ?? [])], { sheet: true, title: t`插件`, left: true }))
/** The words the player has selected in a message; '' when none, or some of another's. */
function selectedIn(article) {
  const picked = getSelection()
  if (!article || !picked?.rangeCount || picked.isCollapsed || !article.contains(picked.anchorNode) || !article.contains(picked.focusNode)) return ''
  return picked.toString().trim().slice(0, 20000)
}

// Before this version a card from the workshop was asked about each time it changed a preset, and the player's 不允许 was
// kept (its 卡片界面权限): it still holds.
function presetDenied(method, owner) {
  if (API_NEEDS[method] !== 'presets' || !LIBRARY_WRITES.includes(method) || scriptPermissions.decision(owner, 'preset') !== 'deny') return
  throw Object.assign(new Error(t`你没有允许「${codeOwnerName(owner)}」改预设`), { code: 'not-allowed' })
}

/** Whether this plugin may do on the open chat's card what cannot be taken back (plans/81): asked at the player's first press of it there; a yes is kept, a no is for this once. */
async function playAllowed(plugin, doing) {
  const owner = `plugin:${plugin.id}`
  const { cardId } = ui.chat
  const decided = scriptPermissions.decision(owner, 'play', cardId)
  if (decided) return decided === 'allow'
  const yes = await new Promise(resolve => {
    const box = el('dialog', { class: 'dialog ws-choice play-ask' })
    const pick = value => () => { resolve(value); box.close() }
    box.append(
      el('h2', { text: t`让「${plugin.name}」替你做撤不回来的事？` }),
      el('p', { text: t`这一次是：${doing}。打烊、招人、请人离开、派活、表白这类事，做了就撤不回来。` }),
      el('p', { class: 'hint', text: t`允许后，在「${cardName(cardId)}」里不再问。只有你在这个插件里亲手点的才算数，它自己做不了。要改的话，在 设置 → 更多 → 插件 里这个插件的「权限」里改。` }),
      el('div', { class: 'row ws-actions' }, [
        el('button', { type: 'button', class: 'btn primary', text: t`允许`, onclick: pick(true) }),
        el('button', { type: 'button', class: 'btn ghost', text: t`这次不要`, onclick: pick(false) }),
      ]),
    )
    box.addEventListener('close', () => { resolve(false); box.remove() })
    document.body.append(box)
    box.showModal()
  })
  if (yes) scriptPermissions.decide(owner, 'play', 'allow', cardId)
  return yes
}

/** The player's answer for this card (or preset, or the global scripts): asked the first time, then kept (a no as well). */
function permitted(cardId, kind, question, origin) {
  const decided = scriptPermissions.decision(cardId, kind, origin)
  if (decided) return decided === 'allow'
  const yes = confirm(question + (pluginOfOwner(cardId) ? PLUGIN_PERMISSION_NOTE : isGlobalOwner(cardId) ? GLOBAL_PERMISSION_NOTE : presetOwnerId(cardId) ? PRESET_PERMISSION_NOTE : PERMISSION_NOTE))
  scriptPermissions.decide(cardId, kind, yes ? 'allow' : 'deny', origin)
  return yes
}

/** Whether a frame's owner may call the model by itself (generate, CicaTavern.model): one answer for both, asked once. */
function mayGenerate(cardId) {
  const plugin = pluginOfOwner(cardId)
  if (plugin) return permitted(cardId, 'generate', t`插件「${pluginOfOwner(cardId).name}」想自己调用模型，每次都按一次对话计费。\n\n允许这个插件这样做吗？（它在服务器上运行的部分也照这个来）`)
  if (isGlobalOwner(cardId)) return permitted(cardId, 'generate', t`全局脚本「${globalScriptOf(cardId)}」想自己调用模型，每次都按一次对话计费。\n\n允许这个脚本这样做吗？（它在服务器上运行的部分也照这个来）`)
  if (presetOwnerId(cardId)) return permitted(cardId, 'generate', t`预设「${presetNameOf(cardId)}」的酒馆助手脚本想自己调用模型，每次都按一次对话计费。\n\n允许这个预设的脚本这样做吗？（预设里在服务器上运行的脚本也照这个来）`)
  return permitted(cardId, 'generate', t`「${cardName(cardId)}」的卡片界面想自己调用模型（比如生成角色信息），每次都按一次对话计费。\n\n允许这张卡这样做吗？`)
}

/** What the code hears when it may not. */
const notGenerating = cardId => (pluginOfOwner(cardId) ? t`用户没有允许这个插件调用模型`
  : isGlobalOwner(cardId) ? t`用户没有允许全局脚本调用模型`
    : presetOwnerId(cardId) ? t`用户没有允许这个预设的脚本调用模型`
      : t`用户没有允许这张卡调用模型`)

// Model calls card frames make (generate / generateRaw): allowed per card, one at a time, at most ten a minute.
const GENERATE_PER_MINUTE = 10
const frameGenerations = new Map() // generation id → AbortController
const frameGenerationTimes = []

// A card frame's own API call the browser could not make, made from the app instead (server/relay.mjs): allowed
// per card and address, asked once. An address on this computer or the local network is allowed as one besides
// (the server says when an address leads there, whatever its name).
const relayQuiet = new Set() // cards told no about an address: not asked about others until the page is opened again
const frameFetches = new Map() // relay id → AbortController
// The frame each relayed call and model call came from: they end with it (the chat drawn again, another opened),
// as nobody is left to read them, and a model call stops being billed (watchCallFrames).
const callFrames = new WeakMap() // AbortController → frame id

function watchCallFrames() {
  const gone = id => !document.querySelector(`iframe[data-frame="${CSS.escape(id)}"]`)
  new MutationObserver(() => {
    const asked = frameApi.controllers()
    if (!frameGenerations.size && !frameFetches.size && !asked.length) return
    for (const controller of [...frameGenerations.values(), ...frameFetches.values(), ...asked]) {
      const frame = callFrames.get(controller)
      if (frame && gone(frame)) controller.abort()
    }
  }).observe(document.body, { childList: true, subtree: true })
}
// This computer or the local network by its name: warned of in the first question (the server checks every address).
/**
 * A card frame's policy stopped something (render.js framePolicy): a card from the workshop reaching an address it did not
 * declare. Told in the error log once per card and address, so its author can be told.
 */
const blockedSeen = new Set()
function frameBlocked({ card, blocked, directive }) {
  let where = blocked
  let host = ''
  try {
    ({ origin: where, hostname: host } = new URL(blocked))
  } catch {}
  // The browser's block and the relay's refusal of the same call: one line.
  const key = `${card}|${where}`
  if (!card || blockedSeen.has(key) || blockedSeen.size > 200) return
  // An address the plugin did declare, its 联网 turned off by the player: as they set it, so said nowhere.
  if (pluginOfOwner(card)?.offHosts?.includes(host)) return
  blockedSeen.add(key)
  fetch('/api/diagnostics/page', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' },
    body: JSON.stringify(pluginOfOwner(card)
      ? { kind: t`插件`, message: t`插件「${pluginOfOwner(card).name}」要连接 ${blocked || t`（没写地址）`}，它没有写这个地址，已经拦下（${directive}）` }
      : { kind: t`卡片界面联网`, message: t`「${cardName(card)}」要连接 ${blocked || t`（没写地址）`}，这张卡在工坊里没有写这个地址，已经拦下（${directive}）` }),
  }).catch(() => {})
}

const LOCAL_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[?::1\]?$|\[?f[cd][0-9a-f]{2}:)/i

function relayTargetOf(url) {
  try {
    return new URL(url)
  } catch {
    throw new Error(t`地址不对`)
  }
}

const relayRefusal = (target, owner) => new Error(pluginOfOwner(owner) ? t`没有允许插件「${pluginOfOwner(owner).name}」经 CicaTavern 连接 ${target.origin}` : isGlobalOwner(owner) ? t`没有允许全局脚本经 CicaTavern 连接 ${target.origin}` : presetOwnerId(owner) ? t`没有允许这个预设的脚本经 CicaTavern 连接 ${target.origin}` : t`没有允许这张卡经 CicaTavern 连接 ${target.origin}`)

/**
 * Asks once per card and address whether the app may make a card frame's calls there, and keeps the answer; throws
 * on a no. A card told no is not asked about other addresses until the page is opened again (one card trying
 * address after address would keep the player answering). A plugin is not asked about: it reaches only what it
 * declared, unless the player said no.
 */
function askRelay(cardId, target) {
  // A card from the workshop goes only where the workshop listed for it, through the app as well (plans/19 第八节 2).
  const plugin = pluginOfOwner(cardId)
  if (plugin) {
    pluginNeeds(cardId, 'net')
    if (!plugin.hosts.includes(target.hostname.toLowerCase())) {
      frameBlocked({ card: cardId, blocked: target.origin, directive: 'relay' })
      throw new Error(t`插件「${plugin.name}」没有写要连接 ${target.origin}，没有连`)
    }
  }
  const hosts = ui.cards.find(card => card.id === cardId)?.workshopHosts
  if (Array.isArray(hosts) && !hosts.includes(target.hostname.toLowerCase())) {
    frameBlocked({ card: cardId, blocked: target.origin, directive: 'relay' })
    throw new Error(t`「${cardName(cardId)}」在工坊里没有写要连接 ${target.origin}，没有连`)
  }
  const decided = scriptPermissions.decision(cardId, 'relay', target.origin)
  if (decided === 'allow') return
  // An address the plugin declared was listed when it was installed: not asked about. A no the player gave it stays one.
  if (plugin && !decided) {
    scriptPermissions.decide(cardId, 'relay', 'allow', target.origin)
    return broadcastRelay(scriptPermissions.allowedOrigins(cardId), cardId)
  }
  if (decided === 'deny' || relayQuiet.has(cardId)) throw relayRefusal(target, cardId)
  const local = LOCAL_HOST.test(target.hostname)
  const how = local ? t`会直接连过去，不走应用的网络代理；` : t`会走应用的网络代理；`
  const warning = local ? t`\n\n这是这台电脑或局域网里的地址：只有你知道那里是什么服务时才允许。` : ''
  const question = isGlobalOwner(cardId)
    ? t`全局脚本「${globalScriptOf(cardId)}」要连接 ${target.origin}，浏览器直接连没有连上（多半是对方不让网页直接调用，或者网页够不着这个地址）。\n\n改由 CicaTavern 替它连接吗？${how}脚本发出的内容（包括它自己的 API Key）会经过 CicaTavern 发到这个地址。${warning}`
    : presetOwnerId(cardId)
    ? t`预设「${presetNameOf(cardId)}」的酒馆助手脚本要连接 ${target.origin}，浏览器直接连没有连上（多半是对方不让网页直接调用，或者网页够不着这个地址）。\n\n改由 CicaTavern 替它连接吗？${how}脚本发出的内容（包括它自己的 API Key）会经过 CicaTavern 发到这个地址。${warning}`
    : t`「${cardName(cardId)}」的卡片界面要连接 ${target.origin}，浏览器直接连没有连上（多半是对方不让网页直接调用，或者网页够不着这个地址）。\n\n改由 CicaTavern 替它连接吗？${how}卡片界面发出的内容（包括它自己的 API Key）会经过 CicaTavern 发到这个地址。${warning}`
  if (!permitted(cardId, 'relay', question, target.origin)) {
    relayQuiet.add(cardId)
    throw relayRefusal(target, cardId)
  }
  // Frames already open learn it too: their next call goes through the app at once.
  broadcastRelay(scriptPermissions.allowedOrigins(cardId), cardId)
}

/** Whether the player let this card reach `target` knowing it is on this computer or the local network. */
const relayLocalAllowed = (cardId, target) =>
  scriptPermissions.decision(cardId, 'local', target.origin) === 'allow' || (LOCAL_HOST.test(target.hostname) && scriptPermissions.decision(cardId, 'relay', target.origin) === 'allow')

/**
 * The server found `target` on this computer or the local network, or could not tell where it leads
 * (`unverified`: fake-IP DNS, or a name only the proxy knows): asked once more, as such, and kept.
 */
function askRelayLocal(cardId, target, unverified = false) {
  const name = cardName(cardId)
  const preset = presetNameOf(cardId)
  const plugin = pluginOfOwner(cardId)
  // An address the plugin declared (askRelay) that only the player's proxy or TUN can look up: nothing says it is local,
  // so there is nothing new to ask. A no given before stays one.
  if (plugin && unverified && scriptPermissions.decision(cardId, 'local', target.origin) !== 'deny') return
  const question = plugin
    ? t`插件「${plugin.name}」要连接的 ${target.origin} 是这台电脑或局域网里的地址。\n\n只有你知道那里是什么服务时才允许：允许后，它能读到那个服务的回答。`
    : isGlobalOwner(cardId)
    ? unverified
      ? t`全局脚本「${globalScriptOf(cardId)}」要连接的 ${target.origin}，CicaTavern 查不到它实际指向哪里（网络代理或 TUN 模式接管了域名解析），它也可能是这台电脑或局域网里的服务。\n\n只有你信任这个脚本和这个地址时才允许：允许后，它能读到那里的回答。`
      : t`全局脚本「${globalScriptOf(cardId)}」要连接的 ${target.origin} 是这台电脑或局域网里的地址。\n\n只有你知道那里是什么服务时才允许：允许后，它能读到那个服务的回答。`
    : presetOwnerId(cardId)
    ? unverified
      ? t`预设「${preset}」的酒馆助手脚本要连接的 ${target.origin}，CicaTavern 查不到它实际指向哪里（网络代理或 TUN 模式接管了域名解析），它也可能是这台电脑或局域网里的服务。\n\n只有你信任这个预设和这个地址时才允许：允许后，它的脚本能读到那里的回答。`
      : t`预设「${preset}」的酒馆助手脚本要连接的 ${target.origin} 是这台电脑或局域网里的地址。\n\n只有你知道那里是什么服务时才允许：允许后，它的脚本能读到那个服务的回答。`
    : unverified
    ? t`「${name}」的卡片界面要连接的 ${target.origin}，CicaTavern 查不到它实际指向哪里（网络代理或 TUN 模式接管了域名解析），它也可能是这台电脑或局域网里的服务。\n\n只有你信任这张卡和这个地址时才允许：允许后，这张卡能读到那里的回答。`
    : t`「${name}」的卡片界面要连接的 ${target.origin} 是这台电脑或局域网里的地址。\n\n只有你知道那里是什么服务时才允许：允许后，这张卡能读到那个服务的回答。`
  if (!permitted(cardId, 'local', question, target.origin)) throw relayRefusal(target, cardId)
}

/** The API's own headers, which the server sends as data (x-relay-headers) so that none of them acts on this app. */
function relayedHeaders(res) {
  try {
    const list = JSON.parse(decodeURIComponent(res.headers.get('x-relay-headers') ?? '[]'))
    return Array.isArray(list) ? list.filter(pair => Array.isArray(pair) && pair.length === 2 && pair.every(part => typeof part === 'string')) : []
  } catch {
    return []
  }
}

/** Bytes as base64, in slices (a spread of a large array overflows the stack). */
function base64Of(bytes) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

// 试招's tiers a card may ask for (CicaTavern.spar opts.tier); a 擒技 needs one above 杂兵.
const SPAR_TIERS = ['normal', 'elite', 'boss']

/** Why a card's page cannot have a 切磋 now, or '' when it can: its own card's chat, full rules, one of the bestiary, nothing under way. */
function sparRefusal(chat, name, context) {
  if (!chat) return t`没有打开的对话`
  const why = rulesRunning() && rules.cardId === chat.cardId ? rules.play.sparRefused(rules.book, name, { ownCard: !context.card || context.card === chat.cardId || Boolean(pluginOfOwner(context.card)), plugin: Boolean(pluginOfOwner(context.card)), busy: ui.generating || Boolean(fightOn) }) : 'rules'
  if (why === 'card') return t`只有这张卡自己的界面能发起切磋`
  if (why === 'closed') return t`这张卡不让插件操作它的游戏`
  if (why === 'rules') return t`要开着完整的游戏规则才能切磋`
  if (why === 'foe') return t`「${name}」不在敌人图鉴里`
  if (why === 'busy') return fightOn ? t`正在战斗，打完再说` : t`正在生成，稍后再试`
  return ''
}

/** Whether a frame may act on the open chat's game (plans/81): its card's own; a plugin's, unless the card's `book` says plugins only read. */
const mayPlay = (context, chat, book) => !context.card || context.card === chat.cardId || Boolean(pluginOfOwner(context.card) && book.plugins !== false)
/** An operation as it is queued for the player to see: `by`, the plugin that asked, never what the frame says. */
function queuedOp({ by: _said, ...op }, context) {
  const plugin = pluginOfOwner(context.card)
  return plugin ? { ...op, by: plugin.name } : op
}

// The commands cards, plugins and extensions register (web/slash-commands.js). An extension registers its own with
// slashCommands.register({ owner: `ext:${id}`, from: its name, name, help, aliases, args, run }) → remove.
const slashCommands = initSlashCommands({ nameOf: codeOwnerName, orderOf: codeOwnerOrder, belongs: codeOwnerHere, pressed: pressedFor, log: message => {
  fetch('/api/diagnostics/page', { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ kind: t`斜杠命令`, message }) }).catch(() => {})
} })
const slashList = initSlashList({ el, input: $('input'), box: document.querySelector('.composer-box'), commands: slashCommands.list, onChange: slashCommands.onChange, ready: () => Boolean(ui.chat), zoom: pageZoom })

/** The page's answers to what card frames ask for (web/compat.js installFrameBridge). */
// A frame's change is saved to the chat it was drawn in; what comes back is shown only while that chat is still
// the open one (the player may have opened another meanwhile, and the next message would go to the wrong chat).
const stillOpen = chatId => ui.chat?.id === chatId

// The own event names the scripts on the server of a chat's card and preset listen for, by card and preset (asked at
// most once a minute).
const scriptEventLists = new Map()
function ownScriptEvents(chat) {
  const key = `${chat.cardId}|${chat.presetId ?? ''}`
  const kept = scriptEventLists.get(key)
  if (kept && Date.now() - kept.at < 60_000) return kept.events
  const events = api(`/api/cards/${chat.cardId}/script-events?presetId=${encodeURIComponent(chat.presetId ?? '')}`).then(answer => answer.events ?? []).catch(() => [])
  scriptEventLists.set(key, { at: Date.now(), events })
  return events
}

/** What the card's scripts on the server said (their toastr) and played (their audio calls), after a turn or an event. */
function showScriptNotes(notes) {
  const list = Array.isArray(notes) ? notes : []
  for (const note of list) if (note.level === 'audio' && note.audio) cardAudio(note.audio, note.plugin ? `plugin:${note.plugin}` : '')
  for (const note of list.filter(item => item.level !== 'audio' && item.text).slice(0, 3)) toast(note.text, 5000)
}

/**
 * A card event to its scripts on the server (a frame's own event, or a 脚本按钮 of a script run there).
 * @param redraw - draw the chat again with what they changed (a button's press: no frame of the chat asked, so none
 *   starts over, and a status bar written with variable macros shows the new values).
 */
async function sendScriptEvent(type, args = [], { redraw = false, owner = null } = {}) {
  const chat = ui.chat
  if (!chat) return
  if (ui.generating) return toast(t`正在生成，稍后再试`)
  const chatId = chat.id
  const answer = await api(`/api/chats/${chatId}/script-event`, { method: 'POST', body: { type, args, ...(owner ? { owner } : {}) } }).catch(error => (toast(error.message, 6000), null))
  if (!answer?.handled) return
  showScriptNotes(answer.notes)
  if (!stillOpen(chatId)) return
  if (redraw) return setChat(answer.chat)
  await publishView(answer.chat, fresh => {
    ui.chat = fresh
    renderSide()
    broadcastState(fresh.state ?? {})
    framesHeardState(fresh)
    gameStateChanged()
  })
}

// The cloud voice services, as the question before a plugin's first reading names them (web/media.js lists them).
const VOICE_SERVICE_NAMES = () => ({ openai: t`供应商的朗读接口`, fish: 'Fish Audio', minimax: 'MiniMax', moss: 'MOSS', qwen: t`通义千问朗读`, gemini: t`Gemini 朗读` })
// What CicaTavern.help() lists of the CicaTavern object, read once (frameHandlers.help).
let frameHelpApis = null
const frameApi = initFrameApi({
  api, el, toast,
  chat: () => ui.chat,
  plugin: owner => pluginOfOwner(owner),
  mayCall: mayGenerate, notAllowed: notGenerating,
  nameOf: owner => {
    const plugin = pluginOfOwner(owner)
    return plugin ? t`插件「${plugin.name}」` : t`卡片界面`
  },
  models: () => ui.models.filter(model => model.id.includes('/')),
  stream: (chatId, body, signal, onDelta) => streamFrameGeneration(chatId, body, signal, onDelta, true),
  callFrame: (controller, frame) => callFrames.set(controller, frame),
  writers: writersBody,
  busy: () => ui.generating,
  reload: async (chatId, nodeId) => {
    const view = await api(`/api/chats/${chatId}`)
    if (stillOpen(chatId)) await publishMessage(view, TAVERN_EVENTS.MESSAGE_SWIPED, nodeId)
  },
  changed: async () => globalScriptsChanged(await api('/api/global-scripts')),
  library: answerLibrary,
  undone: async answer => {
    if (answer.chat && stillOpen(answer.chat.id)) setChat(answer.chat)
    await libraryChanged([...(answer.change?.items ?? []), ...answer.restored].map(item => item.key))
  },
})
const frameHandlers = {
  ...frameUi.handlers,
  ...slashCommands.handlers,
  // A card frame's own event (compat.js eventEmit, a status bar's 重随): to the card's scripts on the server when
  // they listen for it. What they make of the latest floor's variables is saved, and the frames follow it.
  async scriptEvent({ type, args }, context = {}) {
    const chat = ui.chat
    // From a frame of this chat's card, or of a script of its preset or a global one.
    if (!chat || (context.card && context.card !== chat.cardId && context.card !== `preset:${chat.presetId}` && !isGlobalOwner(context.card) && !pluginOfOwner(context.card))) return
    // The scripts on the page that listen for it (the preset's and the card's), then those on the server.
    await cardScriptsUi?.deliver(type, args, context.frame)
    if (!(await ownScriptEvents(chat)).includes(type)) return
    await sendScriptEvent(type, args)
  },
  // SillyTavern's events around a turn's request (web/request-scripts.js): a frame that listens for them, and its answers.
  requestEars: (on, frame) => requestScripts.listens(frame, on),
  requestAnswer: (answer, frame) => requestScripts.answered(frame, answer),
  // Tavern Helper's getChatHistoryBrief and getChatHistoryDetail: this card's chats, as SillyTavern lists its files.
  async chatHistory({ action, files = [] }) {
    const cardId = ui.chat?.cardId
    if (!cardId) return null
    const chats = await api(`/api/chats?cardId=${cardId}`)
    // Two chats may have one title: the later ones are told apart by their id.
    const names = new Map()
    for (const chat of chats) names.set(names.has(`${chat.title}.jsonl`) ? `${chat.title} · ${chat.id}.jsonl` : `${chat.title}.jsonl`, chat)
    if (action === 'list') return [...names].map(([file_name, chat]) => ({ file_name, chat_items: chat.turns * 2 + 1, mes: chat.preview, last_mes: chat.updatedAt }))
    const out = {}
    for (const name of files) {
      const found = names.get(name) ?? names.get(`${name}.jsonl`)
      if (!found) continue
      const view = await api(`/api/chats/${found.id}`)
      out[name] = view.path.filter(node => !node.deleted).map(node => ({ name: node.role === 'user' ? view.names.user : view.names.char, is_user: node.role === 'user', is_system: Boolean(node.hidden), mes: node.raw ?? node.text ?? '', send_date: node.createdAt ?? '' }))
    }
    return out
  },
  // A frame's Tavern Helper regex functions (the chat's, changed for it only): a replacement draws the chat again.
  async regex(args, context = {}) {
    if (!ui.chat) throw new Error(t`没有打开的对话`)
    const chatId = ui.chat.id
    const { by: _said, ...asked } = args ?? {}
    const answer = await api(`/api/chats/${chatId}/regexes`, { method: 'POST', body: { ...asked, by: writersBody(context) } })
    if (answer.chat && stillOpen(chatId)) setChat(answer.chat)
    return answer.value
  },
  // A card's own button for the 随身册: it opens where there is one, and says so where there is none.
  async openSlab(args, context = {}) {
    if (context.clicked !== true || (pluginOfOwner(context.card) && rules.book?.plugins === false)) return false
    if (!slabContext() || fightOn) { toast(t`现在打不开：要开着游戏规则，而且不在战斗里`); return false }
    if (!slab) { slabAsked = false; await refreshSlab() }
    slab?.open()
    return Boolean(slab)
  },
  // CicaTavern.simAct(op) from the card's own page, or a plugin's (plans/81): one thing done on the 模拟经营 board, queued as a click on it is, for the
  // player to see and take back. What cannot be taken back, or closes the day, takes the player's own press, one for each,
  // and a plugin's asks once for this card. → whether it was done.
  async simAct({ op }, context = {}) {
    const chat = ui.chat
    if (!chat || !simRunning() || sim.cardId !== chat.cardId || ui.generating || !mayPlay(context, chat, sim.book)) return false
    const may = () => sim.mod.mayAct(ui.chat, sim.book, simQueueOf(ui.chat), op, simSourcesFor(ui.chat))
    if (!may()) return false
    const plugin = pluginOfOwner(context.card)
    if (!sim.mod.takesPress(op, sim.book, Boolean(plugin))) {
      setSimQueue(chat, [...simQueueOf(chat), queuedOp(op, context)])
      return true
    }
    if (context.clicked !== true || !takePress(context.card)) return false
    if (plugin && !(await playAllowed(plugin, sim.mod.wordsOfOp(op, sim.book)))) return false
    // The question may have stood a while.
    if (ui.chat?.id !== chat.id || !simRunning() || sim.cardId !== chat.cardId || ui.generating || !may()) return false
    return Boolean(await sim.board?.act(queuedOp(op, context)))
  },
  // 群像 (plans/30): CicaTavern.switchHero(name) from the card's own page: the switch goes with the next turn, as one made
  // in the 游戏菜单, and the rules move the variables then. → whether it was taken.
  switchHero({ name }, context = {}) {
    const chat = ui.chat
    if (!chat || !rulesRunning() || rules.cardId !== chat.cardId || !mayPlay(context, chat, rules.book)) return false
    const said = String(name ?? '').trim()
    const sheet = rules.play.sheetFor(chat, rules.book, queueOf(chat))
    if (!sheet.hero || said === sheet.hero || !rules.play.rosterOf(sheet).includes(said)) return false
    setQueue(chat, [...queueOf(chat), queuedOp({ op: 'hero', name: said }, context)])
    bagView?.refresh(chat)
    return true
  },
  /**
   * 切磋 (CicaTavern.spar): a bout with one of the bestiary, asked for by the card's page. → { ok, error? }
   * The story's: a turn sent as if typed, the server asking the model for 【战斗|名字:精英|切磋】 and putting it on if
   * the reply leaves it out, so the fight always opens. `practice` (试招): the fight screen at once, nothing sent or kept.
   */
  async spar(args, context = {}) {
    const chat = ui.chat
    const name = typeof args.name === 'string' ? args.name.trim() : ''
    const refused = sparRefusal(chat, name, context)
    if (refused) return { ok: false, error: refused }
    if (args.practice === true) {
      if (context.clicked !== true) return { ok: false, error: t`试招要先在界面里点一下才能开始` }
      await practiceFight(chat, name, SPAR_TIERS.includes(args.tier) ? args.tier : 'elite')
      return { ok: true }
    }
    if (pendingGate(chat)) return { ok: false, error: t`故事正停在一个检定或战斗上，先把它了结` }
    frameMaySend(context)
    const parentId = tipId()
    const said = zh`（切磋）找${name}切磋一场，点到为止。`
    const ops = queueToSend(chat, parentId)
    if (ops.length) markQueueSent(chat)
    const ok = await generate('turn', { parentId, input: said, marks: vnUi.marks(chat), game: { ops, spar: name } }, said, null)
    return ok ? { ok: true } : { ok: false, error: t`没有发出去` }
  },
  // Tavern Helper's audio calls from a frame: the page's player for card scripts.
  audio: (args, { card }) => cardAudio(args, card),
  // injectPrompts / uninjectPrompts in a frame: kept on the chat for its next turns (server/injections.mjs).
  // Each kept with whose it is, from the frame's owner (never what its script says): a plugin turned off or uninstalled
  // takes its own out of every chat (server/injections.mjs dropInjections).
  async inject({ prompts, once, uninject }, context = {}) {
    if (!ui.chat) throw new Error(t`没有打开的对话`)
    const owner = String(context?.card ?? '')
    const card = owner || context?.cardId || ui.chat.cardId
    const from = /^(plugin|preset|global):/.test(owner) ? owner : card ? `card:${card}` : null
    await api(`/api/chats/${ui.chat.id}/injections`, { method: 'POST', body: Array.isArray(uninject) ? { uninject } : { prompts, once: once === true, ...(from ? { from } : {}) } })
  },
  // A script frame of 脚本按钮 has something to show, or nothing more (web/card-scripts.js).
  scriptView: (view, context) => cardScriptsUi?.scriptView(view, context),
  scriptKey: (key, context) => cardScriptsUi?.scriptKey(key, context),
  scriptError: (error, context) => cardScriptsUi?.scriptError(error, context),
  reloadScripts: context => cardScriptsUi?.reloadScripts(context),
  // The latest floor's variables (Mvu.replaceMvuData, replaceVariables on the message): saved as 编辑状态 saves
  // them, without drawing the chat again (the frame that wrote them would start over).
  async state({ state }, context = {}) {
    if (!ui.chat) throw new Error(t`没有打开的对话`)
    const chatId = ui.chat.id
    const view = await api(`/api/chats/${chatId}/state`, { method: 'PUT', body: { state, by: writersBody(context) } })
    if (!stillOpen(chatId)) return
    await publishView(view, fresh => {
      ui.chat = fresh
      renderSide()
      broadcastState(fresh.state ?? state, context.window)
      framesHeardState(fresh)
      gameStateChanged()
    })
  },
  // A frame sends the keys it changed (set / unset), saved over what is saved now: another frame's or a
  // template's keys stay. Without them (an older frame), the whole value as before.
  async chatVars({ value, set, unset }, context = {}) {
    if (!ui.chat) throw new Error(t`没有打开的对话`)
    const chatId = ui.chat.id
    const body = { ...(set || unset ? { set, unset } : { vars: value }), by: writersBody(context) }
    const { vars, updatedAt } = await api(`/api/chats/${chatId}/frame-vars`, { method: 'PUT', body })
    if (stillOpen(chatId)) {
      ui.chat.frameVars = vars
      if (updatedAt) ui.chat.updatedAt = updatedAt
      viewOrder.touch()
      broadcastChatVars(vars)
    }
    if (ui.frameInfo?.chatId === chatId) ui.frameInfo.vars = vars
  },
  async globalVars(value, patch = null, context = {}) {
    // A plugin's: every chat's cards may read them, so the server keeps that it wrote them (第九次复核 X2).
    const saved = await api('/api/settings', { method: 'PUT', body: { ...(patch ? { globalVarsPatch: patch } : { globalVars: value }), by: writersBody(context) } })
    if (saved?.pluginWriters) takeWriters(saved.pluginWriters, saved.pluginWritersStamp)
    if (ui.frameInfo) ui.frameInfo.globalVars = saved?.globalVars ?? value
  },
  mvuParse: ({ text, state }) => api('/api/mvu/parse', { method: 'POST', body: { text, state } }),
  // EjsTemplate: rendered at the frame's floor as what messages show is (楼层渲染), or only checked.
  async ejs({ code, messageId, check }) {
    if (check) return api('/api/ejs/check', { method: 'POST', body: { code } })
    const node = ui.chat?.path[Number(messageId)] ?? ui.chat?.path.at(-1)
    if (!node) throw new Error(t`没有打开的对话`)
    const { texts, errors } = await api(`/api/chats/${ui.chat.id}/display-render`, { method: 'POST', body: { nodeId: node.id, texts: [code] } })
    if (errors?.length) throw new Error(errors[0].error)
    return { text: texts[0] }
  },
  async editMessage({ messageId, text }, context = {}) {
    const node = ui.chat?.path[messageId]
    if (!node) throw new Error(t`没有这一楼`)
    // Held here too, not only in the frame's own script (which a card can go round): its own floor or the latest.
    if (messageId !== ui.chat.path.length - 1 && node.id !== context.node) throw new Error(t`只能改这个界面所在的楼层或最新一楼`)
    if (ui.generating) throw new Error(t`正在生成，稍后再试`)
    const chatId = ui.chat.id
    const view = await api(`/api/chats/${chatId}/messages/${node.id}`, { method: 'PUT', body: { text: String(text ?? ''), by: writersBody(context) } })
    if (stillOpen(chatId)) await publishMessage(view, TAVERN_EVENTS.MESSAGE_EDITED, node.id)
  },
  // The character's messages are added to the end of the latest reply (a subscription session can only carry on
  // from replies it wrote); the player's go into the input box for the card's /trigger.
  async createMessages({ messages }, context = {}) {
    if (!ui.chat) throw new Error(t`没有打开的对话`)
    const list = Array.isArray(messages) ? messages : []
    const said = list.filter(m => m.role === 'user').map(m => String(m.text ?? '')).join('\n\n')
    const told = list.filter(m => m.role !== 'user').map(m => String(m.text ?? '')).filter(Boolean).join('\n\n')
    if (told) {
      const tip = ui.chat.path.at(-1)
      if (tip?.role !== 'assistant') throw new Error(t`最新一楼不是角色的回复`)
      if (ui.generating) throw new Error(t`正在生成，稍后再试`)
      // Drawn again in place: the frame that asked (usually in this very reply) keeps running.
      const chatId = ui.chat.id
      const view = await api(`/api/chats/${chatId}/messages/${tip.id}`, { method: 'PUT', body: { text: `${(tip.raw ?? tip.text ?? '').trimEnd()}\n\n${told}`, by: writersBody(context) } })
      if (!stillOpen(chatId)) return
      await publishView(view, fresh => {
        ui.chat = fresh
        redrawMessage(tip.id)
        renderSide()
        if (vnUi.isOn(fresh.cardId)) vnUi.render(fresh)
      })
      if (!stillOpen(chatId)) return
    }
    if (said) putDraft(said, { context, focus: false })
  },
  // Only the last floors, folded away as 回滚 does (「恢复」 brings them back).
  async deleteMessages({ ids }) {
    if (!ui.chat || ui.generating) throw new Error(t`正在生成，稍后再试`)
    const last = ui.chat.path.length - 1
    const wanted = [...new Set((ids ?? []).map(Number))].sort((a, b) => a - b)
    if (!wanted.length) return
    if (wanted.some((id, i) => id !== last - (wanted.length - 1) + i) || wanted[0] < 1) throw new Error(t`只能删掉最后的几楼`)
    let keep = wanted[0] - 1
    if (ui.chat.path[keep]?.role === 'user') keep -= 1
    const chatId = ui.chat.id
    const view = await api(`/api/chats/${chatId}/rollback`, { method: 'POST', body: { nodeId: ui.chat.path[Math.max(0, keep)].id } })
    if (stillOpen(chatId)) setChat(view)
  },
  async worldbook(args) {
    if (!ui.chat) throw new Error(t`没有打开的对话`)
    const chatId = ui.chat.id
    const { entries, prefix, created, name, updatedAt } = await api(`/api/chats/${chatId}/worldbook`, { method: args.action === 'get' ? 'POST' : 'PUT', body: args })
    // Its own save, not a change from elsewhere (applyChanges): the chat is not drawn again, the frame that wrote stays.
    if (updatedAt && stillOpen(chatId)) {
      ui.chat.updatedAt = updatedAt
      viewOrder.touch()
    }
    if (args.action === 'bind') {
      if (ui.frameInfo?.chatId === ui.chat.id && ui.frameInfo.books) ui.frameInfo.books.bound = String(args.name ?? '')
      return true
    }
    if (args.action === 'chat') {
      if (ui.frameInfo?.chatId === ui.chat.id && ui.frameInfo.books) {
        if (created) ui.frameInfo.books.chat = [...(ui.frameInfo.books.chat ?? []), name]
        ui.frameInfo.books.bound = name
      }
      return { name, created }
    }
    if (args.action === 'create') {
      // Frames opened from now on know it by name too.
      if (created && ui.frameInfo?.chatId === ui.chat.id && ui.frameInfo.books) ui.frameInfo.books.chat = [...(ui.frameInfo.books.chat ?? []), args.name]
      return created
    }
    if (prefix) toast(t`卡片界面改了世界书的常驻条目（只对这个对话）：下一轮会重新写入一次缓存`)
    return entries
  },
  async generate({ id, raw, config }, { frame, window: source, card }) {
    const chat = ui.chat
    if (!chat) throw new Error(t`没有打开的对话`)
    if (ui.generating) throw new Error(t`正在生成，稍后再试`)
    if (frameGenerations.size) throw new Error(t`卡片界面已经在调用模型了`)
    while (frameGenerationTimes.length && Date.now() - frameGenerationTimes[0] > 60000) frameGenerationTimes.shift()
    if (frameGenerationTimes.length >= GENERATE_PER_MINUTE) throw new Error(t`调用太频繁`)
    const cardId = card ?? chat.cardId
    pluginNeeds(cardId, 'model')
    const tidy = config?.memoryModel === true || config?.memoryModelRef !== undefined ||
      config?.memoryMaxTokens !== undefined || config?.memoryThinking !== undefined
    const plugin = pluginOfOwner(cardId)
    if (tidy) {
      if (!raw || !pluginRunnable(plugin)) throw new Error(t`仅记忆插件能调用整理模型`)
      pluginNeeds(cardId, 'system')
      pluginNeeds(cardId, 'messages')
      let answer = scriptPermissions.decision(cardId, 'generate')
      if (!answer) {
        answer = confirm(t`插件「${plugin.name}」想调用你选择的模型（包括记忆簿的整理模型），调用可能消耗 Token。允许吗？` + PLUGIN_PERMISSION_NOTE) ? 'allow' : 'deny'
        // The host rechecks the saved permission before sending. Wait for this first decision to arrive.
        await scriptPermissions.decide(cardId, 'generate', answer)
      }
      if (answer !== 'allow') throw new Error(t`用户没有允许这个插件调用模型`)
      if (chat.id !== ui.chat?.id || !pluginRunnable(pluginById(plugin.id)) || frameGenerations.size) throw new Error(t`插件状态或对话已变化，请重新检查数据`)
    } else if (!mayGenerate(cardId)) throw new Error(notGenerating(cardId))
    frameGenerationTimes.push(Date.now())
    const controller = new AbortController()
    frameGenerations.set(id, controller)
    callFrames.set(controller, frame)
    const relay = message => source?.postMessage({ agentTavernStream: { frame, id, ...message } }, '*')
    // The notice stays while it runs; a click on it stops the call (see the toast's listener at start-up).
    toast(t`卡片界面正在调用模型，点这条提示可以停止`, 600000)
    let full = ''
    try {
      full = await streamFrameGeneration(chat.id, { raw, config, ...(tidy ? { plugin: plugin.id } : {}) }, controller.signal, delta => {
        full += delta
        if (config.should_stream) relay({ delta, full })
      })
      relay({ full, done: true })
      toast(t`卡片界面的模型调用完成`, 2000)
      return full
    } catch (error) {
      toast(controller.signal.aborted ? t`已停止卡片界面的模型调用` : error.message, 4000)
      throw error
    } finally {
      frameGenerations.delete(id)
    }
  },
  stopGenerate({ id }) {
    for (const [key, controller] of frameGenerations) if (!id || key === id) controller.abort()
  },
  // A frame's own API call that failed in the browser: made from the app once the player allows this card and
  // address, the answer streamed back as it comes (status and headers, then the body).
  async fetch({ id, url, method, headers, body }, { frame, window: source, card }) {
    const chat = ui.chat
    if (!chat) throw new Error(t`没有打开的对话`)
    const cardId = card ?? chat.cardId
    const target = relayTargetOf(url)
    askRelay(cardId, target)
    const controller = new AbortController()
    frameFetches.set(id, controller)
    callFrames.set(controller, frame)
    const send = message => source?.postMessage({ agentTavernFetch: { frame, id, ...message } }, '*')
    const encoded = body ? base64Of(new Uint8Array(body)) : null
    const relay = local => fetch('/api/frame-fetch', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' },
      body: JSON.stringify({ url: target.href, method, headers, body: encoded, local }),
      signal: controller.signal,
    })
    // Not the API's answer: this app could not make the call.
    const failure = async res => new Error((await res.json().catch(() => ({}))).error ?? t`请求失败（${res.status}）`)
    try {
      const local = relayLocalAllowed(cardId, target)
      let res = await relay(local)
      if (!res.headers.get('x-relay')) {
        const answer = await res.clone().json().catch(() => ({}))
        // The address leads to this computer or the local network (whatever its name says): asked as such, then again.
        if (!answer.local || local) throw await failure(res)
        askRelayLocal(cardId, target, answer.unverified === true)
        res = await relay(true)
        if (!res.headers.get('x-relay')) throw await failure(res)
      }
      send({ head: { status: Number(res.headers.get('x-relay-status')) || 502, statusText: decodeURIComponent(res.headers.get('x-relay-status-text') ?? ''), headers: relayedHeaders(res) } })
      const reader = res.body?.getReader()
      for (;;) {
        const { value, done } = reader ? await reader.read() : { done: true }
        if (done) break
        send({ chunk: value })
      }
      send({ done: true })
    } finally {
      frameFetches.delete(id)
    }
  },
  fetchCancel({ id }) {
    frameFetches.get(id)?.abort()
  },
  // 插件: to the plugin's other frames (its scripts, its panel, its settings page), not back to the one that posted.
  // Each refusal has a `code` the plugin tells it apart by (compat.js installFrameBridge passes it on): the server's
  // (conflict, quota, chat-gone, damaged…: api), and the page's own here (unavailable, chat-changed, invalid).
  async pluginStorage({ chat, op, entries, keys, prefix, after, revision, scope }, { card }) {
    const refuse = (message, code) => Object.assign(new Error(message), { code })
    const plugin = pluginOfOwner(card)
    if (!pluginRunnable(plugin) || !ui.chat?.id || chat !== ui.chat.id) throw refuse(t`插件不可用或对话已切换，请重新打开`, pluginRunnable(plugin) ? 'chat-changed' : 'unavailable')
    // Never forward a caller-supplied id, path, owner or grant; the scope only as one of the two there are.
    const body = { chat: ui.chat.id, op, entries, keys, prefix, after, revision, ...(scope === undefined || scope === 'chat' ? {} : { scope: String(scope) }) }
    if (!['usage', 'read', 'write', 'delete'].includes(op) || JSON.stringify(body).length > 66_000) throw refuse(t`插件存储请求无效或过大，请分批操作`, 'invalid')
    const result = await api(`/api/plugins/${plugin.id}/storage`, { method: 'POST', body })
    if (chat !== ui.chat?.id || !pluginRunnable(pluginById(plugin.id))) throw refuse(t`插件状态或对话已变化，请重新检查数据`, chat !== ui.chat?.id ? 'chat-changed' : 'unavailable')
    return result
  },
  pluginPost({ data }, { card, frame, alive }) {
    // Its overlay, unless that is who posted.
    if (!alive) overlays?.tell(card.slice('plugin:'.length), 'plugin', data ?? null)
    for (const other of document.querySelectorAll(`iframe[data-card="${CSS.escape(card)}"]`)) {
      if (other.dataset.frame !== frame && frameListens(other)) other.contentWindow?.postMessage({ agentTavernPlugin: data ?? null }, '*')
    }
  },
  // CicaTavern.help() (plans/55 第四节): what this app has for a frame's code, for an author's agent: the CicaTavern
  // object as compat.js's @api lines say it (read once), the abilities table, where the creator kit is.
  async help() {
    if (!frameHelpApis) frameHelpApis = fetch('/compat.js').then(res => (res.ok ? res.text() : '')).then(apiLines).catch(() => [])
    const words = abilityWords({ t })
    return {
      app: 'CicaTavern',
      version: ui.appVersion ?? '',
      apiVersion: API_VERSION,
      apis: (await frameHelpApis).map(({ name, signature, who, about, meta }) => ({ name, signature, who, about, ...meta })),
      abilities: ABILITY_TABLE.map(({ grant: _grant, ...row }) => ({ ...row, words: wordsOf(row.code, words).words })),
      docs: { github: KIT.github, mirror: KIT.mirror },
    }
  },
  // 读剧情存档和记忆簿 (plans/56 第二节): a plugin's frame reads what the app keeps of the open chat; the server checks
  // again that the plugin is on and has `system` (pluginGate has already held one without it).
  async pluginRead({ chat, what, kind, since, from, to, anchor }, { card }) {
    const plugin = pluginOfOwner(card)
    if (!plugin) throw new Error(t`只有插件能用`)
    if (!pluginRunnable(plugin) || !ui.chat?.id || chat !== ui.chat.id) throw new Error(t`插件不可用或对话已切换，请重新打开`)
    if (!['usage', 'archive', 'memory', 'recalled', 'lineage', 'turns'].includes(what)) throw new Error(t`不认识的读取请求`)
    const { value } = await api(`/api/plugins/${plugin.id}/read`, { method: 'POST', body: { chat, what, ...(what === 'turns' ? { from, to, anchor } : {}), kind: typeof kind === 'string' ? kind : null, since: Number.isInteger(since) ? since : null } })
    if (ui.chat?.id !== chat || !pluginRunnable(pluginById(plugin.id))) throw new Error(t`插件不可用或对话已切换，请重新打开`)
    return value
  },
  // 朗读 (CicaTavern.voice, plans/56 第五节): a plugin's text in a voice the player set, after the app's own reading. The
  // server counts it and says whether a cloud service is to be asked about first (once, kept by plugin and service).
  async voiceSpeak({ text, voice }, { card }) {
    const plugin = pluginOfOwner(card)
    if (!plugin) throw new Error(t`只有插件能用`)
    if (!pluginRunnable(plugin)) throw new Error(t`插件不可用或对话已切换，请重新打开`)
    const said = String(text ?? '').trim()
    const chosen = mediaUi.pluginVoiceOf(typeof voice === 'string' ? voice : '')
    if (!chosen) throw new Error(t`这个人设成了不读`)
    const ask = () => api(`/api/plugins/${plugin.id}/voice`, { method: 'POST', body: { text: said, service: chosen.service } })
    let answer = await ask()
    if (answer.ask) {
      const service = VOICE_SERVICE_NAMES()[chosen.service] ?? chosen.service
      const yes = confirm(t`插件「${plugin.name}」想用朗读，会走「${service}」的语音服务，按字数计费。允许吗？（只问这一次，在这台设备上记住）`)
      await api(`/api/plugins/${plugin.id}/voice-grant`, { method: 'PUT', body: { service: chosen.service, decision: yes ? 'allow' : 'deny' } })
      if (!yes) throw new Error(t`没有允许插件「${plugin.name}」用这个朗读服务`)
      answer = await ask()
    }
    return mediaUi.speakForPlugin(plugin.id, said, chosen.voice)
  },
  voiceStop(_, { card }) {
    const plugin = pluginOfOwner(card)
    if (plugin) mediaUi.stopPluginVoice(plugin.id)
  },
  // 自定义思考标签 (plans/58): a script's own reasoning tag pair, kept on the preset the open chat uses.
  async reasoningTag({ name }) {
    const chat = ui.chat
    if (!chat) throw new Error(t`没有打开的对话`)
    if (!chat.presetId || isBuiltinPreset(chat.presetId)) throw new Error(t`应用自带的预设不保存自定义的思考标签：换成导入的预设再试`)
    return (await api(`/api/presets/${chat.presetId}/reasoning-tags`, { method: 'POST', body: { name: String(name ?? '') } })).reasoningTags
  },
  // 声明式的脚本宏 (plans/58 第 1.5 节): a script on the page declared {{name}}; the server keeps it for the chat, by the
  // frame's owner (never what the script says) and the script's name, and drops it when that script is no longer on.
  async macroLike({ name, text, replace, remove, script }, { card }) {
    const chatId = ui.chat?.id
    if (!chatId) throw new Error(t`没有打开的对话`)
    const body = { owner: card, script: String(script ?? ''), name: String(name ?? ''), ...(remove === true ? { remove: true } : typeof text === 'string' ? { text } : { replace: String(replace ?? '') }) }
    const { macros, updatedAt } = await api(`/api/chats/${chatId}/script-macros`, { method: 'POST', body })
    if (updatedAt && ui.chat?.id === chatId) {
      ui.chat.updatedAt = updatedAt
      viewOrder.touch()
    }
    return macros
  },
  // vn.state (plans/56): the visual novel of the open chat, as this page shows it.
  vnState({ chat }, { card }) {
    const plugin = pluginOfOwner(card)
    if (!plugin) throw new Error(t`只有插件能用`)
    if (!pluginRunnable(plugin) || !ui.chat?.id || chat !== ui.chat.id) throw new Error(t`插件不可用或对话已切换，请重新打开`)
    return vnUi.stateOf(ui.chat)
  },
  pluginPanel: ({ action, text }, { card, clicked }) => pluginsUi?.panel(pluginOfOwner(card)?.id, action, text, clicked === true),
  // CicaTavern.scriptWindow (web/card-scripts.js pluginWindow): the plugin's own script window.
  async pluginWindow({ action, size }, { card, frame, clicked }) {
    const plugin = pluginOfOwner(card)
    if (!pluginRunnable(plugin)) return { ok: false, mode: 'away', reason: 'no-script' }
    const windows = action === 'mode' ? cardScriptsUi : await scriptWindows()
    if (!windows) return action === 'open' ? { ok: false, mode: 'away', reason: 'no-script' } : { ok: true, mode: 'away' }
    const answer = await windows.pluginWindow(plugin.id, { action: ['open', 'close'].includes(action) ? action : 'mode', size }, { frame, clicked })
    // The plugin's own page is over the whole app, its window under it.
    if (action === 'open' && answer.ok) pluginsUi?.closeWhole(plugin.id, 'plugin')
    return answer
  },
  // CicaTavern.plugins (web/plugin-interop.js): what a plugin tells the others, asks one of them, and answers.
  ...initInterop({ plugins: () => pluginsList().filter(plugin => pluginRunnable(plugin)), tellOverlay: (id, news) => overlays?.tell(id, 'plugins', news) }),
  // CicaTavern.model, .chat, .memory.add… (web/frame-api.js): its refusals are codes.
  appApi: (args, context) => frameApi.answer(args, context),
  // CicaTavern.navigation, .library, .ui.open (web/plugin-library.js): its refusals are codes.
  async pluginReach({ method, args }, { card, frame, window, clicked }) {
    const refuseReach = code => Object.assign(new Error(code), { code })
    const plugin = pluginOfOwner(card)
    if (!pluginRunnable(plugin)) throw refuseReach('UNAVAILABLE')
    const at = document.querySelector(`iframe[data-frame="${CSS.escape(frame)}"]`)
    const valid = () => frameListens(at) && at.contentWindow === window && pluginRunnable(pluginById(plugin.id))
    let value
    try {
      value = await (await loadPluginLibrary()).reach(plugin, String(method ?? ''), args, { clicked, valid })
    } catch (error) {
      throw refuseReach(/^[A-Z_]+$/.test(error?.message) ? error.message : 'FAILED')
    }
    // It goes elsewhere: once this frame, which may go with the chat, has its answer.
    if (typeof value?.after !== 'function') return value
    setTimeout(guard(async () => {
      // The chat it opens is under the plugin's own pages.
      if ((method === 'openChat' || method === 'openCard') && pluginsUi?.leave(plugin.id) === false) return
      await value.after()
    }), 0)
    return true
  },
  // CicaTavern.page (web/plugins.js): the plugin's own page over the whole app.
  async pluginPage({ action }, { card, clicked }) {
    const plugin = pluginOfOwner(card)
    if (!pluginRunnable(plugin)) throw new Error(t`只有插件能用`)
    const host = await loadPlugins()
    if (action !== 'close') return host.openWhole(plugin.id, { by: 'plugin', clicked: clicked === true })
    host.closeWhole(plugin.id, 'plugin')
    return { ok: true }
  },
  async pluginSettings({ action, dirty }, { card, frame }) {
    const plugin = pluginOfOwner(card)
    if (!pluginRunnable(plugin)) return false
    const host = await loadPlugins()
    if (action === 'dirty') return host.setDirty(plugin.id, frame, dirty)
    return host.openPage(plugin.id)
  },
  // A frame's call other than GET / HEAD that failed in the browser may have reached the API all the same (a page
  // is refused the answer after the API took the call), so it is not sent again: the player is asked as for any
  // other, and the card's next call goes through the app.
  fetchAllow({ url }, { card }) {
    const chat = ui.chat
    if (!chat) throw new Error(t`没有打开的对话`)
    const target = relayTargetOf(url)
    askRelay(card ?? chat.cardId, target)
    // The card hears only that its call failed, and often shows no more than that: the page says what to do.
    toast(t`已允许经 CicaTavern 连接 ${target.origin}。刚才那一下没有重发，请在卡里再点一次。`, 8000)
    return t`已允许这张卡经 CicaTavern 连接 ${target.origin}。这一次的请求可能已经送到对方，所以没有重发：再试一次就会经 CicaTavern 连接。`
  },
}

/** One frame-requested model call, streamed from the server; resolves with the whole text. */
async function streamFrameGeneration(chatId, body, signal, onDelta, whole = false) {
  const res = await fetch(`/api/chats/${chatId}/frame-generate`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body), signal })
  if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`)
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let text = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let cut
    while ((cut = buffer.indexOf('\n\n')) >= 0) {
      const line = buffer.slice(0, cut).replace(/^data: /, '')
      buffer = buffer.slice(cut + 2)
      if (!line.trim()) continue
      const event = JSON.parse(line)
      if (event.type === 'delta') onDelta(event.text)
      else if (event.type === 'done') text = whole ? event : event.text
      else if (event.type === 'error') throw Object.assign(new Error(event.message), event.code ? { code: event.code } : {})
    }
  }
  return text
}

function branchFrom(parentId, label) {
  ui.branchFrom = { parentId, label }
  renderBranchNote()
  $('input').focus()
}

function renderBranchNote() {
  // 剧本: the bar shows the story where the turn is sent from.
  if (ui.chat?.plot) renderPlot()
  const note = $('branch-note')
  if (!ui.branchFrom) { note.hidden = true; return }
  note.hidden = false
  note.replaceChildren(el('span', { text: ui.branchFrom.label }), el('button', { type: 'button', text: t`取消`, onclick: () => { ui.branchFrom = null; renderBranchNote() } }))
}

const selectNode = guard(async nodeId => {
  const back = rememberPlace()
  const view = await api(`/api/chats/${ui.chat.id}/select`, { method: 'POST', body: { nodeId } })
  await publishMessage(view, TAVERN_EVENTS.MESSAGE_SWIPED, nodeId, () => {
    // Swiping keeps the reader where they were and fades the new version in.
    back()
    $('transcript').querySelector(`[data-id="${nodeId}"]`)?.classList.add('swap')
  })
})

const rollbackTo = guard(async nodeId => {
  ui.branchFrom = null
  const view = await api(`/api/chats/${ui.chat.id}/rollback`, { method: 'POST', body: { nodeId } })
  await publishMessage(view, TAVERN_EVENTS.MESSAGE_DELETED, nodeId, () => {
    toast(t`已回滚，收起了 ${ui.chat.folded} 轮`)
  })
})

// 删除 (chats.mjs deleteMessage): gone at once, with a moment to take it back; a message before the last compaction
// says why it cannot go (the server's words, as a toast).
const deleteMessage = guard(async nodeId => {
  const chatId = ui.chat.id
  const back = rememberPlace()
  const view = await api(`/api/chats/${chatId}/delete-message`, { method: 'POST', body: { nodeId } }).catch(error => {
    // Not a fault: why this one stays, and what to do instead.
    if (error.status !== 400) throw error
    toast(error.message, 8000)
    return null
  })
  if (!view || !stillOpen(chatId)) return
  broadcastEvent(TAVERN_EVENTS.MESSAGE_DELETED, ui.chat?.path.findIndex(node => node.id === nodeId) ?? -1)
  setChat(view)
  back()
  toast(t`已删除，模型之后不再看到这一条`, 8000, { action: { text: t`撤销`, run: guard(async () => {
    const view = await api(`/api/chats/${chatId}/delete-message`, { method: 'POST', body: { nodeId, deleted: false } })
    if (ui.chat?.id === chatId) setChat(view)
  }) } })
})

// 隐藏这一轮 (chats.mjs hideRound): the round stays where it is, dimmed, and so does the reader.
const hideRound = guard(async (nodeId, hidden) => {
  const back = rememberPlace()
  setChat(await api(`/api/chats/${ui.chat.id}/hide`, { method: 'POST', body: { nodeId, hidden } }))
  back()
  toast(hidden ? t`这一轮已隐藏，之后不再发给模型` : t`已取消隐藏，之后照常发给模型`)
})

const forkChat = guard(async nodeId => {
  const chat = await openCreatedChat(() => api(`/api/chats/${ui.chat.id}/fork`, { method: 'POST', body: { nodeId } }))
  if (!chat) return
  toast(t`已分支到新对话「${chat.title}」，原对话没动`, 5000)
})

const restoreFolded = guard(async () => {
  setChat(await api(`/api/chats/${ui.chat.id}/restore`, { method: 'POST', body: {} }))
  toast(t`已恢复`)
})

// ─── 长期记忆（Beta）: the 记忆簿 (server/memory.mjs) ────────────────────────

const MEMORY_KINDS = () => ({ person: t`人物`, event: t`事件`, thing: t`物品与地点`, promise: t`约定与伏笔` })
// `picked`: the ids ticked while 多选 is on, or null.
const memoryUi = { view: null, editing: null, picked: null, request: 0 }

// A dialog close event is queued: a new open may already be fetching by the
// time the previous close fires. Check visibility on receipt instead.
function currentMemory(request, opening = false) {
  return memoryUi.request === request && ui.chat?.id === memoryUi.chatId && (opening || $('memory-dialog').open)
}

function memoryFilters() {
  const search = el('input', { type: 'search', placeholder: t`搜索标题、关键词或正文`, oninput: renderMemory })
  const kind = el('select', { onchange: renderMemory }, Object.entries({ '': t`全部类别`, ...MEMORY_KINDS() }).map(([value, text]) => el('option', { value, text })))
  const pin = el('input', { type: 'checkbox', onchange: renderMemory })
  const pick = el('button', { type: 'button', class: 'btn small ghost', text: t`多选`, title: t`勾选多条，一次删除`, onclick: () => pickMemory(memoryUi.picked ? null : new Set()) })
  Object.assign(memoryUi, { search, kind, pin, pick })
  return el('div', { id: 'memory-filters', class: 'row' }, [search, kind, el('label', { class: 'check-row' }, [pin, t`只看固定`]), pick])
}

// ── 多选: entries ticked, across what the filters show one after another, and deleted in one go ──

/** Turns 多选 on with these ids ticked, or off (null). */
function pickMemory(picked) {
  memoryUi.picked = picked
  $('memory-condense-box').hidden = true
  renderMemory()
}

/** The entries the search and the filters leave, in the book's order. */
function shownMemory() {
  const query = memoryUi.search.value.trim().toLowerCase()
  return memoryUi.view.entries.filter(entry => entry.id === memoryUi.editing ||
    ((!memoryUi.kind.value || memoryUi.kind.value === entry.kind) && (!memoryUi.pin.checked || entry.pinned) &&
      [entry.title, entry.text, ...entry.keys, memoryStorySummary(entry.story), ...(entry.story?.people ?? [])].some(v => v.toLowerCase().includes(query))))
}

/** The line above the list while 多选 is on. Ticking a box redraws only this, not a thousand entries. */
function renderPickBar() {
  const { picked, view } = memoryUi
  const bar = $('memory-pick-box')
  bar.hidden = !picked
  memoryUi.pick.setAttribute('aria-pressed', String(Boolean(picked)))
  memoryUi.pick.disabled = !picked && (!view.entries.length || view.folded || !!memoryUi.editing)
  if (!picked) return
  const shown = shownMemory()
  const visible = shown.filter(entry => picked.has(entry.id)).length
  const all = shown.length > 0 && visible === shown.length
  $('memory-picked').textContent = picked.size > visible
    ? t`已选 ${picked.size} 条，其中 ${picked.size - visible} 条不在下面的筛选结果里`
    : t`已选 ${picked.size} 条`
  $('memory-pick-all').textContent = all ? t`取消全选` : t`全选下面 ${shown.length} 条`
  $('memory-pick-all').disabled = !shown.length
  $('memory-pick-delete').disabled = !picked.size || view.folded
}

function pickAllMemory() {
  const shown = shownMemory()
  const { picked } = memoryUi
  const all = shown.every(entry => picked.has(entry.id))
  for (const { id } of shown) all ? picked.delete(id) : picked.add(id)
  for (const box of $('memory-list').querySelectorAll('.memory-pick')) box.checked = !all
  renderPickBar()
}

async function deletePickedMemory() {
  const entries = memoryUi.view.entries.filter(entry => memoryUi.picked?.has(entry.id))
  if (!entries.length) return
  const pinned = entries.filter(entry => entry.pinned).length
  const edited = entries.filter(entry => entry.edited).length
  const kept = [pinned && t`${pinned} 条是固定的`, edited && t`${edited} 条是你改过的`].filter(Boolean).join(t`，`)
  if (!confirm([t`从当前分支删除选中的 ${entries.length} 条？`, kept && t`其中${kept}。`, t`同名记忆不再自动记回。原文、剧情存档和其他分支不变。`].filter(Boolean).join('\n'))) return
  await saveMemoryEntries({ type: 'delete', ids: entries.map(entry => entry.id) }, view => toast(view.history[0]?.available ? t`已删除 ${entries.length} 条，可以在「最近修改与撤销」里撤回` : t`已删除 ${entries.length} 条`))
}

function memoryHistory(view) {
  const button = (text, op) => el('button', { type: 'button', class: 'btn small ghost', text, disabled: view.folded, onclick: () => {
    if (op.type !== 'undo' || confirm(t`撤销这次修改？只影响当前分支的记忆簿。`)) saveMemoryEntries(op)
  } })
  return el('details', {}, [
    el('summary', { text: t`最近修改与撤销 · 不再自动记录 ${view.blocked.length} 条` }),
    ...view.blocked.map(e => el('div', { class: 'row' }, [e.title, button(t`允许再次记录`, { type: 'allow', id: e.id })])),
    ...view.history.filter(r => r.oversized).map(() => el('p', { text: t`改动太大，无法撤销` })),
    ...view.history.filter(r => r.available).map(r => el('div', { class: 'row' }, [
      r.actor === 'sync' ? t`同步冲突` : r.actor === 'plugin' ? (r.plugin ? t`插件「${r.plugin}」` : t`插件`) : r.actor === 'merge' ? t`合并条目` : r.actor !== 'edit' ? t`自动整理` :
        ({ add: t`新增条目`, delete: t`删除`, pin: t`固定`, unpin: t`取消固定` })[r.action] ?? t`修改`, r.title, button(t`撤销这次修改（${r.count} 条）`, { type: 'undo', opId: r.opId }),
    ])),
  ])
}

/**
 * The topbar's 记忆 pill: how many entries the open chat's book has, and a tidy under way. With 长期记忆 off it is
 * there too, dashed: its window is where it can be turned on.
 */
function renderMemoryPill() {
  const pill = $('memory-book')
  const chat = ui.chat
  pill.hidden = !chat
  if (pill.hidden) return
  const on = Boolean(ui.settings?.memory?.enabled)
  pill.classList.toggle('unset', !on)
  pill.classList.toggle('busy', on && Boolean(chat.tidying))
  $('memory-count').hidden = !on || !chat.memoryEntries
  $('memory-count').textContent = String(chat.memoryEntries ?? '')
  pill.title = !on ? t`长期记忆（Beta）没开：点开可以打开` : chat.tidying ? t`长期记忆（Beta）：正在整理记忆簿` : t`长期记忆（Beta）：记忆簿里有 ${chat.memoryEntries ?? 0} 条`
}

/** 打开长期记忆 in the 记忆簿 window: the same setting as 设置 → 模型 → 长期记忆, its other options kept. */
const switchMemory = guard(async () => {
  const box = $('memory-on')
  const enabled = box.checked
  try {
    ui.settings = await api('/api/settings', { method: 'PUT', body: { memory: { ...(ui.settings?.memory ?? {}), enabled } } })
  } catch (error) {
    box.checked = !enabled
    throw error
  }
  // An open settings window shows it too, so that saving it does not put the old value back.
  const form = $('settings-form')
  if (form?.memoryOn) {
    form.memoryOn.checked = enabled
    form.memoryOn.onchange?.()
  }
  if (memoryUi.view) memoryUi.view = { ...memoryUi.view, settings: ui.settings.memory }
  renderMemory()
  renderMemoryPill()
  toast(enabled ? t`已打开长期记忆：压缩上下文时会记下记忆簿，之后提到时想起来` : t`已关闭长期记忆：记忆簿留着，不再记下，也不再附上`)
})

const openMemory = guard(async () => {
  if (!ui.chat) return
  const request = ++memoryUi.request
  memoryUi.chatId = ui.chat.id
  const view = await api(`/api/chats/${ui.chat.id}/memory`)
  if (!currentMemory(request, true)) return
  Object.assign(memoryUi, { view, editing: null, editor: null, picked: null, busy: false })
  $('memory-filters')?.remove()
  $('memory-meta').after(memoryFilters())
  // The plugin opens its own dialog; closing it brings the player back here, with any draft intact.
  for (const button of $('memory-form').querySelectorAll('[data-memory-plugin]')) button.remove()
  for (const plugin of pluginsList()) {
    if (!pluginRunnable(plugin) || !plugin.pages?.settings || !['system', 'transport', 'messages'].every(need => plugin.uses?.includes(need))) continue
    const button = el('button', { type: 'button', class: 'btn small', text: plugin.name, onclick: guard(async () => (await loadPlugins()).openPage(plugin.id)) })
    button.dataset.memoryPlugin = plugin.id
    $('memory-settings').after(button)
  }
  $('memory-condense-box').hidden = true
  renderMemory()
  if (!$('memory-dialog').open) $('memory-dialog').showModal()
  if (view.condensing) watchCondense(request)
})

const memoryTurns = entry => (entry.from === undefined ? '' : entry.to > entry.from ? t`第 ${entry.from}–${entry.to} 轮` : t`第 ${entry.from} 轮`)

function renderMemory() {
  const view = memoryUi.view
  const by = { compaction: t`压缩时`, tidy: t`边玩边整理`, edit: t`手动`, import: t`导入的存档`, plugin: t`插件`, merge: t`合并条目后` }
  const meta = []
  const on = Boolean(ui.settings?.memory?.enabled ?? view.settings?.enabled)
  $('memory-on').checked = on
  if (!on) meta.push(hasTidyPlugin() ? t`内置长期记忆已关。下方“整理用”仍可为记忆插件指定模型，插件不会自动换用其他模型` : t`长期记忆没开：勾上面的「打开长期记忆」后，压缩上下文时会记下记忆簿，之后提到时想起来`)
  if (!view.entries.length) meta.push(t`还没有条目`)
  if (view.turns) meta.push(t`${by[view.by] ?? ''}记到第 ${view.turns} 轮`)
  // 预设的记忆要求 (plans/57): the last note was written by it, or it was set aside.
  if (view.ask) meta.push(view.ask.dropped ? t`预设「${view.ask.presetName}」的记忆要求上次没用上` : t`用了预设「${view.ask.presetName}」的记忆要求`)
  meta.push(view.compactedTurns ? t`最近一次压缩到第 ${view.compactedTurns} 轮：那之前的条目，提到时会想起来` : t`还没压缩过：原文都在上下文里，条目先只记不发`)
  meta.unshift(`${view.entries.length} / ${view.max}`)
  if (view.folded) meta.unshift(t`请先恢复后面的回合，或接着写一轮再改记忆`)
  if (view.shortened && view.by !== 'edit') meta.unshift(t`有条目过长，未自动写入，请核对`)
  if (view.skipped) meta.unshift(t`记忆簿已满，这次有 ${view.skipped} 条没记`)
  else if (view.entries.length >= view.max * 0.9) meta.unshift(t`快满了，可以点「合并条目」腾出位置`)
  $('memory-meta').textContent = meta.join(' · ')
  $('memory-add').disabled = !!memoryUi.editing || !!memoryUi.picked || view.folded
  const status = $('memory-status')
  status.hidden = !view.tidying && !view.memoryError
  status.className = `small${view.memoryError && !view.tidying ? ' warn' : ''}`
  status.textContent = view.condensing ? condensingText(view.condensing) : view.tidying ? t`正在整理记忆…` : view.memoryError ? t`上次整理没成功：${view.memoryError}` : ''
  $('memory-tidy').disabled = Boolean(view.tidying) || !on || view.folded || !!memoryUi.editing || !!memoryUi.picked
  if (view.tidying) status.append(' ', el('button', { type: 'button', class: 'btn small ghost', text: t`停止整理`, onclick: () => cancelTidy() }))
  $('memory-condense').disabled = $('memory-tidy').disabled || view.entries.length < 2 || view.least >= view.entries.length
  if ($('memory-condense').disabled) $('memory-condense-box').hidden = true
  $('memory-model').replaceChildren(...memoryModelOptions(ui.settings?.memory?.tidy?.model ?? view.settings?.tidy?.model ?? 'helper'))
  const hasPlugin = hasTidyPlugin()
  $('memory-model').disabled = !on && !hasPlugin
  $('memory-model').title = hasPlugin ? t`选择记忆整理模型。插件只使用所选模型，不会自动换用其他模型。` : t`「现在整理」和边玩边整理用哪个模型：和「设置 → 长期记忆」里的是同一个`
  $('memory-export').disabled = !view.entries.length
  // Gone meanwhile (a tidy, another window): no longer ticked.
  if (memoryUi.picked) memoryUi.picked = new Set(view.entries.filter(entry => memoryUi.picked.has(entry.id)).map(entry => entry.id))
  renderPickBar()
  const shown = shownMemory()
  const kinds = MEMORY_KINDS()
  const groups = Object.keys(kinds).map(kind => {
    const entries = shown.filter(entry => entry.kind === kind)
    const adding = memoryUi.editing === 'new' && kind === 'person' ? [memoryEditor({ id: 'new', kind: 'person', title: '', keys: [], text: '' })] : []
    if (!entries.length && !adding.length) return null
    return el('section', { class: 'memory-group' }, [el('h3', { text: `${kinds[kind]} · ${entries.length}` }), ...adding, ...entries.map(memoryCard)])
  })
  const empty = !groups.some(Boolean) && view.entries.length ? el('p', { text: t`没有符合条件的记忆` }) : !view.entries.length && memoryUi.editing !== 'new' ? el('p', { class: 'muted small', text: t`压缩上下文之后，这里会列出模型记下的人物、事件、物品与地点、约定与伏笔。也可以自己新增。` }) : null
  $('memory-list').replaceChildren(...[!memoryUi.editing && !memoryUi.picked && memoryHistory(view), empty, ...groups].filter(Boolean))
}

const storyBasis = () => ({ fact: t`事实`, rumor: t`传闻`, guess: t`推测` })
const storyState = () => ({ open: t`待办`, done: t`已履行`, cancelled: t`已取消`, past: t`过往` })

function memoryStorySummary(story) {
  if (!story) return ''
  const audience = story.knownBy?.length ? t`仅 ${story.knownBy.join(', ')} 知情` : story.knownBy ? t`知情人待核实` : ''
  return [story.when, storyBasis()[story.basis], storyState()[story.state], audience, story.muted && t`仅留档`].filter(Boolean).join(' · ')
}

function memoryField(label, control, wide = false) {
  return el('label', { class: wide ? 'memory-field wide-field' : 'memory-field' }, [label, control])
}

function memoryStoryEditor(story = {}) {
  const flag = (label, control) => el('label', { class: 'check-row' }, [control, label])
  const input = (value = '') => el('input', { value })
  const select = (options, selected) => el('select', {}, Object.entries({ '': '—', ...options }).map(([value, text]) => el('option', { value, text, selected: value === selected })))
  const when = input(story.when)
  const people = input(story.people?.join(', '))
  const known = input(story.knownBy?.join(', '))
  const basis = select(storyBasis(), story.basis)
  const state = select(storyState(), story.state)
  const muted = el('input', { type: 'checkbox', checked: story.muted })
  const clear = el('input', { type: 'checkbox', onchange: () => { known.disabled = clear.checked } })
  const names = box => box.value.split(/[,，、]/).map(x => x.trim()).filter(Boolean)
  const node = el('details', { class: 'memory-story' }, [
    el('summary', { text: t`剧情标注` }),
    el('div', { class: 'memory-story-grid' }, [
      memoryField(t`剧情时间`, when, true), memoryField(t`依据`, basis), memoryField(t`进度`, state),
      memoryField(t`涉及人物（用逗号隔开）`, people, true),
      memoryField(t`仅谁知情（用逗号隔开）`, known, true),
    ]),
    el('div', { class: 'memory-story-flags' }, [
      story.knownBy ? flag(t`解除知情限制`, clear) : null,
      flag(t`仅留档`, muted),
    ]),
    el('p', { class: 'small muted', text: t`限定知情人或仅留档的条目不会自动发给模型。标注不隐藏原文或剧情存档。` }),
  ])
  function read() {
    const data = {}
    const involved = names(people)
    const audience = clear.checked ? [] : names(known)
    if (when.value.trim().length > 40 || involved.length > 12 || audience.length > 12 ||
        [...involved, ...audience].some(n => n.length > 32) || /[〔〕<>]/.test(when.value + people.value + known.value)) {
      node.open = true
      throw new Error(t`时间最多 40 字，人物每栏最多 12 人，每人最多 32 字。请去掉尖括号和六角括号。`)
    }
    if (when.value.trim()) data.when = when.value.trim()
    if (involved.length) data.people = involved
    if (!clear.checked && (story.knownBy || audience.length)) data.knownBy = audience
    if (basis.value) data.basis = basis.value
    if (state.value) data.state = state.value
    if (muted.checked) data.muted = true
    return Object.keys(data).length ? data : null
  }
  return { node, read }
}

function memoryCard(entry) {
  const summary = memoryStorySummary(entry.story)
  if (memoryUi.editing === entry.id) return memoryEditor(entry)
  const small = (text, title, onclick, extra = {}) => el('button', { type: 'button', class: 'btn small ghost', text, title, onclick, disabled: !!memoryUi.editing || memoryUi.view.folded, ...extra })
  const picked = memoryUi.picked
  const box = picked && el('input', { type: 'checkbox', class: 'memory-pick', checked: picked.has(entry.id), onchange: () => {
    if (box.checked) memoryUi.picked.add(entry.id)
    else memoryUi.picked.delete(entry.id)
    renderPickBar()
  } })
  return el('article', { class: `memory-entry${entry.pinned ? ' pinned' : ''}` }, [
    el('div', { class: 'memory-head' }, [
      picked ? el('label', { class: 'check-row' }, [box, el('strong', { text: entry.title })]) : el('strong', { text: entry.title }),
      !entry.edited && entry.source ? el('span', { class: 'muted small', text: ({ tidy: t`边玩边整理`, compaction: t`压缩时`, import: t`导入的存档`, plugin: t`插件写的`, merge: t`合并来的` })[entry.source] ?? '' }) : null,
      entry.pinned ? el('span', { class: 'chip', text: t`固定` }) : null,
      entry.edited ? el('span', { class: 'chip quiet', title: t`你改过或新增的条目：之后模型整理时不会覆盖它`, text: t`你改过` }) : null,
      el('span', { class: 'spacer' }),
      entry.from !== undefined ? small(memoryTurns(entry), t`跳到这一轮的原文`, () => jumpToTurn(entry.sourceId), { disabled: !entry.sourceId }) : null,
      picked ? null : el('div', { class: 'memory-actions' }, [
        small(entry.pinned ? t`取消固定` : t`固定`, t`固定优先想起，仍受字数和知情限制；未手改的内容可随剧情更新`, () => saveMemoryEntries({ type: 'pin', id: entry.id, pinned: !entry.pinned })),
        small(t`修改`, '', () => editMemory(entry.id)),
        small(t`删除`, '', () => { if (confirm(t`从当前分支删除「${entry.title}」？同名记忆不再自动记回。原文、剧情存档和其他分支不变。`)) saveMemoryEntries({ type: 'delete', id: entry.id }) }),
      ]),
    ]),
    // {{user}} and {{char}} as the names; the entry keeps them, so an edit shows what is stored.
    el('p', { class: 'memory-text', text: entry.text.replace(/\{\{user\}\}/gi, ui.chat?.names.user ?? '{{user}}').replace(/\{\{char\}\}/gi, ui.chat?.names.char ?? '{{char}}') }),
    summary ? el('div', { class: 'memory-label small', text: summary }) : null,
    entry.keys.length ? el('div', { class: 'chips' }, entry.keys.map(key => el('span', { class: 'chip quiet', text: key }))) : null,
  ])
}

function editMemory(id) {
  memoryUi.editing = id
  renderMemory()
  memoryUi.editor?.scrollIntoView({ block: 'start' })
}

function memoryEditor(entry) {
  if (memoryUi.editor) return memoryUi.editor
  const kinds = MEMORY_KINDS()
  const kind = el('select', {}, Object.entries(kinds).map(([value, label]) => el('option', { value, text: label })))
  kind.value = entry.kind
  const title = el('input', { value: entry.title, maxlength: '40', placeholder: t`标题，比如人名或一件事的名字` })
  const keys = el('input', { value: entry.keys.join(', '), placeholder: t`关键词，用逗号隔开：人名、别名、称呼、地名、物品名` })
  const text = el('textarea', { rows: '4', maxlength: '600', placeholder: t`具体的事实：发生了什么、说过的话、约定、物品去向…` })
  text.value = entry.text
  const annotations = memoryStoryEditor(entry.story)
  const save = () => {
    let story
    try { story = annotations.read() } catch (error) { return showMemoryFailure(error.message) }
    const changed = { ...entry, story, kind: kind.value, title: title.value.trim(), keys: keys.value.split(/[,，、;；]/).map(key => key.trim()).filter(Boolean), text: text.value.trim(), edited: true }
    if (!changed.title || !changed.text) return showMemoryFailure(t`标题和正文都要写`)
    saveMemoryEntries({ type: entry.id === 'new' ? 'add' : 'edit', id: entry.id, entry: changed })
  }
  return memoryUi.editor = el('article', { class: 'memory-entry editing' }, [
    el('div', { class: 'memory-edit-title' }, [memoryField(t`类型`, kind), memoryField(t`标题`, title)]),
    memoryField(t`关键词`, keys),
    memoryField(t`内容`, text),
    annotations.node,
    el('div', { class: 'row end' }, [
      el('button', { type: 'button', class: 'btn small ghost', text: t`取消`, onclick: () => { if (!memoryUi.busy) { memoryUi.editor = null; memoryUi.editing = null; renderMemory() } } }),
      el('button', { type: 'button', class: 'btn small primary', text: t`保存`, onclick: save }),
    ]),
  ])
}

function showMemoryFailure(message) {
  const status = $('memory-status')
  status.hidden = false
  status.className = 'small warn'
  status.textContent = message
}

// A second reader changed some other item. Re-apply only a single independent
// edit to a fresh version, never the whole old book or a different story.
function independentNote(before, after, op) {
  if (!before.storyRevision || before.storyRevision !== after.storyRevision || before.nodeId !== after.nodeId ||
      before.baseRevision === after.baseRevision || after.folded) return false
  if (op.type === 'add') {
    const key = title => title.replace(/\s+/g, '').toLowerCase()
    const same = e => key(e.title) === key(op.entry.title)
    return ![before, after].some(view => view.entries.some(same) || view.blocked.some(same))
  }
  if (!['edit', 'pin', 'delete'].includes(op.type)) return false
  const find = (view, id) => view.entries.find(e => e.id === id)
  return (op.ids ?? [op.id]).every(id => {
    const old = find(before, id)
    return !!old && JSON.stringify(old) === JSON.stringify(find(after, id))
  })
}

async function saveNote(chatId, before, op, request) {
  const path = `/api/chats/${chatId}/memory`
  const put = ({ nodeId, baseRevision }) => api(path, { method: 'PUT', body: { nodeId, baseRevision, ops: [op] } })
  try {
    return await put(before)
  } catch (error) {
    if (error.code !== 'memory-conflict' || !currentMemory(request) || !['add', 'edit', 'pin', 'delete'].includes(op.type)) throw error
    const latest = await api(path).catch(() => null)
    if (!latest || !currentMemory(request) || !independentNote(before, latest, op)) throw error
    return put(latest)
  }
}

const saveMemoryEntries = guard(async (op, done) => {
  if (memoryUi.busy || ui.chat?.id !== memoryUi.chatId) return
  const request = ++memoryUi.request
  memoryUi.busy = true
  try {
    const view = await saveNote(memoryUi.chatId, memoryUi.view, op, request)
    if (!currentMemory(request)) return
    Object.assign(memoryUi, { view, editing: null, editor: null, picked: null })
    if (view.shortened) toast(t`部分内容过长或重复，已精简，请核对`)
    ui.chat.memoryEntries = view.entries.length
    ui.chat.memoryFull = view.skipped
    renderMemory()
    renderMemoryPill()
    done?.(view)
  } catch (error) {
    if (currentMemory(request)) showMemoryFailure(error.message)
  } finally {
    if (currentMemory(request)) memoryUi.busy = false
  }
})

/** 记忆簿 → 第 N 轮: the window closes on the player message of that turn. */
function jumpToTurn(nodeId) {
  // Opened from the visual novel's own 记忆: the text it would show is behind the picture.
  if (vnUi.isOn(ui.chat?.cardId)) return toast(t`退出视觉小说模式后才能跳到这一轮的原文`)
  if (!showMessage(nodeId, () => $('memory-dialog').close())) toast(t`这一轮不在当前显示的对话里`)
}
/** The transcript at a message, which lights up a moment. → false when it is not there. `first`: what to do before. */
function showMessage(nodeId, first = () => {}) {
  if (nodeId) ensureShown(nodeId)
  const locate = () => nodeId && $('transcript').querySelector(`.msg[data-id="${CSS.escape(nodeId)}"]`)
  let article = locate()
  if (article?.classList.contains('fold-away')) {
    unfold(article)
    article = locate()
  }
  if (!article) return false
  first()
  // Once the window has given the focus back (that scrolls to where it was), in one go: usually far up the story.
  requestAnimationFrame(() => {
    if (!article.isConnected) return
    settleScroll(() => $('transcript').scrollTo({ top: Math.max(0, article.offsetTop - 12), behavior: 'instant' }))
    article.classList.remove('found')
    void article.offsetWidth
    article.classList.add('found')
  })
  return true
}

const tidyMemoryNow = guard(async () => {
  if (memoryUi.busy) return
  const request = ++memoryUi.request
  memoryUi.view = { ...memoryUi.view, tidying: true, memoryError: null }
  renderMemory()
  try {
    const view = await api(`/api/chats/${ui.chat.id}/memory/tidy`, { method: 'POST', body: {} })
    if (!currentMemory(request) || memoryUi.editing) return
    memoryUi.view = view
    toast(view.wrote ? t`记忆簿已更新` : t`本次没有更新记忆，请检查剧情或记忆是否有变化`)
  } finally {
    const latest = currentMemory(request) && await api(`/api/chats/${memoryUi.chatId}/memory`).catch(() => null)
    if (!latest && currentMemory(request)) {
      memoryUi.view.tidying = false
      renderMemory()
    }
    if (latest && currentMemory(request)) {
      if (memoryUi.editing) memoryUi.view.tidying = false
      else memoryUi.view = latest
      ui.chat.memoryEntries = memoryUi.view.entries.length
      ui.chat.memoryFull = memoryUi.view.skipped
      renderMemory()
      renderMemoryPill()
    }
  }
})

// ── 合并条目: the book brought to about as many entries as the player says (engine.condenseMemory) ──

const condensingText = ({ done, total, pass }) => (pass ? t`正在合并条目，第 ${pass + 1} 遍：${done} / ${total}` : t`正在合并条目：${done} / ${total}`)

/** How far it is, asked for every so often while it runs (also for a window opened meanwhile). */
async function watchCondense(request) {
  while (currentMemory(request)) {
    await new Promise(resolve => setTimeout(resolve, 1500))
    if (!currentMemory(request)) return
    const view = await api(`/api/chats/${memoryUi.chatId}/memory`).catch(() => null)
    if (!view || !currentMemory(request)) continue
    if (memoryUi.editing) return
    memoryUi.view = view
    renderMemory()
    if (!view.condensing) return
  }
}

function openCondense() {
  const { entries, least } = memoryUi.view
  const box = $('memory-condense-target')
  box.min = String(least)
  box.max = String(entries.length - 1)
  box.value = String(Math.min(entries.length - 1, Math.max(least, Math.round(entries.length / 2))))
  $('memory-condense-box').hidden = false
  noteCondense()
  box.focus()
  box.select()
}

/** What the number typed comes to: how many calls, or why it cannot be. */
function noteCondense() {
  const { entries, least } = memoryUi.view
  const target = Number($('memory-condense-target').value)
  const ok = Number.isInteger(target) && target >= least && target < entries.length
  $('memory-condense-go').disabled = !ok
  const kinds = Object.keys(MEMORY_KINDS()).map(kind => entries.filter(entry => entry.kind === kind).length)
  const calls = kinds.reduce((sum, count) => sum + Math.ceil(count / 50), 0)
  $('memory-condense-note').textContent = ok
    ? t`现在 ${entries.length} 条。大约调用模型 ${calls} 次，一遍不够会再来一两遍；用下面「整理用」的模型。固定的、你改过的和限定知情人的条目不动。合并后可以在「最近修改与撤销」里撤销。`
    : t`可以填 ${least} 到 ${entries.length - 1}：固定的、你改过的和限定知情人的条目不会动`
}

const condenseMemoryNow = guard(async () => {
  if (memoryUi.busy || memoryUi.editing) return
  const target = Number($('memory-condense-target').value)
  const chatId = memoryUi.chatId
  const request = ++memoryUi.request
  $('memory-condense-box').hidden = true
  memoryUi.view = { ...memoryUi.view, tidying: true, memoryError: null }
  renderMemory()
  watchCondense(request)
  let view = null
  try {
    view = await api(`/api/chats/${chatId}/memory/condense`, { method: 'POST', body: { target } })
    const { before, after, failed } = view.condensed ?? {}
    if (view.condensed) toast(failed ? t`记忆簿从 ${before} 条合并到 ${after} 条；有 ${failed} 批没成功，那些条目没动` : t`记忆簿从 ${before} 条合并到 ${after} 条`)
  } finally {
    view = view ?? await api(`/api/chats/${chatId}/memory`).catch(() => null)
    if (view && ui.chat?.id === chatId) {
      ui.chat.memoryEntries = view.entries.length
      renderMemoryPill()
    }
    if (currentMemory(request)) {
      if (view && !memoryUi.editing) memoryUi.view = view
      else memoryUi.view.tidying = false
      renderMemory()
    }
  }
})

const cancelTidy = guard(async () => {
  const id = ui.chat.id
  await api(`/api/chats/${id}/memory/cancel`, { method: 'POST', body: {} })
  if (ui.chat?.id !== id) return
  toast(t`已停止整理`)
})

const exportMemory = guard(async () => {
  const request = memoryUi.request
  const book = await api(`/api/chats/${ui.chat.id}/memory/worldbook`)
  if (!currentMemory(request)) return
  if (Object.values(book.entries).some(e => e.disable) && !confirm(t`导出文件包含限定知情人或仅留档的正文。这些条目在世界书里默认禁用，仍要导出吗？`)) return
  saveFile(`${book.name}.json`, JSON.stringify(book, null, 2), t`已导出记忆簿：可以在世界书里导入，或导入 SillyTavern`)
})

// ─── Context compaction (server/recap.mjs) ──────────────────────────────

/** Switching models with at least this many new turns offers to compact first. */
const SUGGEST_COMPACT = 6

/** The value of the button pressed in a small dialog; Esc or any other close is `none`. */
function dialogAnswer(dialog, none) {
  dialog.showModal()
  // Buttons answer on click (a hidden window may hold back the `close` event).
  return new Promise(resolve => {
    const onClick = event => {
      const button = event.target.closest('button[value]')
      if (button) done(button.value)
    }
    const onClose = () => done(none)
    function done(value) {
      dialog.removeEventListener('click', onClick)
      dialog.removeEventListener('close', onClose)
      if (dialog.open) dialog.close()
      resolve(value)
    }
    dialog.addEventListener('click', onClick)
    dialog.addEventListener('close', onClose)
  })
}

function askSwitch(turns) {
  const dialog = $('switch-dialog')
  $('switch-text').textContent =
    t`缓存按模型区分，换模型后下一轮要把整段历史重新写一遍缓存。先把前面的剧情（上次压缩后新增 ${turns} 轮）压缩成存档，新模型只需读存档和最近两轮原文。` +
    t`存档由现在这个模型来写，它的缓存还在，大约花一轮的额度。`
  return dialogAnswer(dialog, 'cancel')
}

/** An MVU card's reply that came without its <UpdateVariable> block. */
function missingUpdate(chat, node) {
  const card = ui.cards.find(c => c.id === chat.cardId)
  return Boolean(card?.mvu) && (Boolean(node.updateUnread) || !hasUpdateBlock(node.raw ?? node.text))
}

/** Whether a reply of an MVU card has an update block that could be read (what 核对这轮变量 rewrites). */
function hasUpdate(chat, node) {
  const card = ui.cards.find(c => c.id === chat.cardId)
  return Boolean(card?.mvu) && !node.updateUnread && hasUpdateBlock(node.raw ?? node.text)
}

// The type names of the card's variable rules (server/schema-z.mjs 「要是 number」), as a player reads them.
const RULE_TYPES = () => ({ number: t`数字`, string: t`文字`, boolean: t`是或否`, object: t`一组变量`, array: t`列表` })
const ruleWords = why => String(why ?? '').replace(/要是 (number|string|boolean|object|array)\b/g, (_, type) => t`要是${RULE_TYPES()[type]}`)

/** One thing wrong with a reply's variables (server/turn-vars.mjs), as a line under it. */
function varIssueLine(item) {
  const path = item.path ?? ''
  if (item.kind === 'unread') return item.text ? t`有一条更新格式写错了，读不出来：${item.text}` : t`有一条更新格式写错了，读不出来`
  if (item.kind === 'idle') {
    if (item.why === 'missing') return t`「${path}」本来就没有，删不了`
    if (item.why === 'notNumber') return t`「${path}」原来不是数字，加减不了`
    if (item.why === 'noFrom') return t`「${path}」要搬的那一项不存在`
    return t`「${path}」这条没改动任何变量`
  }
  if (item.kind === 'unknown') return item.near ? t`卡里没有「${path}」，应该是「${item.near}」` : t`卡里没有「${path}」这个变量，这条没记上`
  // The rules name the variable before their reason (「金钱: 要是 number」): said once is enough.
  if (item.kind === 'rule') return path ? t`「${path}」不符合卡的规则：${ruleWords(String(item.why ?? '').replace(`${path}: `, ''))}` : item.earlier ? t`这一轮之前的变量就不符合卡的规则，规则整轮没生效：${ruleWords(item.why)}` : t`这轮的变量不符合卡的规则，规则整轮没生效：${ruleWords(item.why)}`
  return ''
}

/** 修好这轮变量 / 核对这轮变量: the model writes the latest reply's update block again; it takes the old one's place. */
async function fixVars(nodeId) {
  const chatId = ui.chat?.id
  if (!chatId || ui.generating || ui.busy.has(chatId)) return
  ui.busy.set(chatId, { kind: 'fixVars' })
  renderChat()
  renderChats()
  toast(t`正在重写这一轮的变量更新……`, 120000)
  try {
    const view = await api(`/api/chats/${chatId}/nodes/${nodeId}/fix-update`, { method: 'POST', body: {} })
    ui.busy.delete(chatId)
    if (ui.chat?.id === chatId) setChat(view)
    const node = view.path.at(-1)
    const left = node.varIssues?.length ?? 0
    const count = node.varFix?.count ?? 0
    toast(left ? t`改过了，还有 ${left} 处没更新上，可以再点一次「修好」或「撤销」` : count ? t`已修好这轮变量，${count} 项变了` : t`已重写这轮的变量更新，变量没有变化`, 6000)
  } catch (error) {
    toast(error.status === 499 ? t`已停止修复，什么都没改` : error.message, 8000)
  } finally {
    ui.busy.delete(chatId)
    if (ui.chat?.id === chatId) renderChat()
    renderChats()
  }
}

/** 撤销修复: the latest reply's update block and variables as they were before 修好. */
async function undoFix(nodeId) {
  const chatId = ui.chat?.id
  if (!chatId || ui.generating || ui.busy.has(chatId)) return
  try {
    const view = await api(`/api/chats/${chatId}/nodes/${nodeId}/undo-fix`, { method: 'POST', body: {} })
    if (ui.chat?.id === chatId) setChat(view)
    toast(t`已撤销修复，变量换回了修之前的样子`, 4000)
  } catch (error) {
    toast(error.message, 8000)
  }
}

/**
 * 重写选项 on the latest reply of a chat whose preset asks for <choices>: 换一组 when it has them, 补写 (with a
 * warning) when it has none; a card's own options (🩶探索选项🩶…) are its format, left alone.
 */
function choicesRewrite(chat, node, raw, choices) {
  const own = choicesOf(raw).length > 0
  if (!own && choices.length) return null
  const rewriting = ui.busy.get(chat.id)?.kind === 'choices'
  return {
    missing: !own,
    label: rewriting ? t`重写中…` : own ? t`换一组选项` : t`补写选项`,
    hint: t`只重写这一轮结尾的四个行动选项，正文不动。用写这条回复的模型，读的是和下一轮一样的上下文（命中缓存）`,
    attrs: busyOff(),
    onClick: () => rewriteChoices(node.id),
  }
}

/** The options with 换一组选项 at their foot. */
function withRewrite(list, rewrite) {
  if (rewrite && !rewrite.missing) {
    list.append(el('button', { type: 'button', class: 'choices-again', title: rewrite.hint, ...rewrite.attrs, onclick: rewrite.onClick }, [el('span', { class: 'act-icon', html: ACTION_ICONS.redo }), el('span', { text: rewrite.label })]))
  }
  return list
}

/** 重写选项: the model writes the latest reply's four choices again; they replace its own (or are added). */
async function rewriteChoices(nodeId) {
  const chatId = ui.chat?.id
  if (!chatId || ui.generating) return
  ui.busy.set(chatId, { kind: 'choices' })
  renderChat()
  renderChats()
  toast(t`正在重写选项……`, 120000)
  try {
    const view = await api(`/api/chats/${chatId}/nodes/${nodeId}/rewrite-choices`, { method: 'POST', body: {} })
    ui.busy.delete(chatId)
    if (ui.chat?.id === chatId) setChat(view)
    toast(t`已换上新的选项`, 4000)
  } catch (error) {
    toast(error.status === 499 ? t`已停止重写，选项没有变` : error.message, 8000)
  } finally {
    ui.busy.delete(chatId)
    if (ui.chat?.id === chatId) renderChat()
    renderChats()
  }
}

/** 补写变量: the model writes the latest reply's missing update block; it is appended and the state follows. */
async function fillUpdate(nodeId) {
  const chatId = ui.chat?.id
  if (!chatId || ui.generating) return
  ui.busy.set(chatId, { kind: 'fill' })
  renderChat()
  renderChats()
  toast(t`正在补写变量更新……`, 120000)
  try {
    const view = await api(`/api/chats/${chatId}/nodes/${nodeId}/fill-update`, { method: 'POST', body: {} })
    ui.busy.delete(chatId)
    if (ui.chat?.id === chatId) setChat(view)
    const changes = view.path.at(-1).stateChanges?.length ?? 0
    toast(changes ? t`已补写变量更新，${changes} 项变了` : t`已补写变量更新（模型认为这一轮没有变量变化）`, 6000)
  } catch (error) {
    toast(error.status === 499 ? t`已停止补写，什么都没改` : error.message, 8000)
  } finally {
    ui.busy.delete(chatId)
    if (ui.chat?.id === chatId) renderChat()
    renderChats()
  }
}

/** Token counts as the page says them: 8.6万 / 86K. */
const tokensText = n => new Intl.NumberFormat(document.documentElement.lang || undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n)

/** What a reply's turn held in the model's context, thinking left out (server/context.mjs contextUsed). */
function contextUsed(usage) {
  if (!usage) return 0
  const write = Number(usage.cacheWrite) || (Number(usage.cacheWrite5m) || 0) + (Number(usage.cacheWrite1h) || 0)
  const prompt = usage.prompt != null ? Number(usage.prompt) || 0 : (Number(usage.input) || 0) + (Number(usage.cacheRead) || 0) + write
  return prompt + Math.max(0, (Number(usage.output) || 0) - (Number(usage.thinking) || 0))
}

const windowSource = () => ({ set: t`你填的`, learned: t`供应商给的`, table: t`按官方文档`, guess: t`不认识这个模型，按 12.8 万估计` })

/** Why 压缩 is greyed out (chats.mjs compactBlock). */
const compactBlockText = () => ({
  none: t`还没有剧情可以压缩：聊满 2 轮之后才能压缩`,
  start: t`这段对话还不到 2 轮，不用压缩`,
  recent: t`上次压缩之后还不到 2 轮新剧情，不用压缩`,
  folded: t`回滚后这里只剩不到 2 轮：先点对话底部的「恢复」放回后面的回合，再压缩`,
  session: t`回滚收起的回合还在后面：先点「恢复」，或从这里接着写一轮再压缩`,
})

/** The 压缩 pill's meter: the last turn's context against the chat model's window and threshold (/api/models). */
function contextMeter(chat) {
  const tip = chat.path.at(-1)
  const info = ui.models.find(m => m.id === (chat.model || ui.defaultModel))?.context
  if (!info || tip?.role !== 'assistant') return null
  if (tip.compaction) return { text: t`已压缩`, near: false, title: t`下一轮从剧情存档和最近两轮原文开始。` }
  const auto = ui.settings?.compaction?.auto !== false
  const limits = t`这个模型上限 ${tokensText(info.window)}（${windowSource()[info.source] ?? ''}），用到 ${tokensText(info.threshold)} 时${auto ? t`自动压缩` : t`提醒压缩`}。`
  // Nothing sent yet: the first turn's count comes with its reply.
  if (tip.id === 'root') return { text: `0/${tokensText(info.window)}`, near: false, title: t`还没有发过：第一轮之后显示实际用了多少（开头就会带上角色卡、预设和常驻世界书）。${limits}` }
  const used = contextUsed(tip.usage)
  // The fixed prefix (card, constant worldbook entries, preset) stays through compaction: when it is half the
  // threshold or more, compacting cannot bring the chat down for long, and the meter says why.
  const prefix = chat.systemPromptTokens ?? 0
  const heavy = prefix >= info.threshold * 0.5
  const fixed = prefix ? t`其中固定前缀（角色卡、常驻世界书、预设）约 ${tokensText(prefix)}，压缩压不掉它。` : ''
  const advice = heavy ? t`这张卡的固定前缀很大，压缩后也会很快再满：可以把大段的常驻世界书条目改成按关键词触发，或者在「上下文压缩」里把百分比调高。` : ''
  // A reply with no count (imported from SillyTavern): the window only.
  if (!used) return { text: `—/${tokensText(info.window)}`, near: false, heavy, title: [t`这条回复没有用量记录，发下一轮之后显示。${limits}`, fixed, advice].filter(Boolean).join('\n') }
  return {
    text: `${tokensText(used)}/${tokensText(info.window)}`,
    near: used >= info.threshold,
    heavy,
    title: [t`上下文已用 ${tokensText(used)} token（上一轮实际计算的，不算思考），${limits}`, fixed, advice].filter(Boolean).join('\n'),
  }
}

// Chats already told their fixed prefix is most of the threshold: once each in this page.
const toldHeavy = new Set()
// 聊天发图: chats where it was said that the model got none of the earlier pictures; once each.
const toldPicturesLeft = new Set()

// Reminders already given (自动压缩 off): once per chat and reply.
const reminded = new Set()

/** 自动压缩 off: past the threshold, say so once, with the button. */
function remindCompaction(chat) {
  if (ui.settings?.compaction?.auto !== false || !chat.compactable) return
  const meter = contextMeter(chat)
  const key = `${chat.id}/${chat.path.at(-1)?.id}`
  if (!meter?.near || reminded.has(key)) return
  reminded.add(key)
  toast(t`上下文快满了（${meter.text}），建议压缩成剧情存档再接着写。`, 15000, { action: { text: t`压缩`, run: () => compactNow() } })
}

/** 压缩后重试: the turn was too long for the model; its words are back in the input box. */
const compactThenSend = guard(async chatId => {
  if (ui.chat?.id !== chatId || ui.generating) return
  if ((await runCompaction()) && ($('input').value.trim() || chatPictures.count())) await send()
})

/**
 * Ask the model that wrote the story for an archive (or `options.model`, or none: keepRecent).
 * A story read in parts shows which part it is at. A failure offers the ways on (compactFallback).
 * → the chat compacted (its view), or false.
 */
async function runCompaction(options = {}) {
  const chatId = ui.chat.id
  const title = ui.chat.title
  ui.busy.set(chatId, { kind: 'compact' })
  renderChat()
  renderChats()
  toast(options.keepRecent ? t`正在保留最近两轮……` : t`正在写剧情存档，长对话大约要半分钟到一分钟……`, 180000)
  let shown = 1
  const progress = setInterval(async () => {
    const { parts } = await api(`/api/chats/${chatId}/compact`).catch(() => ({ parts: 0 }))
    if (parts > shown && ui.busy.get(chatId)?.kind === 'compact') {
      shown = parts
      toast(t`正在写剧情存档：故事太长，分段读，第 ${parts} 段……`, 180000)
    }
  }, 2500)
  try {
    const view = await api(`/api/chats/${chatId}/compact`, { method: 'POST', body: options })
    ui.busy.delete(chatId)
    // Not always the last message: with the latest reply deleted it shows on the one before (chats.mjs chatView).
    const info = view.path.findLast(node => node.compaction).compaction
    const done = info.kept
      ? t`已压缩：只保留了最近两轮原文${info.chars > 200 ? t`和之前的存档` : ''}。可以在「查看 / 修改」里补写要记住的内容。`
      : t`已压缩：前 ${info.turns} 轮 → ${fmt(info.chars)} 字剧情存档。下一轮在新的上下文里接着写。`
    if (ui.chat?.id === chatId) {
      setChat(view)
      toast(done, 7000)
    } else {
      toast(t`「${title}」${done}`, 7000)
    }
    return view
  } catch (error) {
    if (error.status === 499) toast(t`已停止压缩，什么都没改`, 6000)
    // Refused for a reason it names (too few turns, a rollback): nothing else to try.
    else if (error.status === 400 || error.status === 409 || ui.chat?.id !== chatId) toast(error.message, 9000)
    else {
      ui.busy.delete(chatId)
      return compactFallback(error, options)
    }
    return false
  } finally {
    clearInterval(progress)
    ui.busy.delete(chatId)
    if (ui.chat?.id === chatId) renderChat()
    renderChats()
  }
}

/**
 * A compaction that failed: try again, have another model write it (longer windows first),
 * or keep only the last turns. However long the story, there is always a way on.
 */
async function compactFallback(error, tried) {
  const dialog = $('compact-fail-dialog')
  const models = ui.models
    .filter(m => !m.subscription && m.context)
    .sort((a, b) => b.context.window - a.context.window)
  // The one that just failed is not the first offered.
  const failed = tried.model || ui.chat.path.at(-1).model
  const offered = models.find(m => m.id !== failed)?.id
  $('compact-fail-text').textContent = error.message
  $('compact-fail-model').replaceChildren(
    ...models.map(m => el('option', { value: m.id, text: t`${m.group} · ${m.label}（${tokensText(m.context.window)}）`, selected: m.id === offered })),
  )
  $('compact-fail-other').hidden = !models.length
  // The 正在写剧情存档 note would stay up behind the window.
  hideToast()
  dialog.showModal()
  const choice = await new Promise(resolve => {
    const onClick = event => {
      const button = event.target.closest('button[value]')
      if (button) done(button.value)
    }
    const onClose = () => done('cancel')
    function done(value) {
      dialog.removeEventListener('click', onClick)
      dialog.removeEventListener('close', onClose)
      if (dialog.open) dialog.close()
      resolve(value)
    }
    dialog.addEventListener('click', onClick)
    dialog.addEventListener('close', onClose)
  })
  if (choice === 'retry') return runCompaction(tried)
  // Asked for all the same (compactNow): so is the way on.
  const again = tried.again ? { again: true } : {}
  if (choice === 'model') return runCompaction({ model: $('compact-fail-model').value, ...again })
  if (choice === 'keep') return runCompaction({ keepRecent: true, ...again })
  return false
}

/**
 * 压缩: the model that wrote the last turn writes the archive (its cache read), unless another
 * is picked in the window (any provider's model; the server falls back the same way, compactionTarget).
 */
const compactNow = guard(async () => {
  let again = false
  if (!ui.chat.compactable) {
    const path = ui.chat.path
    const tip = path.at(-1)
    const since = path.slice(path.findLastIndex(node => node.compaction) + 1).filter(node => node.role === 'user').length
    // Too few turns to be worth it, by the usual measure; the player may know better (a model with a shorter
    // context next, a compaction that only kept the last turns): asked, not refused.
    if (tip?.compaction && ui.chat.compactBlock === 'recent' && !tip.compaction.imported) {
      if (!confirm(t`这里刚压缩过（${tip.compaction.kept ? t`只保留了最近两轮原文` : t`${fmt(tip.compaction.chars ?? tip.compaction.summary?.length ?? 0)} 字的存档`}），之后还没有新剧情。\n\n重新写这份存档吗？可以换一个模型来写；新的写好之前，旧的不动。`)) return
      again = true
    } else if (since >= 1 && (ui.chat.compactBlock === 'recent' || ui.chat.compactBlock === 'start')) {
      const why = ui.chat.compactBlock === 'recent' ? t`上次压缩之后只有 ${since} 轮新剧情，平时不用压缩。` : t`这段对话只有 ${since} 轮，平时不用压缩。`
      if (!confirm(`${why}\n\n${t`还是要现在压缩吗？比如接下来要换一个上下文更短的模型。`}`)) return
      again = true
    } else {
      toast(compactBlockText()[ui.chat.compactBlock] ?? t`上次压缩之后还不到 2 轮新剧情，不用压缩`, 5000)
      return
    }
  }
  const own = ui.chat.path.at(-1).model || ''
  const select = $('compact-model')
  const others = ui.models.filter(m => !m.subscription && m.id !== own)
  const withWindow = m => (m.context ? t`${m.group} · ${m.label}（${tokensText(m.context.window)}）` : `${m.group} · ${m.label}`)
  select.replaceChildren(
    el('option', { value: '', text: own ? t`${labelOf(own)}（写最后一轮的模型，能读缓存）` : t`写这段剧情的模型（默认）` }),
    ...others.map(m => el('option', { value: m.id, text: withWindow(m) })),
  )
  const note = () => {
    $('compact-model-note').textContent = select.value
      ? t`换了模型读不了这段剧情的缓存，这一次会比平时的一轮贵一些。`
      : t`会调用一次模型写存档，大约花一轮的额度。`
  }
  select.onchange = note
  note()
  const dialog = $('compact-dialog')
  dialog.showModal()
  const choice = await new Promise(resolve => {
    const onClick = event => {
      const button = event.target.closest('button[value]')
      if (button) done(button.value)
    }
    const onClose = () => done('cancel')
    function done(value) {
      dialog.removeEventListener('click', onClick)
      dialog.removeEventListener('close', onClose)
      if (dialog.open) dialog.close()
      resolve(value)
    }
    dialog.addEventListener('click', onClick)
    dialog.addEventListener('close', onClose)
  })
  if (choice === 'compact') await runCompaction({ ...(select.value ? { model: select.value } : {}), ...(again ? { again: true } : {}) })
})

/**
 * 预设的压缩要求、记忆要求 (plans/57): which a compaction was written by, said where its archive is shown; one that
 * was set aside (what came by it was no archive) is said so.
 */
function asksLine(asks) {
  if (!asks) return ''
  const said = []
  if (asks.compact) said.push(asks.compact.dropped ? t`预设「${asks.compact.presetName}」的压缩要求这次没用上：照它写出来的不像剧情存档，换回系统说明重写了。` : t`这次用了预设「${asks.compact.presetName}」的压缩要求（${asks.compact.replace ? t`替换` : t`追加`}）。`)
  if (asks.memory) said.push(asks.memory.dropped ? t`预设「${asks.memory.presetName}」的记忆要求这次没用上。` : t`记忆条目用了预设「${asks.memory.presetName}」的记忆要求。`)
  return said.join('')
}

function openRecap(node) {
  const info = node.compaction
  ui.recapNode = node.id
  $('recap-text').value = info.summary
  $('recap-text').readOnly = !info.editable
  $('recap-save').hidden = !info.editable
  $('recap-drop').hidden = !info.editable || info.continued || Boolean(info.imported)
  const source = info.imported
    ? t`从「${info.imported.title || info.imported.card || t`剧情存档`}」导入，${info.model ? t`${labelOf(info.model)} 写的，` : ''}`
    : t`${labelOf(info.model)} 写的，`
  $('recap-meta').textContent =
    t`${source}覆盖前 ${info.turns} 轮，${fmt(info.chars)} 字。` + asksLine(info.asks) +
    (!info.editable
      ? t`后面又压缩过，模型现在读的是最后那份存档，所以这份只能查看。`
      : info.continued
        ? t`可以直接修改，从下一轮起模型读改过的版本；已经写出来的回复不变。改完的第一轮要重新写一次缓存，会贵一点。`
        : t`还没接着写，可以直接修改，下一轮会带上改过的版本。`)
  $('recap-dialog').showModal()
}

const saveRecap = guard(async () => {
  const view = await api(`/api/chats/${ui.chat.id}/compaction`, { method: 'PUT', body: { nodeId: ui.recapNode, summary: $('recap-text').value } })
  const info = view.path.find(node => node.id === ui.recapNode)?.compaction
  setChat(view)
  $('recap-dialog').close()
  if (view.edit?.missed && subscriptionPage) return toast(subscriptionPage.ARCHIVE_MISSED, 8000)
  toast(!view.edit?.unchanged && info?.continued ? t`存档已保存，从下一轮起模型读改过的版本` : t`存档已保存`)
})

const dropRecap = guard(async () => {
  if (!confirm(t`撤销这次压缩？下一轮会照常接着原来的上下文写。`)) return
  setChat(await api(`/api/chats/${ui.chat.id}/compaction?nodeId=${encodeURIComponent(ui.recapNode)}`, { method: 'DELETE' }))
  $('recap-dialog').close()
  toast(ui.chat.keptMemory ? t`压缩后改过记忆，这次只撤销了剧情存档，记忆保留现在的样子` : t`已撤销压缩`)
})

// ─── Story archive: export / import (server/chats.mjs exportStory) ──────

const STORY_FORMAT = 'agent-tavern-story'

// The phone app's bridge (android MainActivity.Bridge). The WebView puts it in every frame, card frames too, so each
// call carries this launch's key: a cookie the app sets, which an opaque-origin card frame cannot read.
const android = (() => {
  const native = window.AgentTavernAndroid
  const key = /(?:^|;\s*)cicatavern_bridge=(\w+)/.exec(document.cookie)?.[1]
  return native && key
    ? {
        saveFile: (name, text) => native.saveFile(key, name, text),
        // A binary file from this server into Downloads (a chat package, a card's PNG); the app says how it went. null in an app from before it.
        saveDownload: native.saveDownload ? (path, name, mime) => native.saveDownload(key, path, name, mime) : null,
        // 全屏 in the visual novel: the WebView has no fullscreen of its own, the app hides the phone's bars. null in an app from before it.
        setFullscreen: native.setFullscreen ? on => native.setFullscreen(key, on) : null,
        // The phone's own bars in the page's colour, their icons dark or light to match. null in an app from before it.
        setBars: native.setBars ? color => native.setBars(key, color) : null,
        // 后台运行: the phone's battery settings for this app, and the CPU kept on while a reply is written. null in an app from before them.
        openBatterySettings: native.openBatterySettings ? () => native.openBatterySettings(key) : null,
        batteryFree: native.batteryFree ? () => native.batteryFree(key) : null,
        keepAwake: native.keepAwake ? on => native.keepAwake(key, on) : null,
        installUpdate: (url, sha256) => native.installUpdate(key, url, sha256),
        cancelUpdate: () => native.cancelUpdate(key),
        updateState: () => native.updateState(key),
        // Where the story was left and the drafts, in the app's own files (web/device-reading.js). null in an app from before them.
        shelf: native.readingRead
          ? {
              read: name => native.readingRead(key, name),
              write: (name, text) => native.readingWrite(key, name, text),
              drafts: () => native.readingDrafts(key),
              forget: () => native.readingForget(key),
            }
          : null,
      }
    : null
})()

window.addEventListener('barcolor', event => android?.setBars?.(event.detail))

// ─── 手机后台 ─────────────────────────────────────────────────────────
// Many phones stop an app or its network once it is out of sight, and a reply is cut off. A turn that fails that way
// after the page went away says where to change it (设置 → 更多 → 后台运行).
const onPhone = () => document.documentElement.dataset.edition === 'android' || matchMedia('(hover: none) and (pointer: coarse)').matches
const CUT_OFF = /连不上|连接|断开|断了|中断|超时|网络|timed? ?out|network|socket|terminated|ECONN|fetch failed|failed to fetch|load failed/i
const TURN_MARK = 'turnInProgress'
const backgroundHelp = () => ({ text: t`怎么设置`, run: guard(async () => {
  await openSettings()
  settingsMenu.show('background')
}) })

/** In the phone app, the server lives and dies with the page: a turn still marked at the start was stopped with them. */
function markTurn(on) {
  if (!android) return
  android.keepAwake?.(on)
  try {
    if (on) localStorage.setItem(TURN_MARK, '1')
    else localStorage.removeItem(TURN_MARK)
  } catch {
    // Private storage: nothing to say next time.
  }
}

function sayTurnStopped() {
  let marked = false
  try {
    marked = Boolean(android && localStorage.getItem(TURN_MARK))
    localStorage.removeItem(TURN_MARK)
  } catch {
    return
  }
  if (marked && !ui.chat?.running) toast(t`上一轮没写完，应用可能在后台被系统停掉了`, 15000, { action: backgroundHelp() })
}

function renderBattery() {
  const open = $('battery-open')
  open.hidden = !android?.openBatterySettings
  const free = android?.batteryFree?.()
  $('battery-state').textContent = free === undefined ? '' : free ? t`这台手机已经允许 CicaTavern 不受电池优化限制。` : t`这台手机还在对 CicaTavern 做电池优化。`
}

/** A file name without the characters a file system refuses. */
const fileName = name => name.replace(/[\\/:*?"<>|]+/g, ' ').trim()

/** In the phone app: (path, name, mime) → a file of this server into Downloads, for pages a <a download> does nothing in; else null. */
function phoneDownload() {
  return android?.saveDownload ? (path, name, mime) => savedToDownloads(android.saveDownload(path, fileName(name), mime)) : null
}

/** A file this server has (a picture, an export) saved under `name`: into Downloads on the phone, else as the browser saves. */
function downloadPath(path, name, mime) {
  const phone = phoneDownload()
  if (phone) return phone(path, name, mime)
  const link = el('a', { href: path, download: fileName(name) })
  document.body.append(link)
  link.click()
  link.remove()
}

/** The phone app took a file to save (saveDownload): it says itself when it is in Downloads. */
function savedToDownloads(started) {
  toast(started ? t`正在保存到「下载」文件夹…` : t`保存失败`, 4000)
}

/** Save a text file (JSON unless `type` says otherwise), then toast `message` (one toast, so the Android note is not overwritten). */
async function saveFile(name, text, message = '', type = 'application/json') {
  const filename = name.replace(/[\\/:*?"<>|]+/g, ' ').trim()
  // The Android WebView ignores <a download>; the app saves to Downloads itself.
  if (android) {
    // Its saveFile marks every file as JSON (Android then names a .txt "….txt.json"): other kinds are handed to the
    // server for a moment and fetched from there, as the 对话包 is.
    if (type !== 'application/json' && android.saveDownload) {
      const { path } = await api('/api/text-exports', { method: 'POST', body: { type, text } })
      return savedToDownloads(android.saveDownload(path, filename, type))
    }
    const ok = android.saveFile(filename, text)
    toast(ok ? t`已保存到「下载」文件夹。${message}` : t`保存失败`, 9000)
    return
  }
  const url = URL.createObjectURL(new Blob([text], { type: type === 'application/json' ? type : `${type};charset=utf-8` }))
  const link = el('a', { href: url, download: filename })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
  // CicaTavern.app (launcher/mac) asks where to save in its own panel and says afterwards how it went:
  // nothing is said to be saved before it is, and nothing when the panel was cancelled.
  if (window.cicatavernNative?.saves) {
    addEventListener('cicatavern-save', event => {
      if (event.detail?.state === 'saved') toast(message || t`已保存`, 9000)
      else if (event.detail?.state === 'failed') toast(t`保存失败`, 9000)
    }, { once: true })
    return
  }
  if (message) toast(message, 9000)
}

async function downloadStory(nodeId, chatId = ui.chat.id) {
  const archive = await api(`/api/chats/${chatId}/archive?nodeId=${encodeURIComponent(nodeId)}`)
  saveFile(t`${archive.title} 剧情存档.json`, JSON.stringify(archive, null, 2),
    t`已导出：前 ${archive.turns} 轮的剧情存档、最近 ${archive.recent.filter(m => m.role === 'user').length} 轮原文和变量。在角色卡下点「导入存档」就能接着写。`)
}

// ─── 导出对话: the ⇩ on a chat's row ────────────────────────────────────
// The 对话包 (every branch and picture, to import on another device), or the branch on screen as a text file to read
// or keep: .txt, or .md for a notes app.
const STORY_ONLY_KEY = 'cicatavern.textExportStoryOnly'
function textStoryOnly() {
  try {
    return localStorage.getItem(STORY_ONLY_KEY) !== '0'
  } catch {
    return true
  }
}

/** What a chat's row does, in one menu (its ⋯). */
function chatMenu(anchor, chat) {
  const exports = !(document.documentElement.dataset.edition === 'android' && !android?.saveDownload)
  popMenu(anchor, [
    exports ? { label: t`导出对话`, onClick: () => chatExportMenu(anchor, chat) } : null,
    { label: t`重命名`, onClick: () => renameChat(chat) },
    '-',
    { label: t`删除对话`, danger: true, onClick: () => deleteChat(chat) },
  ].filter(Boolean))
}

function chatExportMenu(anchor, chat) {
  const storyOnly = textStoryOnly()
  popMenu(anchor, [
    { header: t`导出对话` },
    { label: t`对话包（.tavernchat）`, hint: t`打包整段对话（每一轮、每个分支和配图），在另一台设备上用「导入存档」导入`, onClick: () => downloadPackage(chat) },
    { label: t`SillyTavern 对话记录（.jsonl）`, hint: t`屏幕上这一支对话，回复的其他版本和变量一起带上，在 SillyTavern 里用「管理聊天文件 → 导入聊天」导入就能接着玩`, onClick: () => exportSillyTavernChat(chat) },
    { label: t`文本（.txt）`, hint: t`屏幕上这一支对话，从开场到最新一条，每条写在说话人名字下面`, onClick: () => exportChatText(chat.id, 'txt') },
    { label: t`Markdown（.md）`, hint: t`同文本，带标题和分隔线，适合放进笔记软件`, onClick: () => exportChatText(chat.id, 'md') },
    '-',
    {
      label: t`仅正文`,
      checked: storyOnly,
      hint: t`文本和 Markdown 去掉时间地点、状态栏、行动选项和角色卡画的面板，和「复制 → 仅正文」一样`,
      onClick: () => {
        try {
          localStorage.setItem(STORY_ONLY_KEY, storyOnly ? '0' : '1')
        } catch {}
        chatExportMenu(anchor, chat)
        openMenu?.querySelector('[role="menuitemcheckbox"]')?.focus()
      },
    },
  ])
}

function downloadPackage(chat) {
  const path = `/api/chats/${chat.id}/package`
  // The phone app saves it itself, under the name the server gives it.
  if (android?.saveDownload) return savedToDownloads(android.saveDownload(path, fileName(`${chat.title || chat.id}.tavernchat`), 'application/octet-stream'))
  const link = el('a', { href: path, download: '' })
  document.body.append(link)
  link.click()
  link.remove()
}

/** What the text says at a compaction point: before the opening of a chat continued from a story archive, else after the reply. */
function compactionNote(node) {
  const done = node.compaction
  if (!done) return null
  if (done.imported) return { before: t`从剧情存档「${done.imported.title || done.imported.card || t`导入的故事`}」接着写：存档之前的 ${done.turns} 轮不在这个对话里` }
  return { after: done.kept ? t`这里压缩了上下文` : t`这里压缩了上下文：前 ${done.turns} 轮写成了剧情存档` }
}

/**
 * Each message's parts as 复制 sorts them (messageParts), for 导出文本. Every reply is read as the latest one would be,
 * so its options and status come apart from its story; the messages are drawn off screen, a batch at a time, with
 * their card frames left as slots (their text read from their HTML) and the 楼层渲染 they need waited for.
 */
async function exportParts(chat) {
  const nodes = chat.path.filter(node => !node.hidden && node.id !== 'pending-user')
  const depth = new Map(chat.path.map((node, i) => [node.id, chat.path.length - 1 - i]))
  const displays = () => {
    const pass = drawingPass(chat)
    return nodes.map(node => replyDisplay(chat, node, node.role !== 'user', depth.get(node.id), pass))
  }
  displays()
  while (displayAsked.size) await Promise.all([...displayAsked])
  const shown = displays()
  const rolls = node => [
    node.check ? rules.play?.rollLine(node.check) ?? node.text : null,
    node.battle ? rules.play?.battleLine(node.battle, rules.book) ?? node.text : null,
  ].filter(Boolean).map(text => ({ kind: 'status', text: async () => text }))
  const out = new Map()
  const sheet = document.body.appendChild(el('div', { class: 'export-sheet', 'aria-hidden': 'true' }))
  try {
    for (let at = 0; at < nodes.length; at += 100) {
      const batch = nodes.slice(at, at + 100).map((node, i) => {
        const display = shown[at + i]
        const reply = node.role !== 'user'
        const article = el('article', { class: 'msg' }, [
          reply && display.time ? timeBox(el, display.time) : null,
          node.auto ? null : messageBody(display.shown, null, { lazy: true, group: reply ? groupFor(chat) : null }),
          reply && !display.cardStatus ? statusFor(chat, node) : null,
        ])
        return { node, display, article }
      })
      sheet.replaceChildren(...batch.map(item => item.article))
      // 视觉小说格式: the speaker before a line is drawn by CSS, out of the text: here it is written in.
      if (currentLook().speakers) for (const speaker of sheet.querySelectorAll('.speaker[data-name]')) speaker.textContent = t`${speaker.dataset.name}：`
      for (const { node, display, article } of batch) {
        // 直连对话: the reply's own Markdown, not what it draws.
        const own = node.auto ? [] : chat.cardId === DIRECT_CARD ? [{ kind: 'story', text: async () => display.shown }] : messageParts(article, node, display.choices)
        const parts = [...own, ...rolls(node)]
        out.set(node.id, await Promise.all(parts.map(async part => ({ kind: part.kind, text: await part.text() }))))
      }
    }
  } finally {
    sheet.remove()
  }
  return out
}

/** 导出 SillyTavern 对话记录: the branch on screen as SillyTavern's .jsonl (server/chats.mjs exportSillyTavern). */
const exportSillyTavernChat = guard(async chat => {
  const { text, filename } = await api(`/api/chats/${chat.id}/sillytavern`)
  // octet-stream: Android's Downloads would put .txt after a text file's .jsonl.
  await saveFile(filename, text, t`已导出「${fileName(filename)}」。在 SillyTavern 里打开同一张角色卡，用「管理聊天文件 → 导入聊天」选这个文件。`, 'application/octet-stream')
})

/** 导出文本: the branch on screen, from the opening to the latest reply, as a .txt or .md file. */
const exportChatText = guard(async (chatId, format) => {
  const chat = ui.chat?.id === chatId ? ui.chat : await api(`/api/chats/${chatId}`)
  await Promise.all([loadRules(chat), loadCardDetail(chat.cardId), loadPresetDetail(chat.presetId)])
  const parts = await exportParts(chat)
  const text = chatText(chat.path, {
    format,
    storyOnly: textStoryOnly(),
    title: chat.title,
    date: t`导出于 ${new Date().toLocaleString(locale)}`,
    nameOf: node => speakerName(chat, node),
    partsOf: node => parts.get(node.id),
    notesOf: compactionNote,
    marks: { name: name => t`【${name}】`, note: text => t`（${text}）`.trim() },
  })
  const name = `${chat.title || chat.id}.${format}`
  await saveFile(name, text, t`已导出「${fileName(name)}」`, format === 'md' ? 'text/markdown' : 'text/plain')
})

/**
 * Export from the latest reply. The summary must cover the story: with two or
 * more turns since the last compaction, compact first (one model call).
 */
const exportStory = guard(async node => {
  const chat = ui.chat
  if (!node.compaction && chat.compactable) {
    const ask =
      t`导出前要先把剧情压缩成存档（上次压缩后新增 ${chat.compactable} 轮）。\n\n` +
      t`会调用一次模型写存档（${labelOf(node.model || chat.model || ui.defaultModel)}，大约花一轮的额度），之后的对话也会接着这份存档写。继续？`
    if (!confirm(ask)) return
    // From the chat compacted, whichever is open by then.
    const compacted = await runCompaction()
    if (!compacted) return
    return downloadStory(compacted.path.findLast(n => n.compaction).id, chat.id)
  }
  const index = chat.path.findIndex(n => n.id === node.id)
  if (!chat.path.slice(0, index + 1).some(n => n.compaction)) throw new Error(t`剧情还不到 2 轮，先多写几轮再导出`)
  await downloadStory(node.id)
})

const exportRecap = guard(async () => {
  await downloadStory(ui.recapNode)
})

/** Start a chat for the selected card from an archive. Returns a line for the import toast. */
async function importStory(archive) {
  if (!ui.cardId) throw new Error(t`先在左边选一张角色卡，存档会导入成它的新对话`)
  const card = ui.cards.find(c => c.id === ui.cardId)
  if (archive.card && card && archive.card !== card.name && !confirm(t`这份存档来自「${archive.card}」，要导入到「${card.name}」下接着写吗？`)) {
    return null
  }
  await openCreatedChat(() => api('/api/chats/import', { method: 'POST', body: { cardId: ui.cardId, archive } }))
  return t`剧情存档「${archive.title || archive.card}」（${archive.turns} 轮）`
}

const PACKAGE_MAGIC = 'AGENT-TAVERN-CHAT 1\n'

/**
 * A whole chat from another device (server/transfer.mjs): the header creates the
 * chat under the card of the same name, then each picture is uploaded on its own.
 */
async function importPackageFile(file) {
  const head = await file.slice(0, 64).text()
  if (!head.startsWith(PACKAGE_MAGIC)) throw new Error(t`「${file.name}」不是酒馆的对话包`)
  const line = head.slice(PACKAGE_MAGIC.length, head.indexOf('\n', PACKAGE_MAGIC.length))
  const start = new TextEncoder().encode(`${PACKAGE_MAGIC}${line}\n`).length
  const end = start + Number(line)
  const header = JSON.parse(await file.slice(start, end).text())
  const { media = [], ...rest } = header
  const result = await api('/api/chats/import-package', { method: 'POST', body: { cardId: ui.cardId, header: rest } })
  let failed = 0
  for (const [index, picture] of media.entries()) {
    toast(t`「${result.chat.title}」：上传配图 ${index + 1}/${media.length}`, 2000)
    const res = await fetch(`/api/chats/${result.chat.id}/media/${picture.file}`, {
      method: 'PUT',
      headers: { 'x-agent-tavern': '1', 'content-type': 'application/octet-stream' },
      body: file.slice(end + picture.offset, end + picture.offset + picture.length),
    }).catch(() => null)
    if (!res?.ok) failed++
  }
  return { ...result, pictures: media.length, failed }
}

async function importPackages(files) {
  const before = navigation.version
  const done = []
  for (const file of files) {
    try {
      done.push(await importPackageFile(file))
    } catch (error) {
      toast(error.message, 8000)
    }
  }
  if (!done.length) return
  const last = done.at(-1)
  if (before === navigation.version) await selectCard(last.cardId, { chatId: last.chat.id })
  const notes = done.map(d => t`「${d.chat.title}」→ ${d.cardName}${d.pictures ? t`，配图 ${d.pictures - d.failed}/${d.pictures}` : ''}${d.missingPreset ? t`，没有预设「${d.missingPreset}」，先导入它再到预设里选上` : ''}`)
  toast(t`已导入 ${done.length} 段对话：${notes.join(t`；`)}`, 10000)
}

// Past this many characters an imported chat is worth compacting before it continues.
const LONG_IMPORT = 60000

/** A card name without its version (沈念念-青峰签到系统-v1.6 → 沈念念-青峰签到系统). */
const unversioned = name => String(name ?? '').trim().replace(/[\s_-]*v?\d+(?:\.\d+)*$/i, '').trim()

/**
 * A SillyTavern chat file (.jsonl) as a new chat under the selected card: every
 * turn comes in; a long one is offered a compaction before it continues, and a
 * last line with no reply goes back into the input box.
 */
const importSillyTavernFile = guard(async file => {
  if (!ui.cardId) throw new Error(t`先在左边选一张角色卡，对话会导入到它下面`)
  const text = await file.text()
  // Who the chat was with: the header's name, or (newer SillyTavern writes "unused" there) the first reply's.
  const head = text.split('\n', 8).map(line => {
    try {
      return JSON.parse(line)
    } catch {
      return null
    }
  })
  let character = String(head[0]?.character_name ?? '')
  if (!character || character === 'unused') character = String(head.find(row => typeof row?.mes === 'string' && !row.is_user && !row.is_system)?.name ?? '')
  const card = ui.cards.find(c => c.id === ui.cardId)
  if (character && card && unversioned(character) !== unversioned(card.name) && !confirm(t`这段对话是和「${character}」的，要导入到「${card.name}」下吗？`)) return
  toast(t`正在导入「${file.name}」……`, 60000)
  const view = await openCreatedChat(() => api('/api/chats/import-sillytavern', { method: 'POST', body: { cardId: ui.cardId, filename: file.name, text } }))
  if (!view) return
  const { turns, chars, pendingInput } = view.imported
  if (pendingInput) fillInput(pendingInput)
  toast(t`已导入「${file.name}」：${turns} 轮、${fmt(chars)} 字${pendingInput ? t`；最后一句还没有回复，放回了输入框` : ''}。`, 7000)
  if (chars > LONG_IMPORT && view.compactable) {
    const ask =
      t`这段对话有 ${turns} 轮、约 ${fmt(chars)} 字。接着写时，每一轮都会把它整个发给模型，又慢又费额度。\n\n` +
      t`先压缩成剧情存档吗？会用 ${labelOf(ui.chat.model || ui.defaultModel)} 把全文读一遍（太长的分几段读），之后每轮只发存档和最近两轮。原文都留着，随时可以往上翻看。`
    if (confirm(ask)) await runCompaction()
  }
})

const importStoryFile = guard(async file => {
  const json = await jsonOf(file)
  if (json?.format !== STORY_FORMAT) throw new Error(t`这不是酒馆导出的剧情存档`)
  const line = await importStory(json)
  toast(line === null ? t`存档没有导入` : t`已导入${line}。下一轮在新的上下文里接着写。`, 6000)
})

function tipId() {
  const path = ui.chat.path
  const last = path.at(-1)
  // The latest reply may be deleted, and so not in the path: the next turn still follows it.
  return ui.chat.replyTip ?? (last.role === 'assistant' ? last.id : last.parent)
}

/**
 * Shared streaming flow for a new turn or a regeneration. The stream belongs
 * to its chat, not to the screen: switching away keeps it running, switching
 * back redraws what has arrived (liveNodes).
 * @returns true when the turn was saved.
 */
/** @param options - 继续生成: { prefix: the reply as it was, hides: its id }; 编辑重发: { after: the node it is sent from }. */
const saveWarningText = () => t`回复已保存，但本轮全局变量未保存。请检查存储空间和写入权限，不要重复生成。`

/**
 * The plugins on this device that would change a turn's request and reply (the ability `transport`, plans/53) and have
 * not been answered here: each asked once, 允许 or 不允许, kept on this device (never synced: another device asks again).
 * Its answer changes in the plugin's row (设置 → 更多 → 插件). → false when the turn is not to go (none yet: the dialog
 * closed without an answer is a 不允许 for now, and the turn goes).
 */
async function askTransport() {
  const plugins = ui.globalScripts?.plugins ?? []
  if (!plugins.some(plugin => plugin.on === true && plugin.uses?.includes('transport'))) return true
  const { ask } = await api('/api/plugins/transport').catch(() => ({ ask: [] }))
  for (const plugin of ask) {
    const answer = await new Promise(resolve => {
      const box = el('dialog', { class: 'dialog ws-choice' })
      const pick = value => () => {
        resolve(value)
        box.close()
      }
      box.append(
        el('h2', { text: t`插件要改写请求` }),
        el('p', { text: t`「${plugin.name}」想改写发给模型的请求和收到的回复：在发出前改提示词和历史、加工具，回复显示和保存前替换或改写文字，回复断掉时再续写或重发（多发的请求照常计费）。` }),
        el('p', { class: 'small', text: t`它碰不到你的 API Key、地址和网络。改过的请求可能让提示词缓存失效。这个回答记在这台酒馆上，连到它的页面共用，可以在 设置 → 更多 → 插件 里改。` }),
        el('div', { class: 'row ws-actions' }, [
          el('button', { type: 'button', class: 'btn primary', text: t`允许`, onclick: pick('allow') }),
          el('button', { type: 'button', class: 'btn ghost', text: t`不允许`, onclick: pick('deny') }),
        ]),
      )
      box.addEventListener('close', () => {
        resolve(null)
        box.remove()
      })
      document.body.append(box)
      box.showModal()
    })
    if (answer) await api(`/api/plugins/${plugin.id}/transport`, { method: 'PUT', body: { decision: answer } }).catch(error => toast(error.message, 6000))
  }
  return true
}

// The scripts here that change a turn's request by SillyTavern's own events (web/request-scripts.js): a card's, its
// preset's, a global one's.
const requestScripts = createRequestScripts({
  el, api, frameListens,
  mayChange: owner => Boolean(owner) && !PLUGIN_OWNER.test(owner) && (isGlobalOwner(owner) || owner === ui.chat?.cardId || presetOwnerId(owner) === ui.chat?.presetId),
  decision: owner => scriptPermissions.decision(owner, 'request'),
  decide: (owner, answer) => scriptPermissions.decide(owner, 'request', answer),
  nameOf: owner => (presetOwnerId(owner) ? t`预设「${presetNameOf(owner)}」` : isGlobalOwner(owner) ? t`全局脚本「${globalScriptOf(owner)}」` : t`角色卡「${cardName(owner)}」`),
})

// A front-end generation belongs to the visible chat. Close before a switch,
// never on the next chat's listeners. Only a confirmed reply gets receipt events.
let visibleGeneration = null
function generationNotice() {
  const notice = {
    start(sent) {
      if (visibleGeneration === notice) return
      visibleGeneration?.end()
      visibleGeneration = notice
      broadcastEvent(TAVERN_EVENTS.MESSAGE_SENT, sent)
      broadcastEvent(TAVERN_EVENTS.GENERATION_STARTED, 'normal', {}, false)
    },
    end(stopped = false) {
      if (visibleGeneration !== notice) return
      visibleGeneration = null
      broadcastEvent(TAVERN_EVENTS.GENERATION_ENDED, (ui.chat?.path.length ?? 1) - 1)
      if (stopped) broadcastEvent(TAVERN_EVENTS.GENERATION_STOPPED)
    },
  }
  return notice
}

async function generate(endpoint, body, echoUserText, outcome = null, options = {}) {
  const chat = ui.chat
  if (navigation.pending || ui.turnNeedsRefresh || !chat || chat.cardId !== ui.cardId) return false
  const nodeId = body.parentId ?? body.nodeId ?? body.userNodeId
  if (nodeId && nodeId !== chat.replyTip && !chat.path.some(node => node.id === nodeId)) return false
  // 插件请求钩子: a plugin that changes requests and replies is asked about on each device, before its first turn there.
  if (!(await askTransport()) || ui.chat?.id !== chat.id) return false
  // A script of the card's or the preset's that would change the request: asked about the same way, before the first turn.
  const pageScripts = await requestScripts.ask()
  if (ui.chat?.id !== chat.id) return false
  if (pageScripts) body = { ...body, pageScripts: true }
  const recorded = perf.begin('reply', chat.title)
  const notice = generationNotice()
  try {
    return await writeTurn(chat, endpoint, body, echoUserText, outcome, options, notice)
  } finally {
    if (!notice.following) notice.end()
    turnsClosing.delete(chat.id)
    lookAtChat()
    recorded({ messages: ui.chat?.path.length })
  }
}

async function writeTurn(chat, endpoint, body, echoUserText, outcome, { prefix = '', hides = null, after = null, pictures = [] } = {}, notice) {
  const chatId = chat.id
  const title = chat.title
  const tipBefore = chat.path.at(-1)?.id
  const job = { kind: 'turn', text: prefix, note: '…', echo: echoUserText, pictures, by: [].concat(body?.by ?? []), outcome, hides, after, startedAt: Date.now() }
  ui.readFrom = null
  follow.on = true
  const due = replyDue = { chatId, view: chat, known: new Set(chat.path.map(node => node.id)) }
  ui.busy.set(chatId, job)
  markTurn(true)
  renderChat()
  lookAtChat()
  renderChats()
  perf.mark('turn.shown')
  const frames = perf.watchFrames()
  const box = $('transcript')
  // The freshly drawn turn animates in once; later redraws do not.
  box.querySelectorAll('.msg.streaming, .msg[data-id="pending-user"]').forEach(node => node.classList.add('enter'))
  const viewing = () => ui.chat?.id === chatId
  // The reply being written, looked up again only once it is gone (drawn anew): a long chat was searched at every chunk.
  let liveArticle = null
  const live = () => {
    if (!viewing()) return null
    if (!liveArticle?.isConnected || !liveArticle.classList.contains('streaming')) liveArticle = box.querySelector('.msg.streaming')
    return liveArticle
  }
  // 出字效果 (主题): the reply comes onto the page at an even pace, whatever lumps the model sends it in.
  // In the visual novel the transcript is out of sight, and the lines type out their own way (vn.js).
  job.reveal = createReveal({
    target: () => live()?.querySelector('.msg-body') ?? null,
    html: text => liveHtml(ui.chat, text),
    source: streamingText,
    scroller: box,
    following: () => follow.on,
    mode: vnUi.isOn(ui.chat.cardId) ? 'none' : currentReading().reveal,
    // FOLD_TAG's and this turn's own tags (heard at its start).
    folds: { test: name => FOLD_NAME.test(name) || (job.reasoningTags ?? []).some(tag => tag.toLowerCase() === String(name).toLowerCase()) },
    // 性能记录: each drawing, as 逐字刷新.
    timer: () => perf.start('live'),
  })
  if (prefix) job.reveal.begin(prefix)
  let finished = null
  let finishedNode = null
  let globalWriteFailed = false
  // A reply that stopped partway, kept as far as it went: { stopped, message }.
  let cutShort = null
  let failure = null
  // The connection went before the turn's end was heard (a phone's screen locked): the server writes on.
  let dropped = false
  // 已等 / 已写: the time under way, on the reply being written, every second.
  const ticking = setInterval(() => {
    const time = live()?.querySelector('.live-time')
    if (time) time.textContent = waitText(job)
    showTail(live(), job)
  }, 1000)
  try {
    await stream(`/api/chats/${chatId}/${endpoint}`, body, /** @param {import('../server/turn-events.mjs').TurnEvent} event */ event => {
      if ((event.type === 'delta' || event.type === 'reasoning') && !job.firstAt) job.firstAt = Date.now()
      job.heardAt = Date.now()
      if (event.type === 'start') {
        job.sheet = event.sheet ?? null
        job.reasoningTags = Array.isArray(event.reasoningTags) ? event.reasoningTags : []
        job.sent = true
        job.by = event.by ?? ''
        job.watch = Boolean(event.watch)
        if (viewing()) {
          const sent = ui.chat?.path.length ?? 1
          notice.start(sent)
          // 世界书本轮触发了哪些 (plans/56 第四节): to the card's frames, and to a plugin's that declared `book`.
          if (event.worldInfo) broadcastEventWhere(owner => {
            const plugin = pluginOfOwner(owner)
            return !plugin || (pluginRunnable(plugin) && plugin.uses?.includes('book'))
          }, TAVERN_EVENTS.WORLD_INFO_ACTIVATED, event.worldInfo)
        }
        if (viewing()) vnUi.streamed()
        job.note = prefix ? (event.api ? t`${event.api} 继续生成` : t`继续生成`) : event.newSession ? t`接着存档续写` : event.api ? t`${event.api} 续写` : event.fork ? t`分支续写` : t`续写`
        const note = live()?.querySelector('.live-note')
        if (note) note.textContent = job.note
        if (event.compacted?.removedChars && viewing()) toast(t`已清掉历史里堆积的变量列表（${fmt(event.compacted.removedChars)} 字）。这一轮会重写对话历史的缓存，固定前缀还在。`)
      } else if (event.type === 'page_request') {
        // The request is put together: through the scripts here that may change it, and back (the server waits).
        if (viewing()) requestScripts.answer(chatId, event)
        else api(`/api/chats/${chatId}/page-request`, { method: 'POST', body: { id: event.id, answer: {} } }).catch(() => {})
      } else if (event.type === 'lookup') {
        // 应用帮助: the assistant looking something up before it answers; the note goes back when the answer comes.
        job.noteBefore = job.noteBefore ?? (job.note)
        job.note = `${lookupText(event)}……`
        const note = live()?.querySelector('.live-note')
        if (note) note.textContent = job.note
      } else if (event.type === 'tool' || event.type === 'tool_done' || event.type === 'tool_wait') {
        // 直连对话's tools: a step begun, or done; one that waits for a yes shows its card above the input box (tools.js).
        job.noteBefore = job.noteBefore ?? (job.note)
        if (event.type === 'tool') (job.toolSteps = job.toolSteps ?? []).push({ name: event.name, args: event.args, said: event.said, running: true })
        else if (event.type === 'tool_done') Object.assign(job.toolSteps?.[event.step - 1] ?? {}, { running: false, ok: event.ok, summary: event.summary ?? undefined })
        const now = job.toolSteps?.at(-1)
        job.note = event.type === 'tool_wait' ? t`等你确认……` : now?.running ? `${stepText(now)}……` : t`在想下一步……`
        const note = live()?.querySelector('.live-note')
        if (note) note.textContent = job.note
        showLiveSteps(live(), job)
      } else if (event.type === 'retrying') {
        // A busy provider (Vertex AI's 429), asked again after a wait; the note goes back when the answer comes.
        job.noteBefore = job.noteBefore ?? (job.note)
        job.note = t`${event.provider} 繁忙，${Math.ceil(event.wait / 1000)} 秒后自动重试（第 ${event.attempt}/${event.of} 次）……`
        const note = live()?.querySelector('.live-note')
        if (note) note.textContent = job.note
      } else if (event.type === 'delta' || event.type === 'restart') {
        if (job.noteBefore != null && event.type === 'delta') {
          job.note = job.noteBefore
          job.noteBefore = null
          job.phase = null
          const note = live()?.querySelector('.live-note')
          if (note) note.textContent = job.note
        }
        // restart: the relay lost the system prompt (the card), and the answer is being asked for again.
        job.text = event.type === 'restart' ? prefix : job.text + event.text
        if (event.type === 'restart') job.reasoning = ''
        perf.mark('turn.first')
        if (event.type === 'restart') {
          job.reveal.reset()
          if (prefix) job.reveal.begin(prefix)
        }
        if (viewing()) {
          vnUi.streamed()
          tellStream({ chatId, text: job.text })
        }
        job.reveal.push(job.text)
        showLiveReasoning(live(), job)
      } else if (event.type === 'reasoning') {
        // 显示思考过程: the model's own thinking, before its answer.
        job.reasoning = (job.reasoning ?? '') + event.text
        showLiveReasoning(live(), job)
        job.reveal.nudge()
      } else if (event.type === 'rate_limit') {
        ui.rateLimit = event.info
        renderQuota(event.info)
      } else if (event.type === 'compacting') {
        // 自动压缩 before the turn (engine.compactBeforeTurn).
        job.note = t`上下文快满了，先压缩成剧情存档……`
        const note = live()?.querySelector('.live-note')
        if (note) note.textContent = job.note
      } else if (event.type === 'quiet') {
        job.quiet = event.seconds ? { seconds: event.seconds, at: Date.now(), begun: event.begun } : null
        showTail(live(), job)
      } else if (event.type === 'written') {
        // Only the streamed text is complete. The chat, its controls and the
        // plugin end events still wait for the committed done response.
        job.reveal.written()
        Object.assign(job, { phase: 'written', phaseAt: Date.now(), quiet: null })
        showTail(live(), job)
      } else if (event.type === 'rescuing') {
        // 断流补救 (plans/53): a plugin's onInterrupted writes on from, or asks again for, a reply that broke off.
        job.noteBefore = job.noteBefore ?? (job.note)
        job.note = t`插件「${event.plugin}」正在补救断掉的回复（第 ${event.round} 次）……`
        const note = live()?.querySelector('.live-note')
        if (note) note.textContent = job.note
        showTail(live(), job)
      } else if (event.type === 'continuing') {
        // 自动续写: the reply ran into the output limit, and what comes is written on from there.
        job.noteBefore = job.noteBefore ?? (job.note)
        job.note = t`写到了输出上限，正在接着写……`
        const note = live()?.querySelector('.live-note')
        if (note) note.textContent = job.note
        job.phase = 'continuing'
        showTail(live(), job)
      } else if (event.type === 'filling') {
        Object.assign(job, { phase: 'filling', phaseAt: Date.now() })
        showTail(live(), job)
        job.note = t`这轮没写变量更新，正在补写……`
        const note = live()?.querySelector('.live-note')
        if (note) note.textContent = job.note
      } else if (event.type === 'choosing') {
        Object.assign(job, { phase: 'choosing', phaseAt: Date.now() })
        showTail(live(), job)
        job.note = t`这轮没写行动选项，正在补写……`
        const note = live()?.querySelector('.live-note')
        if (note) note.textContent = job.note
      } else if (event.type === 'compacted') {
        if (viewing()) toast(t`上下文到了阈值，已自动压缩：前 ${event.turns} 轮 → ${fmt(event.chars)} 字剧情存档，这一轮从存档接着写。`, 7000)
      } else if (event.type === 'compact_failed') {
        if (viewing()) toast(t`自动压缩没成功，这一轮照常发出：${event.message}`, 9000, { log: true })
      } else if (event.type === 'done') {
        perf.server(`/api/chats/${chatId}/${endpoint}`, event.perf)
        finished = event.chat
        finishedNode = event.nodeId
        globalWriteFailed = event.warnings?.some(warning => warning.code === 'GLOBAL_WRITE_FAILED' && warning.turnId === finishedNode) ?? false
        cutShort = event.cut ?? null
      } else if (event.type === 'error') {
        failure = event
      }
    })
  } catch (error) {
    failure = { message: error.message, savedTurn: error.savedTurn }
    if (error.savedTurn) {
      finishedNode = error.nodeId
      globalWriteFailed = error.warnings?.some(w => w.code === 'GLOBAL_WRITE_FAILED' && w.turnId === finishedNode) ?? false
    } else dropped = !error.status
  }
  clearInterval(ticking)
  frames()
  perf.mark('turn.streamed')
  if (!finished && !failure) dropped = true
  // What is still to be shown comes on quickly (a fraction of a second) before the reply is drawn as written.
  let resumeFade
  if (finished && viewing()) {
    const tip = finished.path.at(-1)
    resumeFade = await job.reveal.finish({ carryFade: tip && tip.id === finishedNode && tip.text === job.text })
  } else job.reveal.stop()
  chatEvents.ending(chatId, {
    reason: finished ? (cutShort?.stopped ? 'stopped' : cutShort || finished.path.find(node => node.id === finishedNode)?.truncated ? 'cut' : 'done')
      : failure?.savedTurn ? 'done' : failure?.status === 499 ? 'stopped' : 'error',
    nodeId: finishedNode,
  })
  turnsClosing.add(chatId)
  ui.busy.delete(chatId)
  markTurn(false)
  function savedWithoutView() {
    if (viewing() || navigation.pending?.chatId === chatId) viewOrder.invalidate(chatId)
    if (viewing()) {
      ui.turnNeedsRefresh = true
      renderChat()
    }
    renderChats()
    const message = t`这一轮已保存，但页面没能刷新。请重新打开对话，不要重复发送。` + (globalWriteFailed ? ' ' + saveWarningText() : '')
    toast(viewing() ? message : t`「${title}」：${message}`, 15000, { action: viewing() ? {
      text: t`重新打开对话`, run: () => { if (viewing()) return openChat(chatId, { visit: false }) },
    } : null })
    return true
  }
  if (failure?.savedTurn) return savedWithoutView()
  const notDue = () => { if (replyDue === due) replyDue = null }
  if (!dropped) notDue()
  if (dropped) {
    // What the server has: still writing, or written already. Followed from here, so sending again is not a second turn.
    const fresh = await api(`/api/chats/${chatId}`).catch(() => null)
    if (fresh && (fresh.running || fresh.path.at(-1)?.id !== tipBefore)) {
      // How it ends is seen from the chat then, not from the stream that broke off.
      chatEvents.ending(chatId, null)
      if (!fresh.running) turnsClosing.delete(chatId)
      followServerTurn(fresh, fresh.runningTags ?? job.reasoningTags, notice)
      if (viewing()) setChat(fresh)
      else renderChats()
      if (fresh.running) toast(viewing() ? t`连接断开了：这一轮还在后台写，写完会显示出来` : t`「${title}」：连接断开了，这一轮还在后台写`, 6000)
      return true
    }
    // Over with nothing written. Not read at all (no network yet), it is still due.
    if (fresh) notDue()
  }
  if (finished) {
    const kept = finished.path.find(node => node.id === finishedNode)
    if (kept && globalWriteFailed) kept.globalWriteFailed = true
    const upstream = kept ? upstreamEnd(kept) : null
    const brokeOff = cutShort?.message ? t`这一轮没写完，写好的部分留下了。${cutShort.message}` : upstream ? (viewing() && !vnUi.isOn(finished.cardId) ? t`上游没写完这条回复，原因写在它的末尾` : upstream.why) : ''
    if (viewing()) {
      // A conflicting write can require one last GET. Do not submit from
      // the old tip in the meantime. displayChat unlocks the accepted view.
      ui.turnNeedsRefresh = true
      const published = await publishView(finished, fresh => {
        turnsClosing.delete(chatId)
        // Do not announce a reply that was replaced while the GET was in flight.
        if (fresh.path.at(-1)?.id !== finishedNode) return displayChat(fresh)
        // Written to its end, the reply is read from its start (the visual novel goes a line at a time anyway).
        // Someone who scrolled away stays where they are; 回复写完后回到它的开头 is for those who followed it down.
        if ((!follow.on || ui.settings?.replyToTop !== false) && !vnUi.isOn(finished.cardId)) ui.readFrom = { chatId, nodeId: finishedNode, moved: !follow.on }
        displayChat(fresh)
        if (resumeFade && fresh === finished) resumeFade(box.querySelector(`.msg[data-id="${CSS.escape(finishedNode)}"] .msg-body`))
        const received = ui.chat.path.length - 1
        notice.end(cutShort?.stopped)
        tellReceived(received)
        // Drawing and reading aloud wait for a whole reply.
        if (!cutShort && !upstream) mediaUi.afterTurn(finishedNode, vnUi.turnFlags(finished.cardId))
        remindCompaction(fresh)
        if (kept?.picturesLeft && !toldPicturesLeft.has(chatId)) {
          toldPicturesLeft.add(chatId)
          toast(t`前面有 ${kept.picturesLeft} 张图没发给模型：它看不了图片，或者图片不在这台设备上`, 8000)
        }
        if (brokeOff) toast(brokeOff, 12000, { log: true })
        // What the card's own scripts said this turn (their toastr), as a frame's toasts show.
        showScriptNotes(finished.path?.find(node => node.id === finishedNode)?.scriptNotes)
      })
      if (!published && viewing()) return savedWithoutView()
    } else {
      if (navigation.pending?.chatId === chatId) viewOrder.invalidate(chatId)
      if (!globalWriteFailed) {
        toast(brokeOff ? t`「${title}」：${brokeOff}` : t`「${title}」这一轮写好了`, brokeOff ? 12000 : 5000, brokeOff ? { log: true } : undefined)
      }
    }
    if (globalWriteFailed) {
      const message = saveWarningText()
      toast(viewing() ? message : t`「${title}」：${message}`, 15000, { log: true })
    }
    await refreshChats()
    return true
  }
  if (viewing()) renderChat()
  renderChats()
  notice.end(failure?.status === 499)
  if (failure && failure.status !== 499) {
    // The model turned the pictures down: known from now on, so the button beside the box says so.
    if (failure.picturesRefused) loadModels(true)
    // Too long for the model: compact, and send the same words again (they wait in the input box).
    const retry = failure.contextFull && endpoint === 'turn' && viewing() && ui.chat.compactable
      ? { text: t`压缩后重试`, run: () => compactThenSend(chatId) }
      : null
    // Cut off while the page was out of sight: on a phone, most likely the phone's doing.
    const cut = !retry && job.wentAway && onPhone() && CUT_OFF.test(failure.message ?? '')
    const said = cut ? t`${failure.message}（可能是手机在后台断了连接）` : failure.message
    toast(viewing() ? said : t`「${title}」：${said}`, retry || cut ? 15000 : 8000, { log: !retry && !cut, action: retry ?? (cut ? backgroundHelp() : null) })
  } else if (dropped && job.wentAway && onPhone()) {
    toast(t`这一轮没写完，可能是手机在后台断了连接`, 15000, { action: backgroundHelp() })
  }
  return false
}

// Typed in the input box alone, as in SillyTavern: 继续生成 instead of a message.
const CONTINUE_COMMAND = /^\/(?:continue|继续)$/i // i18n-ignore: a command

const send = guard(async () => {
  if (navigation.pending || ui.turnNeedsRefresh || (ui.chat && ui.chat.cardId !== ui.cardId)) return
  const by = [...new Set([nextSendBy, ...draftWritersNow()].flat().filter(Boolean))]
  nextSendBy = null
  const input = $('input')
  const pendingSimOps = ui.chat && simRunning() ? simQueueOf(ui.chat) : []
  let text = input.value.trim() || (canDirect() && ui.directFiles.length ? t`请看附上的文件。` : '')
  if ((!text && !pendingSimOps.length && !chatPictures.count()) || ui.generating || (!ui.chat && !canDirect())) return
  if (chatPictures.making()) return toast(t`图片还在处理，马上就好`)
  // A command that was here and is not now: said once, its words kept; sent again, they are words.
  const goneFrom = ui.chat && text.startsWith('/') && !playerCommand(text) ? slashCommands.wasHere(commandTyped(text)) : ''
  if (goneFrom && heldCommand !== text) {
    heldCommand = text
    return toast(t`/${commandTyped(text)} 是「${goneFrom}」的命令，它现在没在运行。再发送一次，就当普通的话发出去`, 8000)
  }
  if (goneFrom) slashCommands.forget(commandTyped(text))
  heldCommand = ''
  // A command a plugin the player has not trusted put in the box is not run; the box keeps it (第十三次复核 R1, R2).
  if (ui.chat && (CONTINUE_COMMAND.test(text) || playerCommand(text)) && heldDraftWriters(by).length) {
    sayDraftHeld(heldDraftWriters(by))
    return
  }
  // A lone /continue a trusted plugin put there asks the model again: only as one that declared 自己发送 (针对性复核 G2).
  if (ui.chat && CONTINUE_COMMAND.test(text) && by.length) writersNeed({ card: ui.chat.cardId, writers: by }, 'send')
  // An extension may change an ordinary message, or hold it back; what it makes of one is never taken for a command.
  const command = Boolean(ui.chat && (CONTINUE_COMMAND.test(text) || playerCommand(text)))
  const typed = text
  if (!command && extensionsUi?.asksBeforeSend) {
    const [chatWas, boxWas] = [ui.chat?.id, input.value]
    const changed = await extensionsUi.beforeSend(text)
    if (changed === null || navigation.pending || ui.generating || ui.chat?.id !== chatWas || input.value !== boxWas) return
    if (!changed.trim() && !pendingSimOps.length && !chatPictures.count()) return
    text = changed.trim()
  }
  // Sent: who wrote it goes with it, and the box starts over (AA6). Back in the box if it fails, still theirs.
  const draftText = input.value
  const draftChat = ui.chat?.id
  readingDevice?.flush()
  draftWriters.clear()
  renderDraftWriters()
  const keepWriters = () => {
    for (const one of by) draftWriters.add(one)
    renderDraftWriters()
  }
  if (command && CONTINUE_COMMAND.test(text)) {
    input.value = ''
    fitInput()
    if (await continueLatest()) readingDevice?.sent(draftChat, draftText)
    return
  }
  if (command && playerCommand(text)) {
    input.value = ''
    fitInput()
    try {
      await runPlayerSlash(text, by)
      readingDevice?.sent(draftChat, draftText)
    } catch (error) {
      // Kept to fix and try again; not in another chat's box, nor one whose frame went while it ran (it may be done).
      if (error.code !== 'gone' && stillOpen(draftChat) && !input.value.trim()) {
        input.value = text
        fitInput()
        keepWriters()
      }
      throw error
    }
    return
  }
  if (!ui.chat) {
    await openDirectChat()
    if (navigation.pending || !ui.chat || ui.chat.cardId !== DIRECT_CARD || ui.cardId !== DIRECT_CARD) {
      keepWriters()
      return
    }
    chatPictures.moveTo(ui.chat.id)
  }
  // 直连对话: the files go with this message, and come back to the box if it fails.
  const files = ui.chat.cardId === DIRECT_CARD ? ui.directFiles : []
  ui.directFiles = []
  ui.directReading = ''
  // Sent from an earlier place (编辑重发, 从这里分支): done with once sent, back if the turn fails.
  const branch = ui.branchFrom
  const parentId = branch?.parentId ?? tipId()
  const after = branch && parentId !== tipId() ? parentId : null
  ui.branchFrom = null
  renderBranchNote()
  input.value = ''
  fitInput()
  const chatId = ui.chat.id
  // What the player picked says what is rolled or fought, whatever an extension made of its words.
  const picked = choiceWords(typed, parentId)
  const said = text === typed ? picked : picked === typed ? text : rules.play.withoutGameMarks(text).trim() || text
  const fight = fightOfChoice(picked, parentId)
  if (fight) return pickFight(ui.chat, said, fight, by)
  fightPicked = null
  const check = choiceCheck(picked, parentId)
  const ops = rulesRunning() ? queueToSend(ui.chat, parentId) : []
  const roll = check ? rules.play.rollCheck(rules.play.sheetFor(ui.chat, rules.book, ops), rules.book, check, chatId, parentId, said) : null
  if (roll) rules.play.showRoll(el, roll, rules.sound, rules.book)
  if (ops.length) markQueueSent(ui.chat)
  // The way with no roll, picked over one that has it: the model is told it brings no more than it says.
  const listed = rulesRunning() && !check && parentId === tipId() ? replyDisplay(ui.chat, ui.chat.path.at(-1), true) : null
  const safe = Boolean(listed?.checks?.size && onlyChoices(picked, listed.picks))
  // None of the choices: the player's own action, for the model to weigh against what they have.
  const own = Boolean(rulesRunning()) && !check && !onlyChoices(picked, listed?.picks)
  const simOps = simRunning() && parentId === tipId() ? simQueueOf(ui.chat) : []
  const actions = turnActions({ check, ops, safe, own }, simOps)
  const displaySaid = said || (simOps.some(o => o.op === 'open_day') ? t`（开张营业）` : simOps.length ? t`（打理铺面）` : '')
  // The pictures go with it, and are back above the box if it fails (plans/73 §5).
  const pictures = chatPictures.take()
  const ok = await generate('turn', { parentId, input: said, marks: vnUi.marks(ui.chat), ...actions, ...(files.length ? { files } : {}), ...(pictures.length ? { pictures: turnPictures(pictures) } : {}), ...(by.length ? { by } : {}) }, displaySaid, roll ? rules.play.rollOutcome(roll, rules.book) : null, { after, pictures })
  // 模拟经营: what was queued on the board is done with once the turn is taken; a turn refused keeps it for the next try.
  if (ok && !ui.busy.has(chatId)) readingDevice?.sent(chatId, draftText)
  if (ok && simOps.length) markSimQueueSent(chatId)
  if (ok && after && !ui.turnNeedsRefresh) toast(t`原来那一版收在这条消息的 ‹ › 里，点一下就能切回`)
  // Keep the draft so nothing is lost, unless you have moved on to another chat or typed anew.
  if (!ok && ui.chat?.id === chatId && !input.value.trim()) {
    input.value = typed
    fitInput()
    keepWriters()
    if (branch && !ui.branchFrom && ui.chat.path.some(node => node.id === branch.parentId)) {
      ui.branchFrom = branch
      renderBranchNote()
    }
  }
  if (!ok && pictures.length) chatPictures.putBack(chatId, pictures)
  if (!ok && files.length) {
    ui.directFiles = files
    renderDirectFiles()
  }
})

/** What a turn already came to, for the wait while it is written again. */
function outcomeOf(node) {
  if (!rules.play || !node) return null
  if (node.check) return rules.play.rollOutcome(node.check, rules.book)
  return node.battle ? rules.play.fightOutcome(node.battle.over) : null
}

const regenerate = guard(async userNodeId => {
  if (navigation.pending || !ui.chat) return
  const before = ui.chat.path.find(node => node.parent === userNodeId && node.role === 'assistant')
  if (before?.fileRun && !before.fileUndone && !confirm(t`这条回复改过文件。重新生成不会把文件改回去，要改回去先点「撤销这一轮的文件改动」。还是重新生成？`)) return
  if (ui.generating) return
  await generate('regenerate', { userNodeId }, null, outcomeOf(ui.chat.path.find(node => node.id === userNodeId)))
})

/**
 * 继续生成 (SillyTavern's /continue): the model writes on from where the reply stopped, from its turn's prompt; the
 * reply and what comes become a new version of it (engine.mjs runTurn continueId).
 */
const continueReply = guard(async nodeId => {
  if (navigation.pending || ui.generating || !ui.chat) return
  const node = ui.chat.path.find(item => item.id === nodeId)
  if (!node) return
  return generate('continue', { nodeId }, null, null, { prefix: node.raw ?? node.text ?? '', hides: nodeId })
})

/** The latest reply written on (/continue typed in the box). */
function continueLatest() {
  const [user, tip] = ui.chat?.path.slice(-2) ?? []
  if (tip?.role !== 'assistant' || user?.role !== 'user') return toast(t`没有可以继续生成的回复`)
  return continueReply(tip.id)
}

const stop = guard(async () => {
  if (ui.chat) await api(`/api/chats/${ui.chat.id}/stop`, { method: 'POST', body: {} })
})

// ─── The line between the card list and the chat list ───────────────────
const LIST_HEIGHT_KEY = 'cicatavern.cardListHeight'
const LIST_MIN = { cards: 56, chats: 96 }

/** Dragged, or with the arrow keys; kept on this device. Double-clicked, back to what the page does on its own. */
function bindListSplit() {
  const split = $('list-split')
  if (!split) return
  const pane = split.closest('.pane')
  const cards = $('card-list')
  const chats = $('chat-list')
  const put = height => pane.style.setProperty('--card-list-h', `${Math.round(height)}px`)
  const keep = height => {
    try {
      if (height) localStorage.setItem(LIST_HEIGHT_KEY, String(Math.round(height)))
      else localStorage.removeItem(LIST_HEIGHT_KEY)
    } catch {
      // Private windows may refuse: it lasts until the page is closed.
    }
  }
  /** The two lists' heights now, and the most the first may have. */
  const room = () => {
    const zoom = pageZoom()
    const now = cards.getBoundingClientRect().height / zoom
    return { now, most: Math.max(LIST_MIN.cards, now + chats.getBoundingClientRect().height / zoom - LIST_MIN.chats) }
  }
  const fit = (height, most) => Math.min(most, Math.max(LIST_MIN.cards, height))
  try {
    const saved = Number(localStorage.getItem(LIST_HEIGHT_KEY))
    if (saved > 0) put(saved)
  } catch {
    // As above.
  }
  split.addEventListener('pointerdown', event => {
    if (event.button) return
    event.preventDefault()
    split.setPointerCapture(event.pointerId)
    split.classList.add('dragging')
    const { now, most } = room()
    const zoom = pageZoom()
    const startY = event.clientY
    let height = 0
    let frame = 0
    const move = moved => {
      height = fit(now + (moved.clientY - startY) / zoom, most)
      frame = frame || requestAnimationFrame(() => {
        frame = 0
        put(height)
      })
    }
    const end = () => {
      cancelAnimationFrame(frame)
      split.removeEventListener('pointermove', move)
      split.removeEventListener('pointerup', end)
      split.removeEventListener('pointercancel', end)
      split.classList.remove('dragging')
      if (!height) return
      put(height)
      keep(height)
    }
    split.addEventListener('pointermove', move)
    split.addEventListener('pointerup', end)
    split.addEventListener('pointercancel', end)
  })
  split.addEventListener('keydown', event => {
    const step = { ArrowUp: -32, ArrowDown: 32 }[event.key]
    if (!step) return
    event.preventDefault()
    const { now, most } = room()
    const height = fit(now + step, most)
    put(height)
    keep(height)
  })
  split.addEventListener('dblclick', () => {
    pane.style.removeProperty('--card-list-h')
    keep(0)
  })
}
bindListSplit()

// ─── Right pane ─────────────────────────────────────────────────────────
// 状态 in the right pane shows the variables as they are, or (状态栏) laid out as a status bar: the card's own bar
// with its look, pictures and motion, else one laid out from the variables. Which, is kept on this device.
const SIDE_STATE = 'sideState'
const sideAsBar = () => {
  try {
    return localStorage.getItem(SIDE_STATE) === 'bar'
  } catch {
    return false
  }
}
// 回复下面不再重复显示状态栏: with the bar in the right pane, the one under each reply is put away (style.css, by
// data-bar-side on the page). Only where the pane is there to see it: open beside the story, or a drawer a tap away.
const SIDE_ONLY = 'sideBarOnly'
const sideOnly = () => {
  try {
    return localStorage.getItem(SIDE_ONLY) === '1'
  } catch {
    return false
  }
}

/** The latest state as a bar for the right pane, or null when there is nothing to lay out. */
function sideBar(chat) {
  const node = [...chat.path].reverse().find(n => n.role === 'assistant')
  if (!node) return null
  const shown = { ...node, state: chat.state ?? node.state ?? {} }
  const laid = statusSpecFor(chat, shown) ?? autoStatusSpec(shown.state)
  if (!laid) return null
  // No 动效 here: the bar under the reply has it, and two layers at once are twice the work for nothing more to see.
  const { effect: _, ...spec } = laid
  const card = ui.cardDetails.get(chat.cardId)
  const art = card?.id ? cardArt.barArt(card, spec, chat, node, rules.cardId === chat.cardId ? rules.book : null) : null
  return statusBar(el, spec, shown.state, { previous: previousState(chat, node), art: ownArt(chat, node, art), collapsible: false, seen: `side:${chat.id}:${node.id}` })
}

/**
 * 这一轮的状态: an earlier reply's variables as they were when it was written (each reply keeps its own), read only.
 * Laid out as the bar the side pane shows, with this round's changes; 变量 shows them as they are.
 */
function showFloorState(chat, node) {
  const state = node.state ?? {}
  const laid = statusSpecFor(chat, node) ?? autoStatusSpec(state)
  const { effect: _, ...spec } = laid ?? {}
  const card = ui.cardDetails.get(chat.cardId)
  const art = laid && card?.id ? cardArt.barArt(card, spec, chat, node, rules.cardId === chat.cardId ? rules.book : null) : null
  const bar = laid ? statusBar(el, spec, state, { previous: previousState(chat, node), art: ownArt(chat, node, art), collapsible: false, seen: `floor:${chat.id}:${node.id}` }) : null
  const raw = el('pre', { class: 'state floor-state-raw', text: JSON.stringify(state, null, 2) })
  const round = chat.path.slice(0, chat.path.findIndex(n => n.id === node.id) + 1).filter(n => n.role === 'user').length
  const box = el('dialog', { class: 'dialog floor-state' })
  const close = () => box.close()
  box.addEventListener('close', () => box.remove())
  let asBar = Boolean(bar)
  const view = el('div', { class: 'floor-state-view' })
  const mode = el('button', { type: 'button', class: 'btn small', hidden: !bar })
  const show = () => {
    view.replaceChildren(asBar ? bar : raw)
    mode.textContent = asBar ? t`变量` : t`状态栏`
  }
  mode.onclick = () => {
    asBar = !asBar
    show()
  }
  show()
  box.append(
    el('h2', { text: round ? t`第 ${round} 轮的状态` : t`开场时的状态` }),
    el('p', { class: 'hint', text: t`这条回复写完时的变量，只看不改。要从这里接着玩，用这条回复下面的「回滚到这里」或「从这里分支」。` }),
    view,
    el('div', { class: 'row end' }, [mode, el('button', { type: 'button', class: 'btn small', text: t`关闭`, onclick: close })]),
  )
  document.body.append(box)
  box.showModal()
}

function renderSide() {
  const chat = ui.chat
  const state = chat?.state ?? {}
  const has = Boolean(chat) && Object.keys(state).length > 0
  const raw = chat ? (has ? JSON.stringify(state, null, 2) : t`（这张卡没有状态变量）`) : '—'
  if ($('state-view').textContent !== raw) $('state-view').textContent = raw
  $('state-editor').hidden = true
  const asBar = has && sideAsBar()
  const bar = asBar ? sideBar(chat) : null
  $('state-bar').replaceChildren(...(asBar ? [bar ?? el('p', { class: 'hint', text: t`这些变量排不成状态栏，点「变量」看原样。` })] : []))
  $('state-bar').hidden = !asBar
  $('state-view').hidden = asBar
  // Only a bar the app draws goes (a card's own page under a reply stays): there is one in the pane to stand for it.
  $('state-only').hidden = !bar
  $('state-only-check').checked = sideOnly()
  document.documentElement.toggleAttribute('data-bar-side', Boolean(bar) && sideOnly())
  const mode = $('state-mode')
  mode.hidden = !has
  mode.textContent = asBar ? t`变量` : t`状态栏`
  mode.title = asBar ? t`换回变量原样` : t`排成状态栏来看：卡自己的状态栏带着它的外观，别的卡按变量排一个`
  const last = chat ? [...chat.path].reverse().find(n => n.role === 'assistant' && n.usage) : null
  const dl = $('usage')
  if (!last) {
    dl.replaceChildren(el('dt', { text: '—' }))
    return
  }
  const u = last.usage
  const prompt = u.input + u.cacheRead + u.cacheWrite
  const hit = prompt ? Math.round((u.cacheRead / prompt) * 100) : 0
  const rows = [
    [t`缓存命中`, el('span', { class: `hit ${hit >= 80 ? 'good' : 'mid'}`, text: `${hit}%` })],
    [t`缓存读取`, fmt(u.cacheRead)],
    [t`缓存写入`, fmt(u.cacheWrite)],
    [t`未缓存输入`, fmt(u.input)],
    [t`输出`, fmt(u.output)],
    [t`首字`, last.timing?.firstTokenMs ? t`${(last.timing.firstTokenMs / 1000).toFixed(1)} 秒` : '—'],
    [t`总耗时`, last.timing ? t`${(last.timing.totalMs / 1000).toFixed(1)} 秒` : '—'],
    [t`方式`, last.timing?.api ? t`API（按对话记录重发）` : last.timing?.forked ? t`分支（fork）` : t`续接（resume）`],
    [t`模型`, last.model ? labelOf(last.model) : '—'],
  ]
  // A relay that moves the same model to another upstream answers with another name, and that
  // upstream has none of the cache: say so, or a cache miss looks like the tavern's fault.
  if (last.served) {
    const provider = ref => String(ref ?? '').split('/')[0]
    const before = chat.path.slice(0, chat.path.indexOf(last)).reverse().find(n => n.role === 'assistant' && n.served && provider(n.model) === provider(last.model))
    const switched = before && before.served !== last.served
    rows.push([t`返回的模型`, el('span', { class: switched ? 'hit mid' : '', text: last.served })])
    if (switched && hit < 80) {
      rows.push([t`提示`, t`供应商这轮换了上游（${before.served} → ${last.served}），缓存在新上游上没有，这不是酒馆的历史变了。中转一直这样的话，可以在供应商设置里换一个分组 / 线路，或问问中转方。`])
    }
  }
  dl.replaceChildren(...rows.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', {}, typeof v === 'string' ? document.createTextNode(v) : v)]))
}

/** The subscription's quota line in the top bar (hidden without one). */
function renderQuota(info) {
  if (subscriptionPage) subscriptionPage.renderQuota($('quota'), info)
  else $('quota').hidden = true
}

function editState() {
  if (navigation.pending) return
  $('state-input').value = JSON.stringify(ui.chat?.state ?? {}, null, 2)
  $('state-view').hidden = true
  $('state-bar').hidden = true
  $('state-only').hidden = true
  $('state-editor').hidden = false
}

const saveState = guard(async () => {
  let state
  try {
    state = JSON.parse($('state-input').value || '{}')
  } catch {
    throw new Error(t`状态不是合法的 JSON`)
  }
  const view = await api(`/api/chats/${ui.chat.id}/state`, { method: 'PUT', body: { state } })
  setChat(view)
  if (view.lost?.length) toast(t`已保存。这张卡的变量规则里没有 ${view.lost.join(t`、`)}，下一条回复后会被去掉`, 9000)
  else toast(t`已保存，下一轮会把完整状态发给模型`)
})

// ─── Settings ───────────────────────────────────────────────────────────
// The providers the settings menu shows (模型供应商's row): kept current when the providers window changes them.
const settingsProviders = []

const openSettings = guard(async () => {
  settingsMenu = settingsMenu ?? (createMenu({ dialog: $('settings-dialog'), form: $('settings-form'), el, title: t`设置` }))
  // Asked for side by side: one after another, the button did nothing for a second on a phone.
  const [access, network, workshopStatus, providers, presets] = [api('/api/access').catch(() => null), api('/api/network').catch(() => null), api('/api/workshop').catch(() => null), api('/api/providers').catch(() => null), api('/api/presets').catch(() => [])]
  const updates = updateUi.load()
  updates.catch(() => {})
  await loadPersonas()
  ;[ui.settings, ui.personas, ui.styles, ui.books] = await Promise.all([api('/api/settings'), personas && api('/api/personas'), personas && api('/api/styles'), api('/api/worldbooks')])
  ui.persona = personas ? personas.defaultOf(ui.personas) : await api('/api/persona').catch(() => null)
  if (!ui.models.length) await loadModels()
  const form = $('settings-form')
  $('settings-model').replaceChildren(...settingsModelOptions(ui.settings.model))
  for (const key of ['model', 'thinking', 'effort', 'language', 'scanDepth', 'reinjectAfter', 'stateRefreshEvery', 'dynamicStrip', 'worldRecursion', 'replyLength', 'listen']) {
    form[key].value = ui.settings[key] ?? (key === 'listen' ? 'local' : '')
  }
  showDefaultAsHint(form.language, zh`简体中文`, t`简体中文`)
  fillCompaction(form)
  fillMemory(form)
  renderAccess(await access)
  renderBattery()
  fillProxy(form, ui.settings.proxy, await network)
  form.showReasoning.checked = ui.settings.showReasoning === true
  form.autoFillUpdate.checked = ui.settings.autoFillUpdate !== false
  form.autoFillChoices.checked = ui.settings.autoFillChoices !== false
  form.autoContinue.checked = ui.settings.autoContinue !== false
  form.statePresent.checked = ui.settings.statePresent !== false
  form.replyToTop.checked = ui.settings.replyToTop !== false
  form.cdnLibraries.checked = ui.settings.cdnLibraries !== false
  // 工坊's own switches (kept with the workshop, server/workshop/): shown once its notice was agreed to.
  ui.workshopSettings = await workshopStatus
  $('workshop-settings-note').hidden = Boolean(ui.workshopSettings?.agreed)
  form.workshopCheckAtStart.checked = ui.workshopSettings?.checkAtStart !== false
  form.workshopShow15.checked = ui.workshopSettings?.show15 !== false
  form.workshopReport.checked = ui.workshopSettings?.report !== false
  fillInterfaceLanguage(form)
  $('privacy-list').replaceChildren(connectionList(el, { updates: Boolean(ui.features?.updates), sources: ui.features?.contentUpdates }))
  if (!form.model.value) form.model.value = ui.defaultModel ?? ui.models[0]?.id ?? ''
  const card = ui.cards.find(c => c.id === ui.cardId)
  renderBookOptions(card)
  renderCardPicks(card)
  await updates
  settingsMenu.start()
  settingsProviders.splice(0, Infinity, ...((await providers)?.providers ?? []))
  layOutSettings({ form, card, providers: settingsProviders, presets: await presets })
  $('settings-dialog').showModal()
  // It opens on the search box: a phone's keyboard stays down until that is tapped.
  if (matchMedia('(pointer: coarse)').matches) document.activeElement?.blur()
})

/**
 * 设置 → 挂载的世界书: the card's own book, then a checkable row per imported
 * book; each opens its entries (web/books.js). `ticked` keeps the boxes as the
 * page had them when it is drawn again after an edit there.
 */
function renderBookOptions(card, ticked = new Set(card?.worldbookIds ?? [])) {
  const options = $('book-options')
  mountsDrawn = card?.worldbookIds ?? []
  if (!card) return options.replaceChildren(document.createTextNode(t`先选择一张角色卡`))
  options.replaceChildren(
    cardBookLine(card),
    ...(ui.books.length
      ? ui.books.map(book =>
        el('label', { class: book.global ? 'global' : '' }, [
          // A global book applies to every card: ticked and fixed here. Whether this card
          // has it mounted as well is kept (the hidden box), for when it stops being global.
          book.global
            ? el('input', { type: 'checkbox', checked: true, disabled: true, 'aria-label': t`${book.name}（全局）` })
            : el('input', { type: 'checkbox', name: 'book', value: book.id, checked: ticked.has(book.id), 'aria-label': book.name }),
          book.global ? el('input', { type: 'checkbox', name: 'book', value: book.id, checked: ticked.has(book.id), hidden: true }) : null,
          el('span', { class: 'book-text' }, [
            el('span', { class: 'book-name', text: book.name }),
            el('span', { class: 'book-count', text: bookCount({ entries: book.entries, enabled: book.enabled, constant: book.constant }) }),
          ]),
          book.global ? el('span', { class: 'card-book-on', title: t`全局世界书：每张卡的对话都用。在世界书窗口这本的「书的设置」里关掉。`, text: t`全局` }) : null,
          bookEntriesButton(book.id),
        ]))
      : [el('p', { class: 'book-none', text: t`还没有导入独立世界书。想给这张卡多挂一本，先用「导入角色卡、世界书或预设」导入世界书 JSON。` })]),
  )
}

// 你的角色 / 文风 (web/personas.js), loaded with 设置: a server started before those files existed answers 404
// for them until it restarts. 设置 still opens then, and those rows say so.
let personas = null
let personasUi = null
const personasMissing = () => Object.assign(new Error(t`你的角色和文风要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })

/** The module and its window, once; null on a server that does not have them yet. */
async function loadPersonas() {
  personas = personas ?? (await import('/personas.js').catch(() => null))
  personasUi = personasUi ?? personas?.initPersonas({
    api, el, toast, guard, saveFile,
    getChat: () => ui.chat,
    getCardId: () => ui.chat?.cardId ?? ui.cardId,
    getCards: () => ui.cards,
    isGenerating: () => ui.generating,
    onChatChanged: chat => setChat(chat),
    onListChanged: personasChanged,
    onDeleted: said => sayDeleted(said),
  }) ?? null
  return personasUi
}

const openPersonas = guard(async kind => {
  if (!(await loadPersonas())) throw personasMissing()
  await personasUi.open(kind)
})

/**
 * A list saved in the 你的角色 / 文风 window: 设置 → 写作 shows it as it is now, its rows and the card's choices.
 * A choice made there and not saved yet stays; otherwise a box shows what the card picks now (a tick in that
 * window included).
 */
function personasChanged(kind, list) {
  const key = kind === 'persona' ? 'personas' : 'styles'
  const before = ui[key]
  ui[key] = list
  if (kind === 'persona') ui.persona = personas.defaultOf(list)
  if (!$('settings-dialog').open) return
  const form = $('settings-form')
  const unsaved = {}
  for (const [name, of, was] of [['pickPersona', 'persona', ui.personas], ['pickStyle', 'style', ui.styles]]) {
    const saved = of === kind ? before : was
    if (form[name] && saved && form[name].value !== (personas.cardPick(saved, ui.cardId)?.id ?? '')) unsaved[name] = form[name].value
  }
  renderCardPicks(ui.cards.find(c => c.id === ui.cardId))
  for (const [name, value] of Object.entries(unsaved)) {
    if ([...form[name].options].some(option => option.value === value)) form[name].value = value
  }
  settingsMenu?.refresh()
}

/** The name of a 你的角色 or 文风 item as its list shows it (web/personas.js). */
const pickLabel = (kind, item) => (kind === 'persona' ? personas.personaName(item.name) + (item.title ? ` · ${item.title}` : '') : item.name || t`我的文风`)

/**
 * 设置 → 写作 → 这张卡用的角色和文风: a choice from each list, the default first. Saved with 保存
 * (saveCardPicks); what the card picks now is what the boxes start at.
 */
function renderCardPicks(card) {
  const box = $('card-picks')
  if (!card) return box.replaceChildren(document.createTextNode(t`先选择一张角色卡`))
  if (!ui.personas) return box.replaceChildren(document.createTextNode(personasMissing().message))
  const choice = (kind, name, list, title) => {
    const select = el('select', { name, 'aria-label': title }, [
      el('option', { value: '', text: t`默认（${pickLabel(kind, personas.defaultOf(list))}）` }),
      ...list.items.map(item => el('option', { value: item.id, text: pickLabel(kind, item) })),
    ])
    select.value = personas.cardPick(list, card.id)?.id ?? ''
    return el('label', {}, [title, select])
  }
  box.replaceChildren(
    el('div', { class: 'grid' }, [choice('persona', 'pickPersona', ui.personas, t`你的角色`), choice('style', 'pickStyle', ui.styles, t`文风`)]),
    el('div', { class: 'row card-picks-open' }, [
      el('button', { type: 'button', class: 'btn small ghost', text: t`管理你的角色…`, onclick: () => openPersonas('persona') }),
      el('button', { type: 'button', class: 'btn small ghost', text: t`管理文风…`, onclick: () => openPersonas('style') }),
    ]),
  )
}

/** The picks in 设置 → 写作 saved for the chosen card; the open chat on it may switch too. → whether it did. */
async function saveCardPicks(form) {
  if (!ui.cardId || !form.pickPersona || !ui.personas) return false
  const was = { persona: personas.cardPick(ui.personas, ui.cardId)?.id ?? '', style: personas.cardPick(ui.styles, ui.cardId)?.id ?? '' }
  const now = { persona: form.pickPersona.value, style: form.pickStyle.value }
  const kinds = ['persona', 'style'].filter(kind => was[kind] !== now[kind])
  if (!kinds.length) return false
  const saved = await api(`/api/cards/${ui.cardId}/picks`, { method: 'PUT', body: { personaId: now.persona, styleId: now.style } })
  ui.personas = saved.persona
  ui.styles = saved.style
  return Boolean(await personasUi.offerSwitch(ui.cardId, kinds))
}

/** The card's own book, which always applies, so it is a line and not a checkbox. */
function cardBookLine(card) {
  if (!card.bookEntries) return el('div', { class: 'card-book none', text: t`这张卡没有自带世界书` })
  return el('div', { class: 'card-book' }, [
    el('span', { text: t`卡里自带：${bookCount({ entries: card.bookEntries, enabled: card.bookEnabled, constant: card.bookConstant })}` }),
    el('span', { class: 'card-book-on', text: t`始终生效` }),
    bookEntriesButton(`card-${card.id}`),
  ])
}

/** "42 条（启用 41，其中常驻 24）"; just the total from a server that does not count the rest yet. */
function bookCount(counts) {
  return counts.enabled == null ? t`${counts.entries} 条` : countText(counts)
}

// Inside a row's label: a button there does not tick the box.
function bookEntriesButton(id) {
  return el('button', { type: 'button', class: 'btn small ghost book-open', text: t`查看条目`, onclick: () => openBookEntries(id) })
}

// What the card had mounted when the boxes were last drawn: 保存 takes over what the player turned since, and only that.
let mountsDrawn = []
const tickedBooks = () => [...$('book-options').querySelectorAll('input[name="book"]:checked')].map(input => input.value)

/**
 * The 世界书 window on every imported book (the card list's 世界书, 设置 → 管理世界书), with the chosen card's own
 * book among them and what that card uses marked; with no card chosen, the imported books alone.
 */
const openBookManager = guard(async () => {
  ui.books = await api('/api/worldbooks')
  const card = ui.cards.find(c => c.id === ui.cardId) ?? null
  await booksUi.open({ card, books: ui.books, mounted: card?.worldbookIds ?? [] })
})

function openBookEntries(id) {
  booksUi.open({ card: ui.cards.find(c => c.id === ui.cardId), books: ui.books, mounted: tickedBooks(), select: id })
}

// The settings window as a menu (web/menu.js). Its pages are in index.html;
// they are taken out of the form once, then placed by every layout.
let settingsMenu = null
let settingsPages = null
// The rows as last laid out, for a path in 使用指南: [{ panel, title, section }].
let settingsRows = []

/** 设置 → 连接 → 网络代理, as 使用指南 writes it: the settings opened there, what the path names on that page marked. */
async function goSetting(path) {
  const dialog = $('settings-dialog')
  // Open already (the guide was opened from there): what is typed in it stays. Under another window, it comes to the top.
  if (!dialog.open) await openSettings()
  else if ([...document.querySelectorAll('dialog[open]')].some(other => other !== dialog)) {
    dialog.close()
    dialog.showModal()
  }
  if (!dialog.open) return
  const place = settingsPlace(path, settingsRows, name => t(name))
  const { section } = place?.row ?? {}
  if (!section || (typeof section.hidden === 'function' ? section.hidden() : section.hidden)) return toast(t`这台设备上现在没有这一项：${path}`)
  const words = t(place.rest[0] ?? '')
  if (section.action) {
    section.action()
    if (words) markWords(words)
    return
  }
  settingsMenu.show(section.id, 'forward')
  const found = words && pageItems(section.pane).find(item => !item.hint && item.title.startsWith(words))
  if (found) markPlace(found.node)
}

/** 你的角色 / 文风 in the settings menu: the default, how many, and how many cards picked one. */
function listSummary(kind, list) {
  if (!list) return t`重启后台服务后才能用`
  const picked = Object.keys(list.cards).length
  return [t`默认：${pickLabel(kind, personas.defaultOf(list))}`, t`共 ${list.items.length} 个`, picked ? t`${picked} 张卡指定了` : t`可以给每张卡指定`].join(' · ')
}

/**
 * 上下文压缩 in the settings: the saved numbers, and the window of the open chat's model (else the
 * default one): its own number if the player set one, else what /api/models found for it.
 */
function fillCompaction(form) {
  const saved = ui.settings.compaction ?? {}
  form.compactAuto.checked = saved.auto !== false
  form.compactPercent.value = saved.percent ?? 70
  // 'turns' and 'both' do the same (the threshold always counts): one choice for both.
  form.compactTrigger.value = saved.trigger === 'turns' || saved.trigger === 'both' ? 'both' : 'usage'
  form.compactEvery.value = saved.every ?? 30
  const ref = ui.chat?.model || ui.defaultModel || ''
  const choice = ui.models.find(m => m.id === ref)
  form.compactWindow.dataset.ref = ref
  form.compactWindow.value = saved.windows?.[ref] ?? ''
  form.compactWindow.placeholder = choice?.context ? String(choice.context.window) : ''
  $('compact-window-hint').textContent = choice?.context
    ? t`${labelOf(ref)}：上下文 ${tokensText(choice.context.window)} token（${windowSource()[choice.context.source] ?? ''}），用到 ${tokensText(choice.context.threshold)} 时压缩。上下文越长，每轮发送的越多、花得越多；想省一点就把百分比调低。` +
      (choice.context.source === 'guess' ? t`知道它的上下文的话，填在「当前模型的上下文」里。` : '') +
      // What compaction cannot shrink, for the chat open now.
      (ui.chat?.systemPromptTokens ? t`这个对话的固定前缀（角色卡、常驻世界书、预设）约 ${tokensText(ui.chat.systemPromptTokens)}，压缩压不掉它。` : '')
    : t`还没选模型`
}

/** 长期记忆（Beta） in the settings: the saved switches; the tidy's options only count with it on. */
function fillMemory(form) {
  const saved = ui.settings.memory ?? {}
  $('memory-plugin-model-hint').hidden = !hasTidyPlugin()
  form.memoryOn.checked = saved.enabled === true
  form.memoryTidy.checked = saved.tidy?.enabled === true
  form.memoryEvery.value = saved.tidy?.every ?? 10
  form.memoryModel.replaceChildren(...memoryModelOptions(saved.tidy?.model ?? 'helper'))
  form.memoryBudget.value = saved.budget ?? 1500
  const sync = () => {
    form.memoryTidy.disabled = form.memoryBudget.disabled = !form.memoryOn.checked
    form.memoryEvery.disabled = !form.memoryOn.checked || !form.memoryTidy.checked
    form.memoryModel.disabled = form.memoryEvery.disabled && !hasTidyPlugin()
  }
  form.memoryOn.onchange = form.memoryTidy.onchange = sync
  sync()
}

/**
 * 整理用的模型 (settings.memory.tidy.model): the helper, the chat's own, or one of the providers' models by name (a
 * picked one since gone stays shown, said so). For 设置 → 长期记忆 and the 记忆簿 window alike.
 */
function hasTidyPlugin() {
  return pluginsList().some(p => pluginRunnable(p) && ['system', 'messages', 'model'].every(code => p.uses?.includes(code)))
}

function memoryModelOptions(selected) {
  const plugin = hasTidyPlugin()
  const named = ui.models.filter(m => m.id.includes('/'))
  const gone = selected !== 'helper' && selected !== 'chat' && !named.some(m => m.id === selected)
  return [
    el('option', { value: 'helper', text: plugin ? t`辅助模型（插件需要先指定辅助模型）` : t`辅助模型：只看最近这几轮，省钱`, selected: selected === 'helper' }),
    el('option', { value: 'chat', text: plugin ? t`对话模型（插件只发送选中片段）` : t`对话模型：带着整段剧情看，记得更准`, selected: selected === 'chat' }),
    named.length ? el('optgroup', { label: t`指定模型：只看最近这几轮` }, named.map(m => el('option', { value: m.id, text: `${m.group ?? ''} · ${m.label}`, selected: m.id === selected }))) : null,
    gone ? el('option', { value: selected, disabled: true, text: plugin ? t`模型已移除，请重选（插件不会改用其他模型）` : t`${selected}（已不在模型列表里，整理时改用辅助模型）`, selected: true }) : null,
  ].filter(Boolean)
}

/** 整理用的模型 in the 记忆簿 window: the same setting as 设置 → 长期记忆, its other options kept. */
const switchMemoryModel = guard(async () => {
  const select = $('memory-model')
  const before = ui.settings?.memory?.tidy?.model ?? 'helper'
  const memory = ui.settings?.memory ?? {}
  try {
    ui.settings = await api('/api/settings', { method: 'PUT', body: { memory: { ...memory, tidy: { ...(memory.tidy ?? {}), model: select.value } } } })
  } catch (error) {
    select.value = before
    throw error
  }
  const form = $('settings-form')
  if (form?.memoryModel) form.memoryModel.replaceChildren(...memoryModelOptions(ui.settings.memory.tidy.model))
  if (memoryUi.view) memoryUi.view = { ...memoryUi.view, settings: ui.settings.memory }
  toast(t`整理记忆簿改用：${select.selectedOptions[0]?.text ?? select.value}`)
})

const memorySettingsOf = (form, num) => ({
  enabled: form.memoryOn.checked,
  tidy: { enabled: form.memoryTidy.checked, every: num('memoryEvery') || 10, model: form.memoryModel.value },
  budget: num('memoryBudget') || 1500,
})

/** settings.compaction from the form; the window typed for the chat's model goes with the others kept. */
function compactionOf(form, num) {
  const ref = form.compactWindow.dataset.ref
  const windows = { ...(ui.settings.compaction?.windows ?? {}) }
  if (ref) windows[ref] = num('compactWindow')
  return { auto: form.compactAuto.checked, percent: num('compactPercent') || 70, windows, trigger: form.compactTrigger.value, every: Math.min(200, Math.max(10, num('compactEvery') || 30)) }
}

/** Other words for what is behind a row of the settings, for the search. */
const settingWords = () => ({
  providers: t`API 密钥 接口 中转`,
  persona: t`玩家 人设 名字`,
  blockwords: t`敏感词 替换`,
  errors: t`日志 诊断`,
  network: t`proxy 翻墙`,
  access: t`局域网 Tailscale 手机`,
  memory: t`记忆簿`,
  manual: t`帮助 教程 说明书`,
})

/** What sits in the windows the settings open, which are not drawn until then. */
function windowItems(card) {
  const basic = fieldsOf(BASIC_ID)
  const preset = (fields, id, name) => fields.map(field => ({
    title: field.label,
    group: t`写作`,
    place: t`预设 · ${name}`,
    text: `${field.hint} ${field.values.map(([, label]) => label).join(' ')}`,
    go: () => {
      presetsUi.open(id)
      markWords(field.label)
    },
  }))
  const media = (title, section, text) => ({ title, group: t`配图与朗读`, place: '', text, go: () => mediaUi.openSettings(section) })
  return [
    ...preset(basic, '', t`基础预设`),
    ...preset(fieldsOf(VN_ID), VN_ID, t`视觉小说预设`),
    media(t`画图方式`, 'image', t`NovelAI ComfyUI SD WebUI Gemini 出图 生图 中转 接口地址`),
    media(t`配图提示词`, 'prompt', t`辅助模型 提示词`),
    media(t`我的画风`, 'style-library', t`画师串 画风 默认画风 所有卡`),
    { title: t`图库`, group: t`配图与朗读`, place: '', text: t`所有图片 CG 立绘 背景 配图 批量导出 打包下载`, go: () => openGallery() },
    media(t`朗读来源`, 'voice', t`TTS 音色 Fish MiniMax 配音`),
    ...(card ? [media(t`这张卡的画风`, 'card-style', t`画风 LoRA`), media(t`角色名册`, 'roster', t`立绘 人设图`), media(t`这张卡的音色`, 'card-voice', t`对白音色 旁白音色`)] : []),
    ...(card ? [{ title: t`游戏规则`, group: card.name, place: '', text: t`检定 骰子 战斗 难度 频率 属性 技能 敌人 图鉴`, go: () => openCardRules(card) }] : []),
    { title: t`主题`, group: t`左下角`, place: '', text: t`配色 深色 浅色 字体 字号 界面大小 背景图`, go: () => $('toggle-theme').click() },
    { title: t`用量`, group: t`左下角`, place: '', text: t`花费 token 费用`, go: () => openUsage() },
  ]
}

/** All the search goes through: the menu's rows, what is on their pages, what is in the windows they open. */
function settingsItems(sections, panels, card) {
  const words = settingWords()
  const items = []
  for (const section of sections) {
    if (typeof section.hidden === 'function' ? section.hidden() : section.hidden) continue
    const group = panels.find(panel => panel.rows.includes(section.id))?.title ?? ''
    const open = () => (section.action ? section.action() : settingsMenu.show(section.id, 'forward'))
    items.push({ title: section.title, group, place: '', text: `${section.summary?.() ?? ''} ${words[section.id] ?? ''}`, go: open })
    if (!section.pane) continue
    for (const { title, text, node, hint } of pageItems(section.pane)) {
      items.push({ title: hint ? section.title : title, group, place: hint ? '' : section.title, text, go: () => {
        open()
        markPlace(node)
      } })
    }
  }
  return [...items, ...windowItems(card)]
}

/** The menu: 模型, 写作, 世界书与状态, 连接, 更多, each row with what it is set to now. */
function layOutSettings({ form, card, providers, presets }) {
  settingsPages = settingsPages ?? (Object.fromEntries([...form.querySelectorAll('[data-section]')].map(page => [page.dataset.section, page])))
  const value = name => form.elements[name]?.value ?? ''
  const modelName = id => {
    const model = ui.models.find(m => m.id === id)
    return model ? `${model.subscription ? '' : `${model.group} · `}${model.label}` : ''
  }
  const STRIP = { rare: t`动态设定少清`, often: t`动态设定勤清`, off: t`动态设定不清` }
  const RECURSION = { keyword: t`递归开`, all: t`递归开（含常驻）`, off: t`递归关` }
  const noChat = () => (ui.chat ? '' : t`先打开一个对话`)
  const sections = [
    {
      id: 'model', title: t`默认模型`, pane: settingsPages.model,
      summary: () => [modelName(value('model')) || t`还没选`, value('thinking') === 'off' ? t`不思考` : t`自适应思考`, t`努力 ${value('effort')}`].join(' · '),
      status: () => (value('model') ? null : ['warn', t`没选模型`]),
    },
    {
      id: 'providers', title: t`模型供应商`, look: 'shared', action: () => providersUi.open(),
      summary: () => (providers.length ? t`${providers.length} 个：${providers.slice(0, 3).map(p => p.name).join(t`、`)}${providers.length > 3 ? '…' : ''}` : t`还没添加：接入 DeepSeek、OpenRouter、Anthropic 等`),
      status: () => (providers.length ? null : ['warn', t`先添加一个`]),
    },
    {
      id: 'persona', title: t`你的角色`, action: () => openPersonas('persona'),
      summary: () => listSummary('persona', ui.personas),
    },
    {
      id: 'styles', title: t`文风`, action: () => openPersonas('style'),
      summary: () => listSummary('style', ui.styles),
    },
    {
      id: 'style', title: t`语言与字数`, pane: settingsPages.style,
      summary: () => [value('language').trim() || t`简体中文`, Number(value('replyLength')) > 0 ? t`每轮约 ${value('replyLength')} 字` : t`字数不限`].join(' · '),
    },
    // Like 挂载的世界书: the row hides without a card, its page stays mounted (#card-picks is filled by id).
    {
      id: 'picks', title: t`这张卡用的角色和文风`, pane: settingsPages.picks, crumb: card ? t`写作 · ${card.name}` : undefined, hidden: () => !card,
      summary: () => {
        if (!card || !form.pickPersona || !ui.personas) return ''
        const named = (kind, list, id) => (id ? pickLabel(kind, personas.itemOf(list, id) ?? personas.defaultOf(list)) : t`默认`)
        return t`角色：${named('persona', ui.personas, value('pickPersona'))} · 文风：${named('style', ui.styles, value('pickStyle'))}`
      },
    },
    {
      id: 'presets', title: t`预设`, look: 'shared', action: () => presetsUi.open(),
      summary: () => {
        const preferred = presets.find(p => p.id === ui.settings?.presetId)
        return presets.length ? t`${presets.length} 个 · 新对话默认：${preferred?.name ?? t`基础预设`}` : t`新对话默认：基础预设 · 也可以导入 SillyTavern 的预设`
      },
    },
    {
      id: 'regex', title: t`正则`, look: 'shared', action: () => regexUi.open(),
      summary: () => [
        ui.globalRegex.length ? t`全局 ${ui.globalRegex.length} 条` : t`导入或新建全局正则`,
        ui.regexSets.length ? t`正则集 ${ui.regexSets.length} 个` : t`可以建正则集挂到指定的卡上`,
        t`卡和预设自带的也在这里开关`,
      ].join(' · '),
    },
    {
      id: 'helper-scripts', title: t`酒馆助手脚本`, look: 'shared', tag: t`所有对话`, action: () => openGlobalScripts(),
      summary: () => {
        const list = ui.globalScripts?.helperList ?? []
        return list.length ? t`全局脚本 ${list.length} 个，开着 ${list.filter(item => item.on).length} 个` : t`导入酒馆助手导出的全局脚本，所有对话都运行`
      },
    },
    {
      id: 'tool-prompts', title: t`内置功能的附加提示词`, look: 'shared', tag: t`所有对话`, action: () => openToolPrompts(),
      summary: () => {
        const names = { memory: t`压缩与记忆`, check: t`检查这张卡`, forge: t`创作向导`, helper: t`其他辅助` }
        const set = Object.entries(ui.settings?.toolPrompts ?? {}).filter(([, text]) => text.trim()).map(([group]) => names[group])
        return set.length ? t`写了：${set.join(t`、`)}` : t`压缩、长期记忆、检查这张卡、创作向导用的提示词里加你自己的要求（比如破限）`
      },
    },
    {
      id: 'quick-replies', title: t`快捷回复`, look: 'shared', tag: t`所有对话`, action: () => openQuickReplies(),
      summary: () => {
        const set = ui.settings?.quickReplies
        if (!set?.items.length) return t`输入框上方的一排按钮：常用的话、隐藏旧楼层这类命令，一点就做`
        return `${set.show ? t`显示中` : t`没显示`} · ${set.items.slice(0, 4).map(item => item.label).join(t`、`)}${set.items.length > 4 ? '…' : ''}`
      },
    },
    {
      id: 'blockwords', title: t`屏蔽词`, look: 'shared', tag: t`所有对话`, action: () => openBlockWords(),
      summary: () => {
        const on = ui.blockWords.filter(word => !word.disabled)
        if (!ui.blockWords.length) return t`把某些词去掉、遮住或换成别的词：发给模型的和显示出来的都管`
        const count = t`${ui.blockWords.length} 个，开着 ${on.length} 个`
        return on.length ? `${count} · ${on.slice(0, 4).map(word => word.word).join(t`、`)}${on.length > 4 ? '…' : ''}` : count
      },
    },
    {
      id: 'scan', title: t`扫描与状态`, look: 'shared', tag: t`所有对话`, pane: settingsPages.scan,
      summary: () => t`扫描最近 ${value('scanDepth')} 条 · 隔 ${value('reinjectAfter')} 轮再注入 · 每 ${value('stateRefreshEvery')} 轮重发状态 · ${STRIP[value('dynamicStrip')] ?? ''}` + ` · ${RECURSION[value('worldRecursion')] ?? ''}`,
    },
    {
      id: 'compaction', title: t`上下文压缩`, look: 'shared', tag: t`所有对话`, pane: settingsPages.compaction,
      summary: () => (form.compactAuto.checked ? t`上下文用到 ${value('compactPercent')}% 时自动压缩` : t`上下文用到 ${value('compactPercent')}% 时提醒`),
    },
    {
      id: 'memory', title: t`长期记忆（Beta）`, look: 'shared', tag: t`所有对话`, pane: settingsPages.memory,
      summary: () => (!form.memoryOn.checked ? t`关：压缩后丢掉的细节，提到时想不起来` : form.memoryTidy.checked ? t`开 · 压缩时记下，每 ${value('memoryEvery')} 轮再整理一次` : t`开 · 压缩时记下记忆簿`),
    },
    // The 世界书 window, as beside the card list's heading: every imported book, whatever card is picked.
    {
      id: 'manage-books', title: t`管理世界书`, look: 'shared', action: () => openBookManager(),
      summary: () => (ui.books.length ? t`导入的 ${ui.books.length} 本：改名、导出、挂到哪些卡上，成批编辑条目` : t`还没导入：在这里导入 SillyTavern 的世界书，或新建一本`),
    },
    // Without a card the row hides but the page stays mounted: a page left out of
    // the layout leaves the document, and openSettings fills #book-options by id.
    {
      id: 'books', title: t`挂载的世界书`, pane: settingsPages.books, crumb: card ? t`世界书与状态 · ${card.name}` : undefined, hidden: () => !card,
      summary: () => {
        if (!card) return ''
        // Counted again after edits in the entries window.
        const entries = (ui.cards.find(c => c.id === card.id) ?? card).bookEntries
        const own = entries ? t`卡里自带 ${entries} 条` : t`卡里没带世界书`
        // The global ones count on their own, mounted or not.
        const globals = ui.books.filter(b => b.global).length
        const names = [...form.querySelectorAll('input[name="book"]:checked')].map(input => ui.books.find(b => b.id === input.value && !b.global)?.name).filter(Boolean)
        const mounted = !ui.books.length ? t`还没导入独立世界书` : names.length ? t`挂了 ${names.length} 本：${names.join(t`、`)}` : t`没挂独立世界书`
        return [own, mounted, globals ? t`全局 ${globals} 本` : ''].filter(Boolean).join(' · ')
      },
    },
    {
      id: 'network', title: t`网络代理`, pane: settingsPages.network, hidden: () => document.documentElement.dataset.featureProxy === 'false',
      summary: () => {
        const mode = value('proxyMode')
        if (mode === 'none') return t`不用代理（国内服务直连）`
        if (mode === 'manual') return t`走 ${value('proxyUrl').trim() || t`（还没填地址）`}`
        return ui.network?.mode === 'system' && ui.network.effective ? t`跟随系统代理：${ui.network.effective}` : t`跟随系统代理`
      },
      status: () => (ui.network?.locked ? ['', t`启动参数指定`] : value('proxyMode') === 'system' && ui.network?.mode === 'system' && !ui.network.effective ? ['warn', t`系统代理没开`] : null),
    },
    {
      id: 'access', title: t`手机访问`, look: 'shared', pane: settingsPages.access, hidden: () => document.documentElement.dataset.featureLan === 'false',
      summary: () => {
        if (value('listen') !== 'lan') return t`仅这台电脑`
        return ui.access?.running === 'lan' ? t`同一 WiFi 或 Tailscale · ${ui.access.links?.length ?? 0} 个链接` : t`同一 WiFi 或 Tailscale（重启服务后生效）`
      },
    },
    {
      id: 'media-image', title: t`配图`, action: () => mediaUi.openSettings(null, { panel: 'image' }),
      summary: () => t`画图方式和提示词，每张卡的画风、LoRA 和角色名册`,
    },
    {
      id: 'media-voice', title: t`朗读`, action: () => mediaUi.openSettings(null, { panel: 'voice' }),
      summary: () => t`朗读来源和默认对白音色，每张卡的音色`,
    },
    {
      id: 'dictation', title: t`语音输入`, action: () => mediaUi.openSettings('stt'),
      summary: () => t`点输入框旁的麦克风说话，转成文字填进输入框：录音交给谁转写`,
    },
    {
      id: 'update', title: t`更新`, look: 'shared', pane: settingsPages.update, hidden: () => !updateUi.enabled(),
      summary: () => updateUi.summary(),
      status: () => updateUi.status(),
    },
    {
      id: 'reading', title: t`阅读`, look: 'shared', pane: settingsPages.reading,
      summary: () => (form.replyToTop.checked ? t`回复写完后回到它的开头` : t`回复写完后停在末尾`),
    },
    {
      id: 'background', title: t`后台运行`, look: 'shared', pane: settingsPages.background, hidden: () => !onPhone(),
      summary: () => t`切到后台时回复被掐断，看这里`,
    },
    {
      id: 'interface', title: t`界面语言`, look: 'shared', pane: settingsPages.interface,
      summary: () => `${form.uiLanguage.selectedOptions[0]?.text ?? ''} · ${OTHER_LANGUAGE_NAME}`,
    },
    {
      id: 'privacy', title: t`隐私与网络`, look: 'shared', pane: settingsPages.privacy,
      summary: () => t`不用配置也会连：${[form.cdnLibraries.checked && t`酒馆助手脚本库`, ui.workshopSettings?.agreed && form.workshopCheckAtStart.checked && t`工坊的下架检查`].filter(Boolean).join(t`、`) || t`都关了`}`,
    },
    // 创意工坊 (the player's choice, 2026-12-06): a group of its own, between 连接 and 更多.
    {
      id: 'workshop-open', title: t`打开创意工坊`, look: 'shared', action: () => { $('settings-dialog').close(); workshopUi.open() },
      summary: () => t`浏览、安装、发布别人分享的角色卡、插件和内容包`,
    },
    {
      id: 'workshop', title: t`工坊的开关`, look: 'shared', pane: settingsPages.workshop,
      summary: () => [form.workshopShow15.checked ? t`显示 15+` : t`不显示 15+`, form.workshopReport.checked ? t`匿名报装的次数` : null, form.workshopCheckAtStart.checked ? t`启动时查下架` : null].filter(Boolean).join(t`、`),
    },
    {
      id: 'manual', title: t`使用指南`, look: 'shared', action: () => settingsMenu.close() && openManual(),
      summary: () => t`每个功能怎么用、报错怎么办，不联网也能搜`,
    },
    {
      // 插件 (web/plugins.js): what is installed, its switch, what it may do, its settings page.
      id: 'plugins', title: t`插件`, look: 'shared', action: guard(async () => (await loadPlugins()).open()),
      summary: () => {
        const list = pluginsList()
        return list.length ? t`装了 ${list.length} 个，开着 ${list.filter(plugin => plugin.on).length} 个` : t`别人写的小程序：在所有对话里运行，能加按钮、右栏面板和自己的设置页`
      },
    },
    {
      // 扩展 (web/extensions-window.js): code that runs in the app's own page; not in every edition (server/edition.mjs).
      id: 'extensions', title: t`扩展`, look: 'shared', hidden: () => !ui.features?.extensions, action: guard(async () => (await loadExtensionsWindow()).open()),
      summary: () => t`直接在应用页面里运行，能换界面、接管发送，只从本地文件安装`,
    }, {
      id: 'changes', title: t`改动和回收站`, look: 'shared', action: () => openChanges(),
      summary: () => t`插件和脚本改过什么，能撤销；删掉的角色卡、预设、世界书和人设留 30 天，能还原`,
    },
    {
      id: 'sync', title: t`多端同步`, look: 'shared', action: () => openSync(),
      summary: () => (syncWaiting ? t`有 ${syncWaiting} 处两边不一样，等你决定` : t`同一个局域网里的电脑、Mac、手机自动保持一致，可以勾选同步什么`),
    },
    {
      id: 'backup', title: t`备份与换设备`, look: 'shared', action: () => openBackup(),
      summary: () => t`把角色卡、对话、配图和设置打包成一个文件，换设备时导入。可以只勾一部分`,
    },
    {
      id: 'storage', title: t`使用空间`, look: 'shared', action: () => openStorage(),
      summary: () => t`每张卡、每段对话各占多少地方，配图、立绘、存档分开算`,
    },
    {
      id: 'errors', title: t`错误日志`, look: 'shared', action: () => openErrorLog(),
      summary: () => t`出了问题时导出来发给开发者：版本、设置概要和最近的出错记录`,
    },
    {
      id: 'perf', title: t`性能记录`, look: 'shared', action: () => openPerfLog(),
      summary: () => (perf.on ? t`正在记录：切换角色卡、打开对话、回复各花了多久` : t`对话很长后变卡时，记下切换角色卡、打开对话、回复各花了多久，导出来发给开发者`),
    },
    {
      id: 'shortcut', title: t`桌面快捷方式`, look: 'shared', action: () => makeShortcut(), hidden: () => !ui.launcher,
      summary: () => t`在桌面放一个 CicaTavern 图标，指向这个文件夹里的 CicaTavern.exe`,
    },
    {
      id: 'start-menu', title: t`开始菜单快捷方式`, look: 'shared', action: () => makeShortcut(true), hidden: () => !ui.launcher,
      summary: () => t`放进 Windows 的开始菜单，在开始菜单里能看到，搜「CicaTavern」也能找到`,
    },
    {
      id: 'show-prompt', title: t`查看当前对话的提示词`, look: 'shared',
      action: () => (ui.chat ? showPrompt() : toast(t`先打开一个对话`)),
      summary: () => noChat() || t`固定前缀和最近一轮发出去的内容`,
    },
    {
      id: 'rebuild-prompt', title: t`重建当前对话的前缀`, look: 'shared',
      action: () => (!ui.chat ? toast(t`先打开一个对话`) : ui.generating ? toast(t`正在生成，先停止`) : rebuildPrompt()),
      summary: () => noChat() || t`按现在的卡、设置和预设重写固定前缀，下一轮多写一次缓存`,
    },
    {
      id: 'stop-server', title: t`退出应用并停止后台服务`, look: 'shared', action: () => stopServer(), hidden: () => document.documentElement.dataset.edition === 'android',
      summary: () => t`电脑和手机上的页面都会断开，下次从桌面图标打开`,
    },
  ].filter(Boolean)
  const cardRow = card
    ? whoLine(el, { cardId: card.hasAvatar ? card.id : '', name: card.name, note: t`这张卡挂的` })
    : el('p', { class: 'menu-who none', text: t`选一张角色卡后，可以给它挂独立世界书。` })
  const cardPicksRow = card
    ? whoLine(el, { cardId: card.hasAvatar ? card.id : '', name: card.name, note: t`这张卡指定的` })
    : el('p', { class: 'menu-who none', text: t`选一张角色卡后，可以给它指定你的角色和文风。` })
  const panels = [
    { id: 'model', title: t`模型`, icon: MENU_ICONS.model, rows: ['model', 'providers', 'compaction', 'memory'] },
    { id: 'write', title: t`写作`, icon: MENU_ICONS.write, rows: ['persona', 'styles', 'style', 'presets', 'regex', 'helper-scripts', 'blockwords', 'quick-replies', 'tool-prompts', cardPicksRow, 'picks'] },
    { id: 'media', title: t`配图与朗读`, icon: MENU_ICONS.picture, rows: ['media-image', 'media-voice', 'dictation'] },
    { id: 'books', title: t`世界书与状态`, icon: MENU_ICONS.book, rows: ['scan', 'manage-books', cardRow, 'books'] },
    { id: 'link', title: t`连接`, icon: MENU_ICONS.link, rows: ['network', 'access'] },
    { id: 'workshop', title: t`创意工坊`, icon: MENU_ICONS.workshop, rows: ['workshop-open', 'workshop'] },
    { id: 'more', title: t`更多`, icon: MENU_ICONS.tools, rows: ['manual', 'plugins', 'extensions', 'changes', 'sync', 'backup', 'storage', 'reading', 'background', 'interface', 'update', 'privacy', 'errors', 'perf', 'shortcut', 'start-menu', 'show-prompt', 'rebuild-prompt', 'stop-server'] },
  ]
  // The ? on a page of its own; the rows that open another window have it there.
  const chapters = { model: 'model', network: 'model', style: 'writing', picks: 'writing', compaction: 'memory', memory: 'memory', scan: 'books', books: 'books', access: 'devices', background: 'devices', reading: 'looks', interface: 'looks', update: 'data', privacy: 'data' }
  for (const section of sections) section.guide = chapters[section.id]
  settingsRows = panels.flatMap(panel => panel.rows.flatMap(id => sections.filter(section => section.id === id).map(section => ({ panel: panel.title, title: section.title, section }))))
  settingsMenu.mount({
    panels,
    search: { find: query => byGroup(findSettings(settingsItems(sections, panels, card), query)), snippet: snippetOf, parts: markedParts },
    sections,
    note: t`你的角色、文风和写作语言写进对话开局时的固定前缀，只对之后新开的对话生效（已有的对话在各自的窗口里点「用于当前对话」换）；模型、思考、字数和世界书扫描随时生效。`,
    save: { text: t`保存`, onClick: () => saveSettings() },
  })
}

const saveSettings = guard(async () => {
  const form = $('settings-form')
  const num = name => Number(form[name].value) || 0
  ;[ui.settings] = await Promise.all([
    api('/api/settings', {
      method: 'PUT',
      body: {
        model: form.model.value,
        thinking: form.thinking.value,
        effort: form.effort.value,
        showReasoning: form.showReasoning.checked,
        language: form.language.value.trim() || zh`简体中文`,
        scanDepth: Math.max(1, num('scanDepth')),
        reinjectAfter: num('reinjectAfter'),
        stateRefreshEvery: num('stateRefreshEvery'),
        dynamicStrip: form.dynamicStrip.value,
        worldRecursion: form.worldRecursion.value,
        autoFillUpdate: form.autoFillUpdate.checked,
        autoFillChoices: form.autoFillChoices.checked,
        autoContinue: form.autoContinue.checked,
        statePresent: form.statePresent.checked,
        replyToTop: form.replyToTop.checked,
        compaction: compactionOf(form, num),
        memory: memorySettingsOf(form, num),
        replyLength: Math.max(0, num('replyLength')),
        listen: form.listen.value === 'lan' ? 'lan' : 'local',
        cdnLibraries: form.cdnLibraries.checked,
        uiLanguage: form.uiLanguage.value,
        ...(form.proxyMode.disabled ? {} : { proxy: form.proxyMode.value === 'manual' ? form.proxyUrl.value.trim() : form.proxyMode.value }),
      },
    }),
    // 工坊's switches in 隐私与网络, kept with the workshop.
    ui.workshopSettings?.agreed
      ? api('/api/workshop/settings', { method: 'PUT', body: { checkAtStart: form.workshopCheckAtStart.checked, show15: form.workshopShow15.checked, report: form.workshopReport.checked } }).then(saved => { ui.workshopSettings = saved })
      : null,
  ])
  fillProxy(form, ui.settings.proxy, await api('/api/network').catch(() => null))
  allowLibraries(ui.settings.cdnLibraries !== false)
  renderMemoryPill()
  // The models' thresholds follow the 上下文压缩 numbers just saved (the 压缩 pill's meter reads them).
  await loadModels(true)
  if (ui.chat) renderChat()
  let applied = await saveCardPicks(form)
  if (ui.cardId) {
    const turned = [...form.querySelectorAll('input[name="book"]')].filter(i => i.checked !== mountsDrawn.includes(i.value)).map(i => i.value)
    if (turned.length) {
      await refreshCards()
      const now = ui.cards.find(c => c.id === ui.cardId)?.worldbookIds ?? []
      const on = turned.filter(id => !mountsDrawn.includes(id))
      const ids = [...now.filter(id => !turned.includes(id)), ...on]
      const chatId = ui.chat?.cardId === ui.cardId ? ui.chat.id : undefined
      const saved = await api(`/api/cards/${ui.cardId}/worldbooks`, { method: 'PUT', body: { ids, chatId } })
      await refreshCards()
      mountsDrawn = ids
      applied = (await offerMountRebuild(saved.prefixChange)) || applied
    }
  }
  const access = await api('/api/access').catch(() => null)
  renderAccess(access)
  settingsMenu?.markClean()
  // Another interface language: the page comes back in it (index.html is translated when sent).
  if (pickLanguage(ui.settings.uiLanguage, navigator.languages ?? []) !== lang) {
    location.reload()
    return
  }
  settingsMenu?.refresh()
  toast(form.listen.value === 'lan' && access?.running !== 'lan' ? t`已保存。重启服务后，手机才能连上。` : applied ? t`设置已保存，并已应用到当前对话（下一轮会重写一次缓存）` : t`设置已保存`)
})

/**
 * The persona's name and the writing language default to Chinese words, which
 * are for the model. On an English page such a field shows empty with the
 * English as its hint; saving it empty keeps the default. A Chinese page
 * (繁體中文 too) shows the words themselves.
 */
function showDefaultAsHint(input, value, shown) {
  if (lang !== 'en') return
  input.placeholder = shown
  if (input.value === value) input.value = ''
}

// 设置 → 更多 → 界面语言. The setting's name also in the other language, so a page
// in a language you cannot read still shows where to change it.
const OTHER_LANGUAGE_NAME = lang === 'en' ? zh`界面语言` : 'Interface language'

function fillInterfaceLanguage(form) {
  const system = { en: 'English', 'zh-Hant': zh`繁體中文` }[pickLanguage('', navigator.languages ?? [])] ?? t`简体中文`
  form.uiLanguage.replaceChildren(
    el('option', { value: 'auto', text: t`跟随系统（${system}）` }),
    el('option', { value: 'zh', lang: 'zh-CN', text: zh`简体中文` }),
    el('option', { value: 'zh-Hant', lang: 'zh-TW', text: zh`繁體中文` }),
    el('option', { value: 'en', lang: 'en', text: 'English' }),
  )
  form.uiLanguage.value = ui.settings.uiLanguage ?? 'auto'
  $('ui-language-other').textContent = ` · ${OTHER_LANGUAGE_NAME}`
}

/**
 * 网络代理: the saved choice (null = the edition's default, which /api/network
 * reports as the mode in force) and what it resolved to.
 */
function fillProxy(form, saved, network) {
  ui.network = network
  const mode = saved ?? network?.mode ?? 'none'
  const manual = mode !== 'none' && mode !== 'system'
  form.proxyMode.value = manual ? 'manual' : mode
  if (manual) form.proxyUrl.value = mode
  const sync = () => (form.querySelector('.proxy-url').hidden = form.proxyMode.value !== 'manual')
  form.proxyMode.onchange = sync
  sync()
  const locked = network?.locked === true
  form.proxyMode.disabled = locked
  form.proxyUrl.disabled = locked
  const status = $('network-status')
  if (!network) return (status.textContent = '')
  const now = network.effective ? t`现在走 ${network.effective}` : t`现在不走代理`
  const via = network.mode === 'system' ? (network.source === 'windows' ? t`（Windows 系统代理）` : network.source === 'macos' ? t`（macOS 系统代理）` : network.source === 'env' ? t`（环境变量 HTTPS_PROXY）` : t`：系统代理没开`) : ''
  status.textContent = locked ? t`${now}。启动时用 --proxy 或 AGENT_TAVERN_PROXY 指定了代理，这里改不了。` : t`${now}${via}。`
}

const ACCESS_KINDS = { wifi: t`同一 WiFi`, wired: t`有线局域网`, tailscale: t`Tailscale（出门用）`, virtual: t`虚拟网卡` }

function renderAccess(info) {
  ui.access = info
  const box = $('access-links')
  if (!box) return
  // 「添加到主屏幕」 reads "open a link above": there are links only while phones are let in.
  const homeHint = $('access-home-hint')
  if (homeHint) homeHint.hidden = info?.running !== 'lan' || !(info.links ?? []).length
  if (!info) {
    box.textContent = ''
    return
  }
  if (info.running !== 'lan') {
    box.textContent = info.saved === 'lan' ? t`已设为局域网。重启服务后，这里会出现手机链接。` : t`现在只能在这台电脑上打开。`
    return
  }
  const links = info.links ?? []
  if (!links.length) {
    box.textContent = t`没有找到局域网地址。`
    return
  }
  const row = link => {
    // The code stays folded: like the link, it opens the app to whoever gets it, and a screen may be shared.
    const code = link.qr ? el('div', { class: 'access-qr', hidden: true }, [
      el('div', { class: 'access-qr-code', role: 'img', 'aria-label': t`手机访问二维码`, html: link.qr }),
      el('p', { class: 'hint', text: t`用手机相机或浏览器扫一下就能打开，手机和电脑要在同一个网络里。二维码和链接一样能直接打开酒馆，不要发给别人。` }),
    ]) : null
    return el('div', { class: 'access-link' }, [
      el('div', { class: 'access-row' }, [
        el('span', { class: 'access-kind', text: ACCESS_KINDS[link.kind] ?? link.adapter }),
        el('code', { text: link.url }),
        code ? el('button', {
          type: 'button',
          class: 'btn small',
          text: t`二维码`,
          onclick: event => {
            code.hidden = !code.hidden
            event.target.textContent = code.hidden ? t`二维码` : t`收起`
          },
        }) : null,
        el('button', {
          type: 'button',
          class: 'btn small',
          text: t`复制`,
          onclick: () => copyText(link.url),
        }),
      ]),
      code,
    ])
  }
  const main = links.filter(link => link.primary)
  // Nothing recognised as Wi-Fi / wired / Tailscale: show everything rather than hide the only links.
  if (!main.length) return box.replaceChildren(...links.map(row))
  const rest = links.filter(link => !link.primary)
  box.replaceChildren(
    ...main.map(row),
    ...(rest.length
      ? [el('details', { class: 'access-more' }, [el('summary', { text: t`其他地址（${rest.length}），手机一般用不上` }), ...rest.map(row)])]
      : []),
  )
}

/**
 * Books mounted or taken off that hold constant entries: the open chat keeps the
 * prefix it started with (keyword entries follow on the next turn by themselves).
 * Ask whether to rebuild it now.
 */
async function offerMountRebuild(change) {
  if (!change || !ui.chat || ui.generating) return false
  const list = books => books.map(book => t`「${book.name}」（${book.entries} 条常驻）`).join(t`、`)
  const what = [change.added.length ? t`挂上了${list(change.added)}` : '', change.removed.length ? t`摘下了${list(change.removed)}` : ''].filter(Boolean).join(t`；`)
  const ok = confirm(t`本次改动涉及常驻条目：${what}。\n\n常驻条目写在对话开局时的固定前缀里，当前对话还在用改动前的。现在应用到当前对话吗？会重建这个对话的固定前缀（历史不变），下一轮会重新写一次缓存，那一轮慢一点、贵一点。\n\n取消：当前对话先不变，新开的对话直接用新的；以后也可以在「设置 → 更多」里重建前缀。`)
  if (!ok) return false
  setChat(await api(`/api/chats/${ui.chat.id}/preset`, { method: 'POST', body: {} }))
  return true
}

const rebuildPrompt = guard(async () => {
  if (!ui.chat) return
  if (!confirm(t`按现在的角色卡、设置和预设重新生成这个对话的固定前缀？历史不变；下一轮会重新写入一次缓存（大卡约占一轮的额度）。`)) return
  setChat(await api(`/api/chats/${ui.chat.id}/preset`, { method: 'POST', body: {} }))
  toast(t`已重建固定前缀，下一轮生效`)
})

// Tells the server a page is open. The desktop launcher's server exits about a
// minute after the last of these closes.
let presence = null
/**
 * 通知 (plans/56 第三节): a notice of the server's (something saved) or this page's (the visual novel moved), passed on
 * only to the frames of plugins that are on and have `system`, and only for the chat and branch shown here.
 */
function noticeFrames(value) {
  const notice = cleanNotice(value)
  if (!notice) return
  const chat = ui.chat
  tellNotice(notice, owner => {
    const plugin = pluginOfOwner(owner)
    return hearsNotice(notice, { plugin, runnable: pluginRunnable(plugin), chat })
  })
}

function holdPresence() {
  document.addEventListener('visibilitychange', () => {
    tellFrames(document.hidden ? 'app.hidden' : 'app.visible', { chatId: ui.chat?.id ?? null })
    tellReplyDue()
    if (!document.hidden) noteAllChanged()
  })
  if (!window.EventSource) return
  // A document in the back/forward cache is not an open reader. Its
  // EventSource can otherwise keep one of the origin's few connections
  // until even the next page's chat requests have to queue behind it.
  let opened = false
  function connect() {
    if (presence) return
    presence = new EventSource('/api/presence')
    presence.onmessage = receive
    presence.onopen = () => {
      if (opened) {
        refreshSyncPeers()
        noteAllChanged()
      }
      opened = true
    }
  }
  function receive(event) {
    const change = (() => {
      try {
        return JSON.parse(event.data)
      } catch {
        return null
      }
    })()
    if (change?.type === 'changed') noteChange(change)
    if (change?.type === 'notice') noticeFrames(change.notice)
    if (change?.type === 'sync') {
      noteSync(change)
    }
  }
  addEventListener('pagehide', () => {
    if (!presence) return
    presence.onmessage = null
    presence.onopen = null
    presence.close()
    presence = null
  })
  addEventListener('pageshow', event => {
    if (event.persisted) connect()
  })
  connect()
}

// CicaTavern.exe makes the shortcut itself (IShellLink); the server only asks it to.
const makeShortcut = guard(async (startMenu = false) => {
  const { file } = await api('/api/shortcut', { method: 'POST', body: { startMenu: startMenu === true } })
  toast(t`已创建：${file}`, 6000)
})

const stopServer = guard(async () => {
  if (ui.generating) throw new Error(t`正在生成，先停止`)
  if (!confirm(t`退出应用并停止后台服务？这个窗口和手机上的页面都会断开，下次从桌面图标打开。`)) return
  await api('/api/shutdown', { method: 'POST', body: {} })
  presence?.close()
  $('settings-dialog').close()
  // The app goes: the Mac app when asked, an app window by itself. A browser tab may refuse, and a Mac app updated
  // in place keeps its older shell, which can't close, so those two keep the words.
  const native = window.cicatavernNative
  if (native?.quit) window.webkit?.messageHandlers?.quit?.postMessage(true)
  else if (!native) window.close()
  toast(t`服务已停止，可以关掉这个窗口了`)
})

const showPrompt = guard(async () => {
  const data = await api(`/api/chats/${ui.chat.id}/prompt`)
  $('prompt-system').textContent = data.systemPrompt
  $('prompt-chars').textContent = fmt(data.systemPrompt.length)
  $('prompt-turn').textContent = data.lastTurnPrompt || t`（还没有发送过）`
  // 插件请求钩子 (plans/53): not run here; what will change the request as it goes out is named.
  const hooks = data.transportPlugins ?? []
  const scripts = requestScripts.names()
  $('prompt-transport').hidden = !hooks.length && !scripts.length
  $('prompt-transport').textContent = hooks.length ? t`插件「${hooks.join(t`」「`)}」会在发送时改写这份请求，这里显示的是改写之前的样子。` : scripts.length ? t`${scripts.join(t`、`)}的脚本会在发送时改写这份请求，这里显示的是改写之前的样子。` : ''
  showPromptParts(data.parts)
  $('prompt-dialog').showModal()
})

// 上下文分项: the blocks of the players' messages by what they hold (prompt.mjs buildTurnPrompt); others by their tag.
const PART_NAMES = {
  system: () => t`固定前缀（角色卡、预设、常驻世界书）`,
  lead: () => t`预设里排在聊天记录前面的消息`,
  replies: () => t`AI 回复`,
  other: () => t`消息里标签以外的文字`,
  pictures: () => t`你发的图片`,
}
const BLOCK_NAMES = {
  开场: () => t`开场白`,
  前情提要: () => t`剧情存档和最近原文`,
  世界书: () => t`关键词触发的世界书`,
  '世界书·紧挨回复': () => t`紧挨回复的世界书`, // i18n-ignore (the tag as prompt.mjs NEAR_TAG writes it)
  动态设定: () => t`动态条目`,
  当前状态: () => t`状态快照`,
  往事: () => t`长期记忆`,
  角色备注: () => t`角色备注`,
  玩家输入: () => t`你的输入`,
  预设指令: () => t`预设里排在聊天记录后面的条目`,
  本轮提醒: () => t`本轮提醒`,
  卡脚本提示: () => t`卡脚本注入的提示`,
}

/** What the next turn carries, part by part (engine.promptBreakdown), biggest first, beside the last turn's real count. */
function showPromptParts(info) {
  const box = $('prompt-parts-box')
  box.hidden = !info?.parts?.length
  if (box.hidden) return
  const most = Math.max(1, ...info.parts.map(part => part.tokens))
  $('prompt-parts').replaceChildren(...info.parts.map(part => {
    const name = part.tag ? (BLOCK_NAMES[part.tag] ? `${BLOCK_NAMES[part.tag]()} <${part.tag}>` : `<${part.tag}>`) : PART_NAMES[part.key]?.() ?? part.key
    const times = part.key === 'system' ? '' : part.key === 'replies' ? t`${part.count} 条` : part.key === 'lead' ? t`${part.count} 条` : part.key === 'pictures' ? t`${part.count} 张图` : t`${part.count} 轮里有`
    const share = Math.round((part.tokens / Math.max(1, info.tokens)) * 100)
    return el('div', { class: 'prompt-part' }, [
      el('div', { class: 'prompt-part-head' }, [
        el('span', { class: 'prompt-part-name', text: name }),
        el('span', { class: 'prompt-part-size', text: [t`约 ${tokensText(part.tokens)} token`, part.key === 'pictures' ? '' : t`${fmt(part.chars)} 字`, times, `${share}%`].filter(Boolean).join(' · ') }),
      ]),
      el('div', { class: 'prompt-part-bar' }, [el('span', { style: `width:${Math.max(1, Math.round((part.tokens / most) * 100))}%` })]),
    ])
  }))
  const last = [...(ui.chat?.path ?? [])].reverse().find(node => node.role === 'assistant' && node.usage)
  const used = last ? contextUsed(last.usage) : 0
  $('prompt-parts-note').textContent = [
    t`下一轮发送时带着的（还没算它自己的新消息），按对话记录估算：约 ${tokensText(info.tokens)} token，${info.turns} 轮。`,
    used ? t`上一轮供应商实际算的是 ${tokensText(used)} token。` : '',
    t`token 按字数估算，和供应商的算法会有出入；大的那几项就是上下文花在哪里。`,
  ].filter(Boolean).join('')
}

// ─── Presets ────────────────────────────────────────────────────────────
// 这一张怎么画: the 画图方式 and model for one drawing (配图's 重画, 角色名册's 画一张,
// 创作角色卡's avatar, 修改角色卡's 生成头像); nothing it picks is saved.
const drawChoice = initDrawChoice({ api, el, guard, openSettings: section => mediaUi.openSettings(section) })

// The model a plugin asks for as its own (CicaTavern.model 'own'): what opens its choice, in its 权限; null for one that calls none.
const pickPluginModel = id => { const plugin = pluginOfOwner(id); return plugin?.uses?.includes('model') ? () => frameApi.pick(plugin) : null }

// 卡片界面权限 (角色卡菜单): what a card's interface may do without a click, as answered when it asked.
const cardPermissions = initCardPermissions({
  el, permissions: scriptPermissions,
  // 关掉脚本 / 打开脚本: the card as the list has it now, and the switch (the workshop's hold is only said).
  cardNow: id => ui.cards.find(card => card.id === id) ?? null,
  switchScripts: (card, on) => switchScripts(card, on),
  openWorkshop: () => workshopUi.open(),
  onRelayChange: cardId => broadcastRelay(scriptPermissions.allowedOrigins(cardId), cardId) })

// Filled in once the visual novel is set up (below); the media code may call it before.
const vnHooks = { picturesChanged: () => {} }
const mediaUi = initMedia({
  // CicaTavern.voice.onSpeak (plans/56): the app's own reading started or ended; plugins with `system` hear it.
  onSpeak: ({ state, nodeId }) => ui.chat && noticeFrames({ chatId: ui.chat.id, nodeId: null, revision: null, eventId: `speak-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, kind: state === 'start' ? 'speakStart' : 'speakEnd' }),
  deferredEditor,
  popMenu,
  api,
  el,
  toast,
  guard,
  getChat: () => ui.chat,
  getModels: () => ui.models,
  openProviders: () => providersUi.open(),
  saveFile,
  pickDraw: drawChoice.pick,
  // 选图: 图库 as a picker (web/gallery.js), loaded when first used.
  pickPicture: options => pickFromGallery(options),
  openGallery: () => openGallery(),
  // A reply's picture in the works shows in the visual novel's corner, where the reply itself is out of sight.
  onPictures: () => vnHooks.picturesChanged(),
  getCards: () => ui.cards,
  // 换装间 (web/closet.js): the visual novel opens it, in the mode or not (its pictures and its drawing queue are used).
  openCloset: options => vnUi.openCloset(options),
  // 存为 CG: the visual novel's list of the card's CG follows.
  onCgs: (cardId, groups, artStyles) => vnHooks.cgsChanged?.(cardId, groups, artStyles),
})

const historyUi = initHistory({ el, getChat: () => ui.chat, settleScroll, unfold, reveal: ensureShown, latest: backToLatest })
const vnUi = initVn({
  api, el, toast, guard, renderStory, perf,
  // 聊天发图: what a message was sent with, in the 回看.
  pictureRow: (chat, node) => chatPictures.row(chat, node),
  // One of the cast the chat's variables say is a man, where the card draws them both ways: the stage stands 「江离·男」 for 江离.
  sexIn: (chat, name) => sexIn(chat, name),
  // vn.onChange (plans/56): the place, who stands there or the line moved; plugins with `system` hear it.
  onState: chat => chat && noticeFrames({ chatId: chat.id, nodeId: null, revision: null, eventId: `vn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, kind: 'vn' }),
  openGuide: () => openGuide(),
  // 剧本's ending screen: 继续写下去 (the plot taken off), 回到岔路口 (the route map), 开新对话.
  plotAct: async body => setChat(await api(`/api/chats/${ui.chat.id}/plot`, { method: 'PUT', body })),
  openPlotMap: options => openPlotMap(options),
  newChat: () => newChat(),
  // 一键备齐 / 做成视觉小说 ask how to draw first (web/draw-choice.js).
  pickDraw: drawChoice.pick,
  // 自选背景: a picture out of 图库, or the player's own file from there.
  pickPicture: options => pickFromGallery(options),
  // 视觉小说预设, offered on going into the mode: the chat's prefix rebuilt with it.
  // Out of it, the one the chat had (its name as the player knew it).
  async usePreset(chatId, presetId, name = '') {
    const chat = await api(`/api/chats/${chatId}/preset`, { method: 'POST', body: { presetId } })
    if (ui.chat?.id === chatId) setChat(chat)
    toast(t`这个对话改用「${name || t`视觉小说预设`}」。下一轮会重新写入一次缓存。`)
  },
  // CG 的「导出」: a file of this server saved (into Downloads on the phone).
  download: (path, name, mime) => downloadPath(path, name, mime),
  getChat: () => ui.chat,
  isGenerating: () => ui.generating,
  live: () => (ui.chat ? ui.busy.get(ui.chat.id) ?? null : null),
  display: (chat, node, latest = true) => replyDisplay(chat, node, latest),
  statusFor: (chat, node) => (usesStatusPlaceholder(scriptsFor(chat)) ? null : statusFor(chat, node)),
  // The HUD reads any card's variables: its own status bar layout, else one laid out from the state (whatever the preset).
  hudSpec: (chat, node) => {
    const kept = ui.cardDetails.get(chat.cardId)?.statusBar
    const spec = kept ? withNewcomers(kept, node.state ?? {}) : autoStatusSpec(node.state ?? {})
    // The rules' life goes first, unless a variable the card shows anyway is what it is.
    if (!rulesRunning()) return spec
    const sheet = sheetAt(node)
    const { bindings, level } = rules.book
    const own = [
      bindings.life ? null : { path: '$game.life', label: rules.book.words?.life || t`生命`, show: 'meter', min: 0, max: sheet.maxLife },
      !rules.book.sanity || bindings.sanity ? null : { path: '$game.sanity', label: t`理智`, show: 'meter', min: 0, max: sheet.maxSanity ?? 100 },
      level !== 'full' || bindings.energy ? null : { path: '$game.energy', label: rules.book.energyName || t`气力`, show: 'meter', min: 0, max: sheet.maxEnergy },
      level !== 'full' || bindings.level || bindings.rank ? null : { path: '$game.level', label: t`等级`, show: 'number' },
      { path: '$game.ailing', label: t`状态`, show: 'text', always: true },
      // 印记 (plans/29): only once there is one.
      sheet.brands?.length ? { path: '$game.branded', label: t`印记`, show: 'text', always: true } : null,
    ].filter(Boolean)
    return own.length ? { ...spec, fields: [...own, ...(spec?.fields ?? [])] } : spec
  },
  hudValues: (reply, next = null) => {
    if (!rulesRunning()) return reply.state ?? null
    const sheet = sheetShown(reply, next)
    return { ...reply.state, $game: { ...sheet, ailing: rules.play.ailLine(sheet), branded: rules.play.brandLine(sheet) } }
  },
  changeWords: node => (rulesRunning() ? rules.play.changeWords(node.raw ?? node.text) : null),
  sheetNotes: (before, after) => (rules.play ? [...rules.play.sheetNotes(before?.game, after?.game, rules.book, after?.raw ?? after?.text), ...rules.play.achievementNotes(ui.chat?.path ?? [], after?.id)] : []),
  noteSound: name => rules.sound?.play(name),
  sound: () => (rulesRunning() ? rules.sound : null),
  voiceVolume: () => mediaUi.voiceVolume(),
  setVoiceVolume: value => mediaUi.setVoiceVolume(value),
  rulesRunning: () => Boolean(rulesRunning()),
  // 回看: what a turn did and came to, beside the player's words.
  turnResults: node => {
    if (!rules.play || !node) return []
    const at = ui.chat?.path.findIndex(item => item.id === node.id) ?? -1
    const before = at >= 0 ? rules.play.sheetFor({ path: ui.chat.path.slice(0, at) }, rules.book) : null
    const used = rules.play.opTags((node.gameOps ?? []).filter(op => op.op !== 'battle' && op.op !== 'grow'), before, rules.book).map(tag => ({ tier: '', text: tag.label }))
    if (node.check) return [...used, rules.play.rollOutcome(node.check, rules.book ?? {})]
    return node.battle ? [...used, { tier: rules.play.fightOutcome(node.battle.over).tier, text: rules.play.battleLine(node.battle, rules.book) }] : used
  },
  rulesLevel: cardId => api(`/api/cards/${cardId}/game`).then(book => book.level, () => null),
  openRules: () => {
    const card = ui.cards.find(item => item.id === ui.chat?.cardId)
    if (card) openCardRules(card)
  },
  // 进入视觉小说时的提议: this card's rules on, from its next turn.
  setRules: async (cardId, level) => {
    await api(`/api/cards/${cardId}/game`, { method: 'PUT', body: { level } })
    if (ui.chat?.cardId === cardId) await loadRules(ui.chat, true)
    const card = ui.cards.find(item => item.id === cardId)
    toast(t`已开启游戏规则，下一轮起生效。属性、技能和敌人可以在顶栏「规则」里调，也能让辅助模型读卡配好。`, 7000, card ? { action: { text: t`打开规则`, run: () => openCardRules(card) } } : undefined)
  },
  openBag: tab => openBag(tab),
  // Only where the right column is a drawer: beside the scene it is there to see.
  pluginPanels: () => Boolean(pluginsUi?.hasPanels()) && isDrawer('right'),
  openPluginPanels: () => pluginsUi?.openDrawer(),
  // What plugins and the card put by the input box and in a message's ⋯ (web/frame-ui.js): neither is in sight in there.
  frameMenu: () => frameUi.entries('chat'),
  messageMenu: node => frameUi.entries('message', () => {
    const i = ui.chat?.path.findIndex(one => one.id === node.id) ?? -1
    return i >= 0 ? { messageId: i, nodeId: node.id, role: node.role === 'user' ? 'user' : 'assistant', text: selectedIn(document.querySelector('.vn-log')) } : null
  }, node.role === 'user' ? 'user' : 'assistant'),
  openSheet: (anchor, entries, title) => actionSheet(anchor, entries, { title }),
  foldSim: () => sim.board?.fold(),
  openSim: () => {
    if (simRunning()) {
      vnUi.closeCompose()
      sim.board?.open()
    } else if (ui.chat) {
      const card = ui.cards.find(item => item.id === ui.chat.cardId)
      if (card) openCardSim(card)
    }
  },
  queueChips: () => queueChips(),
  // 看全文: a reply as the transcript has it, and one still being written.
  replyPage: (chat, node) => replyPage(chat, node),
  liveStory: (chat, text) => liveHtml(chat, text),
  frameContext: frameContextFor,
  cardOf: id => ui.cards.find(card => card.id === id),
  send: text => sendChoice(text),
  fill: text => fillInput(text, choiceWriters()),
  pendingGate: () => {
    const gate = pendingGate()
    if (!gate) return null
    prepareFoes(ui.chat)
    return { kind: gate.kind, line: gateLineOf(ui.chat), choice: gate.choice ?? '', resumes: Boolean(fightsKept()[fightSpot(gate, ui.chat.path.at(-1))]), leavable: gate.kind === 'battle' && !gate.choice && canLeaveFight(ui.chat, gate), quick: gate.kind === 'battle' && !fightsKept()[fightSpot(gate, ui.chat.path.at(-1))] && fightBeneath(ui.chat), panel: gate.kind === 'battle' ? () => encounterPanel(ui.chat) : null }
  },
  // This round's foes, never 撞色's figure for the player: the fight the story stops at, and the bestiary's.
  foeNames: () => {
    if (!rulesRunning()) return []
    const gate = pendingGate()
    return [...(gate?.kind === 'battle' ? (gate.foes ?? []).map(foe => foe.name) : []), ...Object.keys(rules.book?.foes ?? {})]
  },
  dropFight: () => dropPickedFight(),
  rollGate: () => rollGate(),
  startFight: () => startFight(),
  quickFight: () => quickFight(),
  sceneSound: (weather, place) => {
    if (!rulesRunning()) return
    rules.sound?.setWeather(weather)
    rules.sound?.setPlace(place)
  },
  readingSound: on => rules.sound?.setReading(on),
  quietSound: () => rules.sound?.quiet(),
  leaveFight: () => leaveFight(),
  choiceNote: (chat, node) => choiceNoteOf(chat, replyDisplay(chat, node, true)),
  fitInput,
  regenerate: userNodeId => regenerate(userNodeId),
  rewriteChoices: nodeId => rewriteChoices(nodeId),
  selectNode: nodeId => selectNode(nodeId),
  // 读档: the save's chat as the server left it (that reply on screen).
  showChat: view => navigate(view.cardId, view.id, intent => prepareSelection(intent, {}, view)),
  readBeat: (nodeId, text, done, speaker, bindMouth) => mediaUi.readBeat(nodeId, text, done, speaker, bindMouth),
  fillQuick: (box, kind) => mediaUi.fillQuick(box, kind),
  stopReading: () => mediaUi.stopReading(),
  toggleReading: () => mediaUi.toggleReading(),
  mediaFlags: () => mediaUi.flags(),
  // `cardId`: that card's, open or not (换装间 from its 角色名册).
  openMedia: (section, { cardId = '' } = {}) => mediaUi.openSettings(section, cardId ? { card: ui.cards.find(card => card.id === cardId) } : {}),
  pictureWork: chatId => mediaUi.pictureWork(chatId),
  drawMoment: (node, moment, at) => mediaUi.drawMoment(node, moment, at),
  redrawPicture: (node, image, chatId) => mediaUi.redraw(node, image, chatId),
  keepCg: (chat, node, image) => mediaUi.keepCg(chat, node, image),
  hasWardrobe: () => mediaUi.hasWardrobe(),
  openWear: () => mediaUi.openWear(),
  // Someone put something on in 换装间: the chat's path says so, and the stage may show another 立绘.
  onWear: guard(async chatId => {
    const view = await api(`/api/chats/${chatId}`)
    if (ui.chat?.id === chatId) ui.chat.path = view.path
    vnUi.wearChanged(chatId)
  }),
  // The 衣柜 changed there: the 配图 settings read the cast again.
  onRoster: cardId => ui.cardId === cardId && mediaUi.setCard(cardId),
  // Pictures changed in the 换装间, which opens over an ordinary chat too: its bubbles and status bar show the new ones.
  onSprites: cardId => ui.chat?.cardId === cardId && cardArt.again(cardId),
  // 卡的画风: the library's 画风 switch kept a choice in the chat.
  onArtStyle: chatId => artStyleSaved(chatId),
  editPicturePrompt: (node, image, chatId) => mediaUi.editPrompt(chatId, node, image),
  setScreenFull: on => android?.setFullscreen?.(on),
  liquid: () => themeUi.liquid(),
  setLiquid: value => themeUi.setLiquid(value),
  memoryOn: () => Boolean(ui.settings?.memory?.enabled),
  openMemory: () => openMemory(),
  viewPicture: (src, caption, meta, options) => mediaUi.viewPicture(src, caption, meta, options),
  // 读小说 (web/novel-vn.js): the book's 目录, the chapter after this one, a chapter just opened (its CG).
  openBook: () => novelVnUi.openBook(),
  bookNext: (chat, node) => novelVnUi.bookNext(chat, node),
  bookOpened: (chat, node) => novelVnUi.bookOpened(chat, node),
  // 画图进度: a book's CG with the backgrounds and 立绘.
  bookPictures: cardId => novelVnUi.bookPictures(cardId),
})
vnHooks.picturesChanged = vnUi.picturesChanged
vnHooks.cgsChanged = vnUi.cgsChanged

// 读小说 (web/novel-vn.js, server/novel-vn.mjs): a novel imported as a card and a chat, read a chapter at a time in the visual novel.
const novelVnUi = initNovelVn({
  api, el, toast, guard,
  getChat: () => ui.chat,
  drawMoment: (node, moment, at, byItself) => mediaUi.drawMoment(node, moment, at, byItself),
  artIdle: cardId => vnUi.artIdle(cardId),
  // 提前画 / 自动画 ahead, and 画图进度 (web/vn.js): the backgrounds and 立绘 a chapter needs, queued nearest the reading first.
  pictureWork: chatId => mediaUi.pictureWork(chatId),
  pictureFailure: nodeId => mediaUi.pictureFailure(nodeId),
  chapterArt: (cardId, need, options) => vnUi.chapterArt(cardId, need, options),
  artAuto: cardId => vnUi.artAuto(cardId),
  openArtProgress: cardId => vnUi.openArtProgress(cardId),
  // The book's chat in the visual novel: its card chosen, the chat open (read again when it is open already).
  async showBook(cardId, chatId) {
    if (ui.cardId !== cardId) {
      await refreshCards()
      await selectCard(cardId, { chatId })
    } else await openChat(chatId)
    if (ui.chat?.id !== chatId || navigation.pending) return
    if (!vnUi.isOn(cardId)) vnUi.enter(cardId)
  },
  // New people in the 角色名册: the visual novel's cast (names, 立绘) and the 配图 settings follow.
  async castChanged(cardId) {
    if (ui.cardId === cardId) await mediaUi.setCard(cardId)
    const media = await api(`/api/cards/${cardId}/media`).catch(() => null)
    if (media) document.dispatchEvent(new CustomEvent('cicatavern:card-media', { detail: { cardId, media } }))
  },
})

/**
 * What the regex window shows besides the global scripts: the open chat's card
 * and preset (or, with no chat open, the chosen card and the default preset),
 * and the latest reply for its test box.
 */
async function regexContext() {
  const cardId = ui.chat?.cardId ?? ui.cardId
  // Old chats made before the built-in preset (presetId null) have no preset.
  const presetId = ui.chat ? ui.chat.presetId : ui.settings?.presetId
  const presetKey = presetId === null ? null : presetId || BASIC_ID
  await Promise.all([loadCardDetail(cardId), presetKey ? loadPresetDetail(presetKey) : null])
  const card = cardId ? ui.cardDetails.get(cardId) : null
  const preset = presetKey ? ui.presetDetails.get(presetKey) : null
  // The reply as the regex runs on it when shown: with its variable update block (raw).
  const last = ui.chat?.path?.findLast(node => node.role === 'assistant')
  const reply = last ? last.raw ?? last.text ?? '' : ''
  const names = ui.chat?.names ?? { char: card?.name ?? '', user: ui.persona?.name ?? '' }
  return {
    card: card?.name ? { id: cardId, name: card.name, scripts: card.regexScriptList ?? [] } : null,
    // A built-in preset's own two stay out of the list: the window shows the player's, after them.
    preset: preset?.name ? { id: presetKey, name: preset.name, builtin: Boolean(preset.builtin), fixed: preset.builtin ? preset.ownRegex ?? 0 : 0, scripts: (preset.regexScriptList ?? []).slice(preset.builtin ? preset.ownRegex ?? 0 : 0) } : null,
    sample: reply.slice(0, 4000),
    macros: text => nameMacros(text, names),
    names,
  }
}

/** Scripts were saved (the global ones, the 正则集, a card's or a preset's own): the page draws with them from now on. */
function regexChanged({ global, sets, card, preset }) {
  if (global) ui.globalRegex = global
  if (sets) ui.regexSets = sets
  // The script frames' copy of the chat's regex read again (专门复核 W4): a 正则集 attached or taken off.
  cardScriptsUi?.refreshPresets?.().catch(() => {})
  for (const [details, saved] of [[ui.cardDetails, card], [ui.presetDetails, preset]]) {
    const detail = saved && details.get(saved.id)
    const fixed = detail?.builtin ? detail.regexScriptList.slice(0, detail.ownRegex ?? 0) : []
    if (detail) Object.assign(detail, { regexScriptList: [...fixed, ...saved.scripts], regexScripts: fixed.length + saved.scripts.length })
  }
  if (ui.chat) renderChat()
}

// 世界书 / 预设 / 正则 / 主题 → 对话修改: the talk on one of them, over the window it came from.
const talkUi = initTalkDialog({ api, el, guard, openProviders: () => providersUi.open() })
const regexUi = initRegex({ api, el, toast, guard, saveFile, context: regexContext, getCards: () => ui.cards, onChanged: regexChanged, openTalk: talkUi.open })
// 手机上的下拉框 (web/select-sheet.js): on a touch screen a select opens a sheet in the page's look, not the system list.
// Loaded apart, so a server from before the file only keeps the system's.
if (matchMedia('(hover: none) and (pointer: coarse)').matches) import('/select-sheet.js').then(m => m.installSelectSheet()).catch(() => {})
const themeUi = initTheme({ api, el, toast, guard, getSettings: () => ui.settings, setSettings: settings => { ui.settings = settings }, onReading: () => fitInput(), openTalk: talkUi.open,
  // 我的配色 (plans/19 第八节 4.1): a file out, the workshop's 配色, publishing one.
  saveFile: (name, text, message) => saveFile(name, text, message),
  openWorkshop: type => workshopUi.open({ type }),
  publish: (type, localId) => publishUi.open({ type, localId }),
  copyText })
let readingDevice = null
const whatsNewUi = initWhatsNew({ el })
// A newer version (or one downloaded, or an update that failed) lights the 设置 button too, not only its 更新 row.
const markSettings = () => {
  try {
    $('open-settings')?.classList.toggle('has-news', updateUi.status()?.[0] === 'warn')
  } catch {}
}
const updateUi = initUpdate({ api, el, toast, guard, android, onChange: () => {
  settingsMenu?.refresh()
  markSettings()
}, isGenerating: () => ui.generating, openNotes: () => whatsNewUi.open(), openPage: guard(async () => {
  await openSettings()
  settingsMenu.show('update')
}) })

// 工坊 (web/workshop.js): what it installed shows in the lists, and a window of that kind left open underneath reads again.
// 发布到工坊 (web/workshop-publish.js): a card from its ⋯, a content pack from 工坊 → 我的发布.
const publishUi = deferredEditor('/workshop-publish.js', ({ initPublish }) => initPublish({
  api, el, toast, guard,
  openAccount: () => workshopUi.open({ tab: 'mine' }),
  login: then => workshopUi.login(then),
  saveUrl: (path, name) => downloadPath(path, name, 'application/zip'),
  setAside: async (id, how) => (await loadPlugins()).setAside(id, how),
  copyText,
  appVersion: () => ui.appVersion ?? '',
}), ({ type, localId }) => type === 'card' || type === 'mod' ? localId : null)
// 外观库 (web/card-check.js) asks for these by an event: it has neither window of its own.
addEventListener('cicatavern:publish', guard(async ({ detail }) => {
  // A plugin may publish before the first card list and startup selection arrive.
  const { type, localId } = detail
  await booted
  return publishUi.open({ type, localId })
}))
addEventListener('cicatavern:workshop', event => workshopUi.open({ type: event.detail.type }))
// How many of each there are (workshop.js setDot): the same numbers as on the window's own tabs and 小喇叭.
const workshopDot = { updates: 0, follow: 0, notices: 0, creator: 0 }
function showWorkshopDot() {
  // The button's title says why its dot is on (and its name, for the ear).
  const why = [
    workshopDot.updates ? t`${workshopDot.updates} 个有更新` : '',
    workshopDot.follow ? t`关注的作者有新作` : '',
    workshopDot.notices ? t`有未读通知` : '',
    workshopDot.creator ? t`有新的等级或成就` : '',
    workshopDot.proposals ? t`有更新提交等你处理` : '',
  ].filter(Boolean)
  const button = $('workshop-open')
  button.classList.toggle('has-dot', why.length > 0)
  button.title = why.length ? t`工坊：${why.join(t`、`)}` : t`别人分享的角色卡、插件和内容包：浏览、安装、更新，也能发布自己的`
  if (why.length) button.setAttribute('aria-label', t`创意工坊：${why.join(t`、`)}`)
  else button.removeAttribute('aria-label')
}
const workshopUi = initWorkshop({
  api, el, toast, guard,
  // The trust of what it installed (render.js regexTrust): taken back when one is named malicious.
  trust: regexTrust,
  // A dot on 创意工坊, by what lights it: 'updates' (something installed has a newer version), 'follow' (关注的作者有新作,
  // plans/19 十.1), 'creator' (a level or achievement of mine not yet seen, plans/19 第十三节 5), 'notices' (unread, as
  // last read with the window open: nothing asked to know it otherwise).
  onDot: (count, kind) => {
    workshopDot[kind] = count
    showWorkshopDot()
  },
  saveFile: (name, text, message) => saveFile(name, text, message),
  // Something being installed or updated while the workshop is closed: how far it is, after its name in the pane.
  onAssetTask: assetTaskEnded,
  onDownloads: ({ active, words, share }) => {
    const name = $('workshop-open').querySelector('span')
    if (active) Object.assign(name.dataset, { task: words, share: share === null ? '…' : `${share}%` })
    else {
      delete name.dataset.task
      delete name.dataset.share
    }
  },
  publish: publishUi,
  openBin: () => openChanges({ bin: true }),
  sayDeleted: said => sayDeleted(said),
  // 选文件更新 put a new version over a card: its picture is read again, an open 修改角色卡 of the old one shut.
  onReplaced: (type, id) => {
    if (type !== 'card') return
    avatarVersions.set(id, Date.now())
    ui.cardDetails.delete(id)
    if (cardReplaced(id)) toast(t`开着的「修改角色卡」关上了，再打开就是新的内容`)
  },
  // What the player could publish (工坊 → 发布): their cards and plugins, and their own content packs. What came from the
  // workshop is not theirs to publish (a card installed from it, a plugin from it); workshop.js leaves those out too.
  // `all`: those from the workshop too (共同更新: a contributor's changed copy of an item they installed).
  async localLists({ all = false } = {}) {
    // Asked before the start's first read of the cards (发布 tapped at once, a slow device): read here, or no card is offered.
    if (!ui.cardsRead) await refreshCards().catch(() => {})
    const [presets, books, regexSets, styles, themes] = await Promise.all([
      api('/api/presets').catch(() => []),
      api('/api/worldbooks').catch(() => []),
      api('/api/regex').then(r => r.sets ?? []).catch(() => []),
      api('/api/styles').then(r => r.items ?? []).catch(() => []),
      api('/api/themes').catch(() => []),
    ])
    const fromWorkshop = all ? new Set() : new Set([...ui.workshopCards.keys(), ...ui.workshopSame.keys()])
    return {
      card: ui.cards.filter(card => card.id !== DIRECT_CARD && !fromWorkshop.has(card.id)).map(card => ({ id: card.id, name: card.name, picture: card.hasAvatar ? `/api/cards/${card.id}/avatar` : '' })),
      plugin: pluginsList().filter(plugin => all || plugin.from !== 'workshop').map(plugin => ({ id: plugin.id, name: plugin.name })),
      preset: presets.map(p => ({ id: p.id, name: p.name })),
      worldbook: books.map(b => ({ id: b.id, name: b.name })),
      regex: regexSets.map(s => ({ id: s.id, name: s.name })),
      theme: themes.map(one => ({ id: one.id, name: one.name })),
      style: styles.filter(s => (s.text ?? '').trim()).map(s => ({ id: s.id, name: s.name || t`文风` })),
    }
  },
  // Cards from the workshop: a mark in the list (a newer version, 下架) and 在工坊里查看 in their ⋯.
  onListed(items, same) {
    const before = JSON.stringify([...ui.workshopCards, ...ui.workshopSame])
    ui.workshopCards = new Map(items.filter(item => item.type === 'card').map(item => [item.localId, { id: item.id, status: item.status, revoked: item.revoked?.reason ?? null }]))
    ui.workshopSame = new Map(same.map(match => [match.cardId, match]))
    if (JSON.stringify([...ui.workshopCards, ...ui.workshopSame]) !== before) renderCards()
  },
  async onInstalled(types) {
    if (types.includes('card')) await refreshCards()
    if (types.includes('theme')) await themeUi.refreshThemes().catch(() => {})
    if (types.includes('worldbook')) ui.books = await api('/api/worldbooks').catch(() => ui.books)
    if ($('preset-dialog').open && types.includes('preset')) presetsUi.open()
    if ($('book-dialog').open && types.includes('worldbook')) openBookManager()
    if ($('regex-dialog').open && types.includes('regex')) regexUi.open()
    if ($('persona-dialog').open && types.includes('style')) openPersonas('style')
    // A plugin switched or trusted in 已安装 (or installed): its scripts, buttons and panel follow, and its window if open.
    if (types.includes('plugin')) {
      await api('/api/global-scripts').then(globalScriptsChanged).catch(() => {})
      if (document.querySelector('.plugins-dialog')?.open) await loadPlugins().then(plugins => plugins.open()).catch(() => {})
    }
  },
})

const forgeJobs = initForgeWatch({ api, el, dialog: $('forge-dialog'), openAt: id => forgeUi.open(id) })
const forgeUi = deferredEditor('/forge.js', ({ initForge }) => initForge({
  jobs: forgeJobs,
  api,
  el,
  toast,
  saveDownload: phoneDownload(),
  exportPack: card => openCardPack(card),
  guard,
  openProviders: () => providersUi.open(),
  openToolPrompts: group => openToolPrompts(group),
  pickDraw: drawChoice.pick,
  async onCardSaved(id) {
    avatarVersions.set(id, Date.now())
    ui.cardDetails.delete(id)
    await refreshCards()
    await selectCard(id)
  },
  async startChatWith(id) {
    await refreshCards()
    await selectCard(id)
    if (ui.cardId === id && !navigation.pending) await newChat()
  },
  makeVisualNovel,
  // 门面 → 备齐门面图: 立绘, 表情 and the plan's places drawn for the saved card; what the bar and the cover show is read again.
  prepareArt: async (id, places, options) => {
    const drawn = await vnUi.prepareArt(id, places, options)
    cardArt.forget()
    if (ui.chat?.cardId === id) renderChat()
    return drawn
  },
  openTrial: (cardId, options) => openTrial(cardId, options),
}))

const providersUi = initProviders({
  getChoices: () => ui.models,
  api,
  el,
  toast,
  guard,
  saveFile,
  async onChanged() {
    await loadModels(true)
    if ($('settings-dialog').open) {
      ui.settings = await api('/api/settings')
      const { providers } = await api('/api/providers').catch(() => ({ providers: null }))
      if (providers) settingsProviders.splice(0, Infinity, ...providers)
      settingsMenu?.refresh()
    }
    checkAuth()
  },
})

// What the messages on screen were drawn with, by preset: two changes in a row, and the second finds the preset still being read.
const presetLooks = new Map()
/** A preset changed: read again, and the open chat follows it. */
function presetEdited(id) {
  // What a message may show of it: all but what only goes to the model.
  const look = () => {
    const detail = ui.presetDetails.get(id)
    return detail ? JSON.stringify({ ...detail, prompts: 0, enabled: 0, quick: 0, uses: 0, params: 0, effort: 0 }) : ''
  }
  const was = look()
  if (was) presetLooks.set(id, was)
  ui.presetDetails.delete(id)
  // Its scripts switched on or off, or read in: the chat's script bar and frames follow.
  if (ui.chat?.presetId === id) loadPresetDetail(id).then(() => {
    renderQuickButton()
    showScriptButtons(ui.chat)
    // Its 选项的标签名或类名: the latest reply's choice buttons follow (only that reply is drawn again, and with it its
    // frames: a script in one that switched an entry goes on).
    if (look() !== presetLooks.get(id)) {
      presetLooks.set(id, look())
      renderChat()
    }
    // Its 努力程度: what the top bar's 思考：默认 comes to.
    renderThinkingSelect()
  })
}
const presetsUi = initPresets({
  api, el, toast, guard, saveFile,
  openTalk: talkUi.open,
  getChat: () => ui.chat,
  // 这张卡的新对话用哪个预设: the open chat's card, else the one chosen in the list (never 直连对话's hidden card).
  getCard: () => {
    const card = (ui.cards ?? []).find(c => c.id === (ui.chat?.cardId ?? ui.cardId))
    return card && card.id !== DIRECT_CARD ? { id: card.id, name: card.name } : null
  },
  isGenerating: () => ui.generating,
  onChatChanged: chat => {
    ui.presetDetails.clear()
    setChat(chat)
  },
  onPresetEdited: id => {
    presetEdited(id)
    if (ui.chat?.presetId === id) cardScriptsUi?.refreshPresets?.().catch(() => {})
  },
  onDeleted: said => sayDeleted(said),
  // 脚本权限 of a preset: what its scripts may do, as asked once per preset.
  openScriptPermissions: preset => cardPermissions.open({ id: `preset:${preset.id}`, name: preset.name, preset: true }),
  // The built-in preset's 状态栏 option shows at once.
  onBasicChanged: settings => {
    ui.settings = settings
    renderChat()
  },
  // 打开显示思考 (a preset that wants the thinking shown): the settings as saved, the thinking shown at once.
  onSettingsSaved: settings => {
    ui.settings = settings
    renderChat()
  },
})

const booksUi = initBooks({
  api, el, toast, guard, saveFile,
  openTalk: talkUi.open,
  getChat: () => ui.chat,
  getCards: () => ui.cards,
  getScanDepth: () => ui.settings?.scanDepth ?? 4,
  isGenerating: () => ui.generating,
  onChatChanged: chat => setChat(chat),
  onChanged: guard(options => booksChanged(options)),
  onDeleted: said => sayDeleted(said),
})
/** Lorebooks changed: the counts under 设置 → 挂载的世界书 and in the card list follow. `mounts`: those whose cards changed. */
async function booksChanged({ mounts = [] } = {}) {
  const ticked = new Set(tickedBooks())
  ;[ui.books] = await Promise.all([api('/api/worldbooks'), refreshCards()])
  if (!$('settings-dialog').open) return
  const card = ui.cards.find(c => c.id === ui.cardId)
  // A book whose cards were ticked in its own page, or that a script put on this card or took off, is ticked here as the
  // card has it now.
  const now = card?.worldbookIds ?? []
  for (const id of [...mounts, ...mountsDrawn.filter(id => !now.includes(id)), ...now.filter(id => !mountsDrawn.includes(id))]) {
    if (now.includes(id)) ticked.add(id)
    else ticked.delete(id)
  }
  renderBookOptions(card, ticked)
  settingsMenu?.refresh()
}

// 修改角色卡 (the card list's ⋯): the card's fields, its picture and its own book, and 对话修改.
const cardEditUi = deferredEditor('/card-edit.js', ({ initCardEdit }) => initCardEdit({
  api, el, toast, guard, saveFile, saveDownload: phoneDownload(),
  openPlots: card => managePlots(card.id),
  openCheck: id => openCardCheck(id),
  pickDraw: drawChoice.pick,
  getChat: () => ui.chat,
  isGenerating: () => ui.generating,
  openProviders: () => providersUi.open(),
  onChatChanged: chat => setChat(chat),
  // The entries window on the card's own book (its first entry may just have been made).
  async openBook(id) {
    ;[ui.books] = await Promise.all([api('/api/worldbooks'), refreshCards()])
    const card = ui.cards.find(c => c.id === id)
    await booksUi.open({ card, books: ui.books, mounted: card?.worldbookIds ?? [], select: `card-${id}` })
  },
  // The list, the card's details under it and its picture follow an edit.
  async onCardChanged(id, { avatar = false } = {}) {
    if (avatar) avatarVersions.set(id, Date.now())
    ui.cardDetails.delete(id)
    await refreshCards()
    if (ui.cardId !== id) return
    await loadCardDetail(id)
    showCardInfo(ui.cardDetails.get(id))
    // A picture put in with it (the map's, 编辑地图) is read again too: the bar is drawn anew once it is known.
    cardArt.forget()
    if (ui.chat?.cardId === id) renderChat()
  },
}), cardId => cardId)

function cardReplaced(id) {
  if (pendingEditor?.cardId === id) pendingEditor.cancel()
  return cardEditUi.current()?.cardReplaced(id) ?? false
}

// 检查这张卡 (the card list's ⋯, 修改角色卡): what is wrong with a card and what could be better, fixed one by one.
// Loaded when asked for: a page already open from before an update goes on working without this file.
let cardCheckUi = null
const openCardCheck = guard(async id => {
  const { initCardCheck } = await import('/card-check.js')
  cardCheckUi = cardCheckUi ?? initCardCheck({
    api, el, toast, guard,
    getChat: () => ui.chat,
    isGenerating: () => ui.generating,
    openProviders: () => providersUi.open(),
    openToolPrompts: group => openToolPrompts(group),
    openTalk: (cardId, say) => cardEditUi.open(cardId, { say }),
    openStatus: cardId => cardEditUi.open(cardId, { status: true }),
    openTrial: cardId => openTrial(cardId),
    onChatChanged: chat => setChat(chat),
    async onCardChanged(cardId) {
      ui.cardDetails.delete(cardId)
      await refreshCards()
      if (ui.cardId !== cardId) return
      await loadCardDetail(cardId)
      showCardInfo(ui.cardDetails.get(cardId))
      cardArt.forget()
      if (ui.chat?.cardId === cardId) renderChat()
    },
  })
  await cardCheckUi.open(id)
})

// 试玩体检 (the card list's ⋯): a few rounds of the card, played and read. Loaded when asked for, as above.
let trialUi = null
const openTrial = guard(async (id, options) => {
  const { initTrial } = await import('/trial.js')
  trialUi = trialUi ?? (initTrial({ api, el, toast, guard, copyText, openProviders: () => providersUi.open(), openEdit: cardId => cardEditUi.open(cardId), openCheck: cardId => openCardCheck(cardId) }))
  await trialUi.open(id, options)
})

// ─── Quick switches: preset entries pinned in the preset editor ─────────

function quickEntries() {
  const detail = ui.presetDetails.get(ui.chat?.presetId)
  return (detail?.quick ?? []).map(id => detail.prompts?.find(p => p.id === id)).filter(Boolean)
}

// The built-in presets (基础预设, 视觉小说预设): options of their own instead of entries.
const usesBasic = chat => isBuiltinPreset(chat?.presetId)
// The name of the chat's preset as it is now (改名 since the chat took it), else the one the chat was started with.
const presetNameIn = chat => ui.presetDetails.get(chat?.presetId)?.name || chat?.presetName || ''
// The chat is told with a built-in preset or a 预设快照 of one: the same options, kept apart.
const usesOwnPreset = chat => Boolean(builtinBase(chat?.presetId))
/** That preset's options: the settings', or the 快照's own (its detail, loaded with the chat). */
const ownOptionsOf = presetId => (isBuiltinCopy(presetId) ? cleanBuiltinOptions(builtinBase(presetId), ui.presetDetails.get(presetId)?.options) : builtinOptions(ui.settings, presetId))

// 联网: the provider searches the web for this chat's turns when the model asks, as SillyTavern's
// 「Enable web search」 does. Only models whose provider has a search of its own (providers.mjs webSearchKind).
const SEARCH_BY = {
  get anthropic() { return t`Anthropic 的网页搜索，每次搜索另收费` },
  get openai() { return t`OpenAI 的网页搜索，每次搜索另收费` },
  get openrouter() { return t`OpenRouter 的联网插件，每轮约另收 0.02 美元` },
}

const searchKindOf = chat => (chat ? ui.models.find(m => m.id === (chat.model || ui.defaultModel))?.search ?? null : null)

function renderSearchButton() {
  renderHelpButton()
  chatPictures.render()
  showPlanNote($('plan-note'), el, Boolean(ui.chat || canDirect()) && blindModel()?.model.plan === true)
  const button = $('search-toggle')
  const chat = ui.chat
  button.hidden = !chat
  if (!chat) return
  const kind = searchKindOf(chat)
  const on = Boolean(chat.webSearch && kind)
  button.setAttribute('aria-pressed', String(on))
  button.classList.toggle('unavailable', !kind)
  button.disabled = ui.generating
  button.title = !kind
    ? t`联网搜索：这个模型用不了（Anthropic 接口的 Claude、OpenAI Responses 接口和 OpenRouter 的模型可以）`
    : on
      ? t`联网搜索已打开：需要现实世界的信息时，模型会先搜网页（${SEARCH_BY[kind]}）。点一下关掉`
      : t`联网搜索：打开后，需要现实世界的信息时模型会先搜网页（${SEARCH_BY[kind]}）`
}

// 聊天发图 (web/chat-pictures.js).
const chatPictures = initChatPictures({
  el,
  toast,
  guard,
  getChat: () => ui.chat,
  canWrite: () => (ui.chat ? !ui.chat.book && !ui.chat.noticeEdited : canDirect()),
  isBusy: () => ui.generating,
  isBlind: () => blindModel()?.blind === true,
  sayBlind: () => sayBlindModel(),
  onSwitch: guard(async (nodeId, file, off) => {
    const chatId = ui.chat.id
    const back = rememberPlace()
    const view = await api(`/api/chats/${chatId}/messages/${nodeId}/pictures/${file}`, { method: 'PUT', body: { off } })
    if (!stillOpen(chatId)) return
    setChat(view)
    back()
    toast(off ? t`以后不发给模型了。下一轮会重新写一次缓存` : t`会重新发给模型。下一轮会重新写一次缓存`)
  }),
})

/** The chat's model: { model, blind } (known not to look at pictures; a subscription's are given text only), or null. */
function blindModel() {
  const id = ui.chat?.model || ui.defaultModel
  const model = ui.models.find(one => one.id === id)
  return model ? { model, blind: model.pictures === false || !model.provider } : null
}

function sayBlindModel() {
  const { model } = blindModel()
  if (!model.provider) return toast(t`订阅模型暂时看不了图片，换成供应商的模型就能发图。`, 8000)
  toast(t`「${model.label}」看不了图片，换一个能看图的模型再发。它其实能看图的话，在模型供应商的「哪些模型能看图」里改。`, 10000, { action: { text: t`模型供应商`, run: () => providersUi.open(model.provider) } })
}

const toggleSearch = guard(async () => {
  const chat = ui.chat
  const kind = searchKindOf(chat)
  if (!chat || ui.generating) return
  if (!kind) return toast(t`这个模型用不了联网搜索：Anthropic 接口的 Claude、OpenAI Responses 接口和 OpenRouter 的模型可以。`)
  // A search goes out from the provider: what a file says may go along with it.
  if (!chat.webSearch && chat.cardId === DIRECT_CARD && (await toolsUi?.catch(() => null))?.folders().length
    && !confirm(t`这段对话能用文件。联网搜索的词由供应商直接发出去，文件里的内容可能跟着出去，这一步拦不住。还是要打开联网搜索？`)) return
  const view = await api(`/api/chats/${chat.id}`, { method: 'PUT', body: { webSearch: !chat.webSearch } })
  if (ui.chat?.id !== chat.id) return
  ui.chat = { ...ui.chat, webSearch: view.webSearch, updatedAt: view.updatedAt }
  viewOrder.touch()
  renderSearchButton()
  toast(view.webSearch ? t`这个对话打开了联网搜索：${SEARCH_BY[kind]}。开关之后的第一轮会重新写一次缓存。` : t`这个对话关掉了联网搜索。`)
})

// 应用帮助 (直连对话): the assistant answers questions about CicaTavern from its help docs and, when they do not say,
// its source (server/help.mjs). On unless the chat turns it off.
function renderHelpButton() {
  renderToolsButton()
  const button = $('help-toggle')
  const chat = ui.chat
  button.hidden = chat?.cardId !== DIRECT_CARD
  if (button.hidden) return
  const on = chat.appHelp !== false
  button.setAttribute('aria-pressed', String(on))
  button.disabled = ui.generating
  button.title = on
    ? t`应用帮助已打开：问到 CicaTavern 怎么用、某个功能在哪、某个报错什么意思时，助手会先查帮助资料，资料没写到再看源码。点一下关掉`
    : t`应用帮助：打开后，问到 CicaTavern 本身的问题时，助手会查帮助资料和源码来回答`
}

const toggleHelp = guard(async () => {
  const chat = ui.chat
  if (chat?.cardId !== DIRECT_CARD || ui.generating) return
  const view = await api(`/api/chats/${chat.id}`, { method: 'PUT', body: { appHelp: chat.appHelp === false } })
  if (ui.chat?.id !== chat.id) return
  ui.chat = { ...ui.chat, appHelp: view.appHelp, updatedAt: view.updatedAt }
  viewOrder.touch()
  renderHelpButton()
  toast(view.appHelp ? t`这个对话打开了应用帮助。开关之后的第一轮会重新写一次缓存。` : t`这个对话关掉了应用帮助，助手不再查 CicaTavern 的资料和源码。`)
})

// 直连对话's file tools (web/tools.js, loaded the first time a 直连对话 is open): the panel and what waits for a yes.
let toolsUi = null
function loadTools() {
  if (!ui.features?.files) return null
  toolsUi = toolsUi ?? import('/tools.js').then(module => module.initTools({
    api, el, guard, toast,
    getChat: () => (ui.chat?.cardId === DIRECT_CARD ? ui.chat : null),
    canUse: chat => String(chat?.model || ui.settings?.model || '').includes('/'),
    undo: undoFiles,
    onChange: () => renderToolsButton(),
    setSearchOff: () => {
      if (ui.chat) ui.chat = { ...ui.chat, webSearch: false }
      renderSearchButton()
    },
  })).catch(() => {
    toolsUi = null
    throw new Error(t`文件工具要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`)
  })
  return toolsUi
}

function renderToolsButton() {
  const button = $('tools-open')
  const chat = ui.chat?.cardId === DIRECT_CARD ? ui.chat : null
  button.hidden = !chat || !ui.features?.files
  if (button.hidden) return void toolsUi?.then(tools => tools.sync(null)).catch(() => {})
  loadTools().then(tools => {
    tools.sync(chat)
    const folders = tools.folders()
    button.setAttribute('aria-pressed', String(folders.length > 0))
    button.title = folders.length
      ? t`文件工具：这段对话能用 ${folders.map(folder => (folder.id === 'workspace' ? t`工作文件夹` : folder.label)).join(t`、`)}`
      : t`文件工具：让助手读写你指定的文件夹（Beta）`
  }).catch(() => {})
}
const openTools = guard(async () => (await loadTools())?.open())

/** 撤销 what a turn changed on disk; files changed since are named first. */
const undoFiles = guard(async run => {
  const chat = ui.chat
  if (!chat) return
  const ask = force => api(`/api/chats/${chat.id}/tools/undo`, { method: 'POST', body: { run, force } })
  let done = await ask(false)
  if (done.changed.length) {
    if (!confirm(t`这些文件后来又被改过：\n${done.changed.join('\n')}\n\n还是改回这一轮之前的样子？现在的内容会在应用里留一份。`)) return
    done = await ask(true)
  }
  if (done.chat && ui.chat?.id === chat.id) setChat(done.chat)
  if (done.failed.length) toast(t`有的没能改回去（文件被占用、移走了，或者原来的位置变了）：${done.failed.join(t`、`)}`, 9000)
  else toast(done.undone.length ? t`已改回：${done.undone.join(t`、`)}` : t`文件已经是之前的样子`)
})

/** One thing the assistant did with a tool, as the page says it. */
function stepText({ name, args = {}, summary }) {
  const path = summary?.path ?? args.path ?? ''
  const lines = args.from || args.to ? t`（${args.from || 1}–${args.to || '…'} 行）` : ''
  if (name === 'list_files') return args.find ? t`找文件「${args.find}」` : path ? t`看文件夹 ${path}` : t`看有哪些文件夹`
  if (name === 'search_files') return path ? t`在 ${path} 里搜「${args.query ?? ''}」` : t`搜「${args.query ?? ''}」`
  if (name === 'read_file') return t`读 ${path}${lines}`
  if (name === 'write_file') return summary?.op === 'create' ? t`新建 ${path}` : t`写 ${path}`
  if (name === 'edit_file') return t`改 ${path}`
  if (name === 'move_file') return t`移动 ${path} → ${summary?.to ?? args.to ?? ''}`
  if (name === 'delete_file') return t`删除 ${path}`
  return name
}

/** What the assistant did with tools before a reply; `run`: the turn changed files, which can be taken back. */
function stepList(steps, { live = false, run = null, undone = false } = {}) {
  const changed = new Set(steps.filter(step => step.ok && step.summary && step.summary.op !== 'read').map(step => step.summary.path)).size
  const row = step => {
    const counts = step.ok && step.summary?.added !== undefined ? ` +${step.summary.added} −${step.summary.removed}` : ''
    const end = step.running ? '' : step.summary?.refused ? t`你没同意` : step.ok ? '' : t`没做成`
    const line = [el('span', { text: `${stepText(step)}${counts}` }), end ? el('span', { class: 'tool-end', text: end }) : null].filter(Boolean)
    const more = [step.said ? el('p', { text: step.said }) : null, step.kept ? el('pre', { text: step.kept }) : null].filter(Boolean)
    return el('li', { class: step.running ? 'running' : step.ok ? '' : 'failed' }, more.length ? [el('details', {}, [el('summary', {}, line), ...more])] : line)
  }
  return el('div', { class: 'tool-steps' }, [
    live ? el('ol', {}, steps.map(row)) : el('details', { class: 'tool-all' }, [
      el('summary', { text: changed ? t`用了 ${steps.length} 次工具 · 改了 ${changed} 个文件` : t`用了 ${steps.length} 次工具` }),
      el('ol', {}, steps.map(row)),
    ]),
    run && !live ? (undone ? el('span', { class: 'muted small', text: t`文件改动已撤销` }) : el('button', { type: 'button', class: 'btn small ghost tool-undo', text: t`撤销这一轮的文件改动`, title: t`把这一轮改过的文件改回去，删掉的放回来；后来又改过的会先问你`, ...busyOff(), onclick: () => undoFiles(run) })) : null,
  ].filter(Boolean))
}

/** 应用帮助: one lookup the assistant made, as the page says it. */
function lookupText({ op, target }) {
  if (op === 'search_help') return t`搜帮助资料：${target}`
  if (op === 'read_help') return t`读帮助资料：${target}`
  if (op === 'list') return t`看源码目录：${target || '/'}`
  if (op === 'search') return t`搜源码：${target}`
  if (op === 'read') return t`读源码：${target}`
  return t`查资料`
}

function lookupList(lookups) {
  return el('details', { class: 'search-sources' }, [
    el('summary', { text: t`查了 ${lookups.length} 次资料` }),
    el('ol', {}, lookups.map(item => el('li', { text: lookupText(item) }))),
  ])
}

// 语音输入 (web/dictation.js, loaded on the first press): what is said goes into the box, never sent by itself.
let dictation = null

/** The microphone beside the box: with a chat open, unless 语音输入 is set to 不用. */
function renderDictateButton() {
  $('dictate').hidden = !ui.chat || mediaUi.settings()?.sttSource === 'off'
}

const pressDictate = guard(async () => {
  if (!dictation) {
    const { createDictation } = await import('/dictation.js').catch(() => {
      throw Object.assign(new Error(t`语音输入要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
    })
    dictation = dictation ?? createDictation({
      el, toast,
      input: $('input'),
      button: $('dictate'),
      composer: $('composer'),
      settings: () => mediaUi.settings(),
      names: () => [ui.chat?.names?.char, ui.chat?.names?.user].filter(Boolean),
      openSettings: section => mediaUi.openSettings(section),
    })
  }
  dictation.press()
})

/** What a reply searched for and the pages it drew on, folded under it. */
function searchSources(search) {
  const host = url => {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      return ''
    }
  }
  const sources = (search.sources ?? []).filter(source => /^https?:\/\//i.test(source.url))
  const label = sources.length ? t`联网搜索 · ${sources.length} 个来源` : t`联网搜索了 ${search.count || 1} 次`
  return el('details', { class: 'search-sources' }, [
    el('summary', { text: label }),
    search.queries?.length ? el('p', { class: 'asked', text: t`搜了：${search.queries.join(t`；`)}` }) : null,
    sources.length
      ? el('ol', {}, sources.map(source => el('li', {}, [
          el('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer', text: source.title || host(source.url) || source.url }),
          source.title ? el('span', { class: 'host', text: host(source.url) }) : null,
        ])))
      : null,
  ])
}

function renderQuickButton() {
  const button = $('quick-open')
  button.hidden = !ui.chat || !(usesOwnPreset(ui.chat) || quickEntries().length)
  button.disabled = ui.generating
}

/** With the built-in preset the quick switches are its options. */
function openBasicQuick() {
  const presetId = ui.chat.presetId
  const fields = fieldsOf(presetId)
  const saved = ownOptionsOf(presetId)
  const changed = new Map()
  const fieldOf = key => fields.find(f => f.key === key || f.keys?.includes(key))
  const rebuilds = () => [...changed.keys()].some(key => fieldOf(key)?.prompt !== false && !fieldOf(key)?.perTurn)
  const update = () => {
    $('quick-apply').disabled = !changed.size
    $('quick-hint').textContent = !changed.size
      ? isBuiltinCopy(presetId) ? t`预设「${presetNameIn(ui.chat)}」的选项，改动只存进这份快照，对这个对话和其他用它的对话生效。` : presetId === VN_ID ? t`视觉小说预设的选项，改动对这个对话和之后的新对话都生效。` : t`基础预设的选项，改动对这个对话和之后的新对话都生效。`
      : rebuilds()
        ? t`应用后会重建这个对话的固定前缀，下一轮重写一次缓存。`
        : [...changed.keys()].some(key => fieldOf(key)?.perTurn)
          ? t`下一轮起生效，不用重建固定前缀。`
          : t`只影响显示，应用后马上生效。`
  }
  const pick = (key, value) => {
    if (value === saved[key]) changed.delete(key)
    else changed.set(key, value)
    update()
  }
  $('quick-list').replaceChildren(...fields.map(field => el('li', {}, basicField(el, field, field.kind === 'range' ? saved : saved[field.key], { onPick: pick, compact: true }))))
  ui.quickChanges = changed
  ui.quickBasic = { saved, rebuilds, presetId }
  update()
  $('quick-dialog').showModal()
}

const applyBasicQuick = async () => {
  const { saved, rebuilds, presetId } = ui.quickBasic
  const rebuild = rebuilds()
  const options = { ...saved, ...Object.fromEntries(ui.quickChanges) }
  // A 预设快照 keeps its own options; a built-in preset's are in the settings.
  if (isBuiltinCopy(presetId)) ui.presetDetails.set(presetId, await api(`/api/presets/${presetId}`, { method: 'PUT', body: { options } }))
  else ui.settings = await api('/api/settings', { method: 'PUT', body: { [builtinKey(presetId)]: options } })
  if (rebuild) setChat(await api(`/api/chats/${ui.chat.id}/preset`, { method: 'POST', body: { presetId } }))
  else renderChat()
  $('quick-dialog').close()
  toast(rebuild ? t`已应用。下一轮会重写一次缓存。` : t`已应用。`)
}

/** Entries placed after the chat history are sent every turn; the rest live in the frozen prefix. */
const needsRebuild = (entries, ids) => ids.some(id => entries.find(p => p.id === id)?.placement !== 'turn')

function openQuick() {
  if (usesOwnPreset(ui.chat)) return openBasicQuick()
  ui.quickBasic = null
  const entries = quickEntries()
  const changed = new Map()
  const update = () => {
    $('quick-apply').disabled = !changed.size
    $('quick-hint').textContent = !changed.size
      ? t`在「预设」里点条目右边的「快捷」，可以把它放到这里。改动会存进预设，并用到这个对话。`
      : needsRebuild(entries, [...changed.keys()])
        ? t`应用后会重建这个对话的固定前缀，下一轮重写一次缓存。`
        : t`这些条目每轮单独发送，应用后下一轮就生效，不影响缓存。`
  }
  $('quick-list').replaceChildren(
    ...entries.map(p => {
      const box = el('input', { type: 'checkbox', class: 'switch', checked: p.enabled })
      const name = el('span', { text: p.name })
      box.addEventListener('change', () => {
        if (box.checked === p.enabled) changed.delete(p.id)
        else changed.set(p.id, box.checked)
        name.classList.toggle('changed', changed.has(p.id))
        update()
      })
      return el('li', {}, el('label', {}, [box, name]))
    }),
  )
  ui.quickChanges = changed
  update()
  $('quick-dialog').showModal()
}

const applyQuick = guard(async () => {
  const changed = ui.quickChanges
  if (!changed?.size || !ui.chat || ui.generating) return
  if (ui.quickBasic) return applyBasicQuick()
  const presetId = ui.chat.presetId
  const rebuild = needsRebuild(quickEntries(), [...changed.keys()])
  await api(`/api/presets/${presetId}`, { method: 'PUT', body: { prompts: [...changed].map(([id, enabled]) => ({ id, enabled })) } })
  ui.presetDetails.delete(presetId)
  cardScriptsUi?.refreshPresets?.().catch(() => {})
  if (rebuild) setChat(await api(`/api/chats/${ui.chat.id}/preset`, { method: 'POST', body: {} }))
  await loadPresetDetail(presetId)
  renderQuickButton()
  $('quick-dialog').close()
  toast(rebuild ? t`已应用。下一轮会重写一次缓存。` : t`已应用，下一轮生效。`)
})

// ─── Small interactions ─────────────────────────────────────────────────
/** The composer grows with its text, up to its max height. */
function fitInput() {
  const input = $('input')
  slashList.sync()
  input.style.height = 'auto'
  // Hidden (the visual novel's text box in its place) it measures 0: one line until it shows again.
  if (!input.getClientRects().length) return
  input.style.height = `${Math.min(input.scrollHeight, (window.innerHeight / pageZoom()) * 0.4)}px`
}

function closeDrawers() {
  // On a desktop neither drawer is open. Avoid asking for computed styles
  // just after inserting the whole conversation and the variables panel.
  const app = $('app')
  if (!app.classList.contains('show-left') && !app.classList.contains('show-right')) return
  app.classList.remove('show-left', 'show-right')
  showPanes()
}

/**
 * The side panes. Where a pane has a column of its own it folds away and stays folded on this device (index.html
 * reads that before the first paint); where it is a drawer it opens over the page. style.css decides which at
 * each width, so it is read from there: a drawer is position: fixed.
 */
const PANES = ['left', 'right']
const isDrawer = side => getComputedStyle($(side)).position === 'fixed'
const paneFolded = side => document.documentElement.hasAttribute(`data-fold-${side}`)

function showPanes() {
  const app = document.querySelector('.app')
  $('plugin-panels-open').setAttribute('aria-expanded', String(isDrawer('right') && app.classList.contains('show-right') && $('right').hasAttribute('data-panels-only')))
  for (const side of PANES) $(`toggle-${side}`).setAttribute('aria-expanded', String(isDrawer(side) ? app.classList.contains(`show-${side}`) : !paneFolded(side)))
}

/** A drawer that is away takes another shape at once: it comes in from the edge of the new one. */
function pose(side, change) {
  const pane = $(side)
  pane.style.transition = 'none'
  change()
  void pane.offsetWidth
  pane.style.transition = ''
}

/**
 * The plugins' panels where the right column is a drawer: the same column with nothing but them in it (a sheet from the
 * bottom on a phone, style.css), so their frames stay where they are and are not loaded again.
 */
function openPanelsDrawer() {
  if (!isDrawer('right')) return false
  const app = $('app')
  const only = $('right').hasAttribute('data-panels-only')
  if (!only || !app.classList.contains('show-right')) {
    app.classList.remove('show-left', 'show-right')
    pose('right', () => $('right').setAttribute('data-panels-only', ''))
    app.classList.add('show-right')
  }
  showPanes()
  return true
}

function togglePane(side) {
  const app = document.querySelector('.app')
  if (isDrawer(side)) {
    if (!app.classList.contains(`show-${side}`) && side === 'right') pose('right', () => $('right').removeAttribute('data-panels-only'))
    app.classList.toggle(`show-${side}`)
  } else {
    const folded = !paneFolded(side)
    document.documentElement.toggleAttribute(`data-fold-${side}`, folded)
    try {
      localStorage.setItem(`fold-${side}`, folded ? '1' : '0')
    } catch {
      // Private windows: for this page only.
    }
  }
  // The arrow that had the keyboard is going away with its pane.
  if ($(side).contains(document.activeElement)) $(`toggle-${side}`).focus({ preventScroll: true })
  showPanes()
}

/**
 * 拖动调宽度: a strip on the inner edge of each docked side pane. Dragged, the pane follows (between its limits, and
 * leaving the story at least STAGE_MIN wide); the width is kept on this device (index.html sets it before the first
 * paint). A double click, or Home, gives the usual width back; the arrow keys move it a step. Drawers have none.
 */
const PANE_LIMITS = { left: [200, 480], right: [240, 640] }
const STAGE_MIN = 420
const paneSet = side => `--${side}-set`

function setPaneWidth(side, width) {
  const root = document.documentElement
  if (width == null) root.style.removeProperty(paneSet(side))
  else root.style.setProperty(paneSet(side), `${Math.round(width)}px`)
  try {
    if (width == null) localStorage.removeItem(`pane-width-${side}`)
    else localStorage.setItem(`pane-width-${side}`, String(Math.round(width)))
  } catch {
    // Private windows: for this page only.
  }
}

function initPaneResize() {
  const app = $('app')
  for (const side of PANES) {
    const pane = $(side)
    const strip = el('div', { class: `pane-resize ${side}`, role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': side === 'left' ? t`拖动调整左栏宽度` : t`拖动调整右栏宽度`, title: t`拖动调整宽度，双击恢复默认` })
    // CSS pixels per screen pixel (the page may be zoomed), and how wide the pane may be with the story still readable.
    const scale = () => strip.getBoundingClientRect().width / strip.offsetWidth || 1
    const bounds = () => {
      const [min, max] = PANE_LIMITS[side]
      const other = PANES.find(item => item !== side)
      const otherWidth = paneFolded(other) || isDrawer(other) ? 0 : $(other).offsetWidth
      return [min, Math.max(min, Math.min(max, app.offsetWidth - otherWidth - STAGE_MIN))]
    }
    const clamp = width => {
      const [min, max] = bounds()
      return Math.min(max, Math.max(min, width))
    }
    strip.addEventListener('pointerdown', event => {
      if (event.button !== 0) return
      event.preventDefault()
      strip.setPointerCapture(event.pointerId)
      const startX = event.clientX
      const startWidth = pane.offsetWidth
      const ratio = scale()
      strip.classList.add('dragging')
      document.body.classList.add('pane-resizing')
      const move = moved => {
        const delta = (moved.clientX - startX) / ratio
        setPaneWidth(side, clamp(startWidth + (side === 'left' ? delta : -delta)))
      }
      const end = () => {
        strip.classList.remove('dragging')
        document.body.classList.remove('pane-resizing')
        strip.removeEventListener('pointermove', move)
      }
      strip.addEventListener('pointermove', move)
      strip.addEventListener('pointerup', end, { once: true })
      strip.addEventListener('pointercancel', end, { once: true })
    })
    strip.addEventListener('dblclick', () => setPaneWidth(side, null))
    strip.addEventListener('keydown', event => {
      const step = event.shiftKey ? 48 : 16
      const grow = { ArrowRight: side === 'left' ? step : -step, ArrowLeft: side === 'left' ? -step : step }[event.key]
      if (event.key === 'Home') setPaneWidth(side, null)
      else if (grow) setPaneWidth(side, clamp(pane.offsetWidth + grow))
      else return
      event.preventDefault()
    })
    app.append(strip)
  }
}

// ─── Boot ───────────────────────────────────────────────────────────────
/** The subscription's sign-in banner (hidden without one). */
async function checkAuth() {
  if (subscriptionPage) await subscriptionPage.checkAuth($('auth-banner'), api)
  else $('auth-banner').hidden = true
}

function bind() {
  // On a phone the full placeholder wraps under the one-line box: the short one there, as the width changes too.
  const narrow = matchMedia(zoomedQuery('(max-width: 560px), (orientation: landscape) and (max-height: 520px)'))
  const fullPlaceholder = $('input').placeholder
  fitPlaceholder = () => { $('input').placeholder = ui.chat?.book ? t`这是读小说的对话，只能读；想接着玩，照这部小说做一张卡` : canDirect() ? t`想问什么？` : narrow.matches ? t`写下行动、对白或发展` : fullPlaceholder }
  fitPlaceholder()
  narrow.addEventListener('change', fitPlaceholder)
  // Phones show a list dialog's list and its selected item one at a time (style.css .show-main).
  for (const layout of document.querySelectorAll('.preset-layout')) {
    // Capture phase: the provider list re-renders inside the item's own click
    // handler, after which the clicked item is no longer in the list.
    layout.addEventListener('click', event => {
      if (event.target.closest('.preset-list li, #provider-add, #regex-new') && !event.target.closest('.switch')) layout.classList.add('show-main')
    }, { capture: true })
    layout.querySelector('.preset-back')?.addEventListener('click', () => layout.classList.remove('show-main'))
    const dialog = layout.closest('dialog')
    dialog.addEventListener('close', () => layout.classList.remove('show-main'))
    // As in the settings windows: from an item, Esc or a click outside goes back to the list.
    const showingItem = () => layout.classList.contains('show-main') && matchMedia(zoomedQuery('(max-width: 780px)')).matches
    dialog.addEventListener('cancel', event => {
      if (!showingItem()) return
      event.preventDefault()
      layout.classList.remove('show-main')
    })
    dialog.addEventListener('click', event => {
      if (event.target !== dialog || !showingItem()) return
      const box = dialog.getBoundingClientRect()
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) layout.classList.remove('show-main')
    })
  }
  const cardSearch = searchBox(el, {
    placeholder: t`搜索角色卡：名字、标签、分组`,
    label: t`搜索角色卡`,
    onInput: value => {
      cardQuery = value
      renderCards()
    },
  })
  const favoritesButton = el('button', { type: 'button', class: 'fav-filter', title: t`只看收藏的角色卡`, 'aria-label': t`只看收藏的角色卡` })
  const showFavorites = () => {
    favoritesButton.setAttribute('aria-pressed', String(favoritesOnly))
    favoritesButton.textContent = favoritesOnly ? '★' : '☆'
  }
  favoritesButton.addEventListener('click', () => {
    favoritesOnly = !favoritesOnly
    try {
      localStorage.setItem(FAVORITES_KEY, favoritesOnly ? '1' : '0')
    } catch {
      // Private windows: for this page only.
    }
    showFavorites()
    renderCards()
  })
  showFavorites()
  $('card-list').before(el('div', { class: 'card-search-row' }, [cardSearch.box, favoritesButton]))
  const sortModes = { manual: t`手动排序`, name: t`按名字`, recent: t`最近访问`, size: t`按大小` }
  const sortLabel = el('span')
  const sort = el('button', { type: 'button', class: 'btn small card-sort', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, [
    el('span', { class: 'card-sort-icon', 'aria-hidden': 'true', html: '<svg viewBox="0 0 16 16"><path d="M2 4h12M2 8h8M2 12h4"/></svg>' }),
    sortLabel,
  ])
  function showCardSort() {
    sortLabel.textContent = sortModes[cardSort]
    sort.title = t`角色卡排序` + ' · ' + sortLabel.textContent
    sort.setAttribute('aria-label', sort.title)
  }
  function chooseSort(mode) {
    if (mode === 'size' && sizesUnsupported) return toast(t`当前后台不支持按大小排序，请更新并重启后台服务。`, 8000)
    sizeRequest++
    cardSort = mode
    try { localStorage.setItem(SORT_KEY, cardSort) } catch {}
    showCardSort()
    renderCards()
    $('card-list').scrollTop = 0
    if (cardSort === 'size') loadCardSizes()
    if (cardSort === 'recent' && activityStale) void refreshActivity()
  }
  sort.addEventListener('click', () => popMenu(sort, Object.entries(sortModes).map(([mode, label]) => ({
    label, current: cardSort === mode, onClick: () => chooseSort(mode),
  })), { sheet: true, title: t`角色卡排序` }))
  showCardSort()
  $('open-gallery').closest('.card-heading').append(sort)
  initCardDrag($('card-list'))
  listenForFrameHeights(frameBlocked)
  watchCallFrames()
  const storageFailedSeen = new Set()
  installFrameBridge({
    ...frameHandlers,
    gate: pluginGate,
    // A save of a card's or plugin's frames the server did not keep (compat.js saveFrameStorage: it stays for this visit):
    // said once an owner, and noted in 错误日志. The frame is not told.
    // `why`: 'retry' (not reached: tried again), 'refused' (past its limit by the server's count: its copy taken), 'lost'
    // (refused as it was: dropped, its copy taken). Said once per owner and reason.
    storageFailed: (card, why = 'retry') => {
      if (storageFailedSeen.has(`${why}:${card}`)) return
      storageFailedSeen.add(`${why}:${card}`)
      const name = storageOwnerName(card)
      const text = why === 'refused' ? t`「${name}」的界面这次存的内容超过了它的上限（另一个窗口或设备也在存），没有存上；界面里已换成应用里存的。`
        : why === 'lost' ? t`「${name}」的界面这次存的内容应用没有收下，没有存上；界面里已换成应用里存的。`
          : t`「${name}」的界面存的内容没能交给应用保存，正在重试；重试成功前关掉页面会丢。`
      toast(text, 8000)
      fetch('/api/diagnostics/page', { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ kind: t`卡的界面`, message: text }) }).catch(() => {})
    },
    // Its storage could not be read when its frame was made: the frame keeps nothing this time (the reviewer's 第 12 条).
    storageUnavailable: card => {
      if (storageFailedSeen.has(`read:${card}`)) return
      storageFailedSeen.add(`read:${card}`)
      const text = t`「${storageOwnerName(card)}」的界面存的内容这次没能读到，界面这次存不了东西；刷新页面再试。`
      toast(text, 8000)
      fetch('/api/diagnostics/page', { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ kind: t`卡的界面`, message: text }) }).catch(() => {})
    },
    toast: (_level, text) => toast(text),
    // `at`: 'end' or 'cursor' for CicaTavern.ui.input.set; else the whole box. → what the box holds then.
    input: (text, context, at) => {
      const { value, selectionStart: from, selectionEnd: to } = $('input')
      const whole = at === 'end' ? value + text : at === 'cursor' ? value.slice(0, from) + text + value.slice(to) : null
      putDraft(text, { context, value: whole, focus: false })
      if (at === 'cursor') $('input').setSelectionRange(from + text.length, from + text.length)
      return $('input').value
    },
    slash: runFrameSlash,
    send: frameSend,
    opening: async (index, text, context = {}) => {
      if (!ui.chat || ui.generating) throw new Error(t`正在生成，稍后再试`)
      const chatId = ui.chat.id
      const view = await api(`/api/chats/${chatId}/opening`, { method: 'POST', body: typeof text === 'string' ? { text, by: writersBody(context) } : { index } })
      if (stillOpen(chatId)) setChat(view)
    },
    ids: () => ({ presetId: ui.chat?.presetId ?? null, cardId: ui.chat?.cardId ?? null }),
  })
  // A card frame's model call shows a notice; clicking it stops the call.
  toastBox.addEventListener('click', () => {
    if (frameGenerations.size) frameHandlers.stopGenerate({})
    frameApi.stopAll()
  })
  $('import-input').addEventListener('change', event => {
    const files = [...event.target.files]
    event.target.value = ''
    if (files.length) importFiles(files)
  })
  // Options a preset writes after a reply (1️⃣ …): a click puts the option in the input box to edit or send.
  // ← → along a message's bar.
  $('transcript').addEventListener('keydown', event => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    const bar = step && event.target.closest?.('.msg-tools')
    if (!bar) return
    const items = [...bar.querySelectorAll('button:not(:disabled)')].filter(button => button.getClientRects().length)
    event.preventDefault()
    items[(items.indexOf(event.target) + step + items.length) % items.length]?.focus()
  })
  $('transcript').addEventListener('click', event => {
    const choice = event.target.closest('.choice')
    if (!choice) return
    putDraft(choice.dataset.choice, { by: choiceWriters(ui.chat?.path.find(node => node.id === choice.closest('.msg')?.dataset.id) ?? null) })
    toast(t`已填进输入框，可以改一改再发送`)
  })
  $('new-chat').addEventListener('click', newChat)
  // Every file picked, each kind its own way (the title says several can go at once).
  $('import-story').addEventListener('change', async event => {
    const files = [...event.target.files]
    event.target.value = ''
    const tavern = files.filter(file => /\.jsonl$/i.test(file.name))
    const packages = files.filter(file => !tavern.includes(file) && (/\.tavernchat$/i.test(file.name) || file.type === 'application/octet-stream'))
    for (const file of tavern) await importSillyTavernFile(file)
    if (packages.length) await guard(importPackages)(packages)
    for (const file of files.filter(file => !tavern.includes(file) && !packages.includes(file))) await importStoryFile(file)
  })
  $('recap-export').addEventListener('click', exportRecap)
  $('composer').addEventListener('submit', event => { event.preventDefault(); send() })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) for (const job of ui.busy.values()) job.wentAway = true
  })
  $('battery-open').addEventListener('click', () => android?.openBatterySettings?.())
  $('direct-file').accept = REFERENCE_FILES
  $('direct-file').addEventListener('change', addDirectFiles)
  $('direct-attach').addEventListener('click', () => $('direct-file').click())
  $('direct-tip-forge').addEventListener('click', () => forgeUi.open())
  $('direct-tip-import').addEventListener('click', () => $('import-input').click())
  $('direct-tip-close').addEventListener('click', () => {
    ui.directTipClosed = true
    renderDirectTip()
  })
  $('input').addEventListener('input', renderDirectTip)
  $('input').addEventListener('input', () => {
    fitInput()
    markPicked()
    broadcastInput($('input').value)
  })
  // A phone's keyboard has no Shift+Enter: there its Enter key starts a new line and the send button
  // sends. Ctrl+Enter sends everywhere (a tablet with a keyboard).
  const touchKeyboard = matchMedia('(hover: none) and (pointer: coarse)')
  $('input').addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return
    if (event.ctrlKey || event.metaKey || (!event.shiftKey && !touchKeyboard.matches)) {
      event.preventDefault()
      send()
    }
  })
  $('stop').addEventListener('click', stop)
  $('edit-state').addEventListener('click', editState)
  $('state-mode').addEventListener('click', () => {
    try {
      localStorage.setItem(SIDE_STATE, sideAsBar() ? 'vars' : 'bar')
    } catch {
      // A private window: it shows the variables.
    }
    renderSide()
  })
  $('state-only-check').addEventListener('change', event => {
    try {
      localStorage.setItem(SIDE_ONLY, event.target.checked ? '1' : '0')
    } catch {
      // A private window: for this visit only.
    }
    document.documentElement.toggleAttribute('data-bar-side', event.target.checked && !$('state-only').hidden)
  })
  $('cancel-state').addEventListener('click', renderSide)
  $('save-state').addEventListener('click', saveState)
  $('open-settings').addEventListener('click', openSettings)
  $('open-manual').addEventListener('click', () => openManual())
  markManual(manualUnread())
  connectManual({ api, open: openManual })
  for (const title of document.querySelectorAll('[data-guide]')) title.append(guideMark(title.dataset.guide))
  $('open-usage').addEventListener('click', openUsage)
  $('open-presets').addEventListener('click', () => presetsUi.open())
  $('open-books').addEventListener('click', openBookManager)
  $('open-gallery').addEventListener('click', () => openGallery())
  $('forge-open').addEventListener('click', () => forgeUi.open())
  // 工坊 (web/workshop.js): the button under 创作角色卡, and 从工坊找 in the preset, worldbook, regex and style windows.
  $('workshop-open').addEventListener('click', () => workshopUi.openLit())
  for (const button of document.querySelectorAll('[data-workshop]')) button.addEventListener('click', () => workshopUi.open({ type: button.dataset.workshop === 'persona' ? 'style' : button.dataset.workshop }))
  $('novel-vn-open').addEventListener('click', () => novelVnUi.openImport())
  // A card being written when the page loaded (closed, reloaded, another device started it): its chip.
  forgeJobs.watch()
  $('open-providers').addEventListener('click', () => providersUi.open())
  $('provider-add').addEventListener('click', () => providersUi.add())
  $('provider-import-dsh').addEventListener('click', () => providersUi.importDsh())
  $('provider-export').addEventListener('click', () => providersUi.exportAll())
  $('provider-import').addEventListener('click', () => $('provider-import-input').click())
  $('provider-import-input').addEventListener('change', event => {
    const [file] = event.target.files
    event.target.value = ''
    if (file) providersUi.importFile(file)
  })
  $('chat-preset').addEventListener('click', () => presetsUi.open(ui.chat?.presetId))
  $('chat-title').addEventListener('click', () => { if (ui.chat) renameChat(ui.chat) })
  initBar()
  $('scrim').addEventListener('click', closeDrawers)
  if (window.visualViewport) {
    // The keyboard's height, from what the visual viewport leaves, and only while something takes typing: in the
    // iPhone app a keyboard that went down while the app was away sent no resize, and the gap it left held the
    // input box up over an empty band. Looked at again when the page shows and when typing ends.
    const typing = () => {
      const node = document.activeElement
      return !!node && (node.isContentEditable || node.tagName === 'TEXTAREA' || (node.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|reset|range|color|file|image)$/.test(node.type)))
    }
    // On a touch screen, typing means a keyboard is up, whether or not the viewport says so: an iPhone does not
    // shrink the page, it slides all of it up until its bottom meets the keyboard (--kb stays 0), and the input box
    // sat over the home bar's inset as well (.keyboard-up in style.css).
    const touch = matchMedia('(hover: none) and (pointer: coarse)')
    const syncKeyboard = () => {
      const viewport = window.visualViewport
      const typed = typing()
      const gap = typed ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0
      document.documentElement.style.setProperty('--kb', `${gap}px`)
      document.documentElement.classList.toggle('keyboard-up', typed && touch.matches)
      return gap
    }
    window.visualViewport.addEventListener('resize', syncKeyboard)
    window.visualViewport.addEventListener('scroll', syncKeyboard)
    document.addEventListener('focusin', syncKeyboard)
    document.addEventListener('focusout', () => setTimeout(syncKeyboard, 150))
    // On an iPhone the keyboard goes only with 完成 on the bar over it: a touch on the page outside the input box and
    // other text boxes, a tap or the start of a scroll, puts it away too, as chat apps do. The touch still does what
    // it does.
    if (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
      document.addEventListener('touchstart', event => {
        if (!document.documentElement.classList.contains('keyboard-up')) return
        const node = document.activeElement
        const target = event.target
        if (!node || node === document.body || !(target instanceof Element)) return
        if (node.contains(target) || target.closest('.composer, input, textarea, select, label, [contenteditable]')) return
        node.blur()
      }, { passive: true, capture: true })
    }
    // Back on screen: the page itself never scrolls (.app is the screen's height), but a keyboard can leave it moved up.
    const settle = () => {
      if (!syncKeyboard() && window.scrollY) window.scrollTo(0, 0)
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return
      settle()
      setTimeout(settle, 400)
    })
  }
  $('chat-model').addEventListener('change', changeChatModel)
  $('chat-thinking').addEventListener('change', changeChatThinking)
  $('usage-range').addEventListener('click', event => {
    const button = event.target.closest('button[data-days]')
    if (!button) return
    ui.usageDays = Number(button.dataset.days)
    for (const b of $('usage-range').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === button))
    loadUsage()
  })
  $('compact-chat').addEventListener('click', compactNow)
  $('quick-open').addEventListener('click', openQuick)
  $('search-toggle').addEventListener('click', toggleSearch)
  $('help-toggle').addEventListener('click', toggleHelp)
  $('tools-open').addEventListener('click', openTools)
  $('guide-open').addEventListener('click', openGuide)
  $('chat-plot').addEventListener('click', usePlot)
  $('chat-group').addEventListener('click', toggleGroupChat)
  // 群聊显示: a face opens that one's 表情包; a sticker sent with no picture, at its mood.
  $('transcript').addEventListener('click', event => {
    const target = event.target.closest?.('.say-sticker.missing, .say .say-face')
    const say = target?.closest('.say[data-entry]')
    if (!target || !say?.dataset.entry || !ui.chat) return
    openStickerPanel(ui.cards.find(card => card.id === ui.chat.cardId), { entryId: say.dataset.entry, mood: target.dataset.mood ?? '' })
  })
  $('dictate').addEventListener('click', pressDictate)
  document.addEventListener('cicatavern:media-settings', renderDictateButton)
  $('quick-apply').addEventListener('click', applyQuick)
  $('recap-save').addEventListener('click', saveRecap)
  $('memory-book').addEventListener('click', () => openMemory())
  $('memory-add').addEventListener('click', () => editMemory('new'))
  $('memory-tidy').addEventListener('click', tidyMemoryNow)
  $('memory-condense').addEventListener('click', openCondense)
  $('memory-condense-target').addEventListener('input', noteCondense)
  $('memory-condense-target').addEventListener('keydown', event => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    if (!$('memory-condense-go').disabled) condenseMemoryNow()
  })
  $('memory-condense-go').addEventListener('click', condenseMemoryNow)
  $('memory-condense-close').addEventListener('click', () => { $('memory-condense-box').hidden = true })
  $('memory-pick-all').addEventListener('click', pickAllMemory)
  $('memory-pick-delete').addEventListener('click', deletePickedMemory)
  $('memory-pick-close').addEventListener('click', () => pickMemory(null))
  $('memory-on').addEventListener('change', switchMemory)
  $('memory-model').addEventListener('change', switchMemoryModel)
  $('memory-settings').addEventListener('click', guard(async () => {
    // Keep the editor mounted beneath the settings dialog, including an unsaved draft.
    await openSettings()
    settingsMenu.show('memory')
  }))
  $('memory-export').addEventListener('click', exportMemory)
  $('recap-drop').addEventListener('click', dropRecap)
  for (const side of PANES) {
    $(`toggle-${side}`).addEventListener('click', () => togglePane(side))
    $(`fold-${side}`).addEventListener('click', () => togglePane(side))
  }
  initPaneResize()
  // Turned or unfolded: a drawer left open is a column now, and its scrim would stay over the page.
  window.addEventListener('resize', () => {
    for (const side of PANES) if (!isDrawer(side)) document.querySelector('.app').classList.remove(`show-${side}`)
    showPanes()
  })
  showPanes()
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeDrawers() })
  // Drop files anywhere to import.
  const app = document.querySelector('.app')
  let dragDepth = 0
  const hasFiles = event => [...(event.dataTransfer?.types ?? [])].includes('Files')
  document.addEventListener('dragenter', event => { if (hasFiles(event) && dragDepth++ === 0) app.classList.add('dragging') })
  document.addEventListener('dragleave', () => { if (dragDepth > 0 && --dragDepth === 0) app.classList.remove('dragging') })
  document.addEventListener('dragover', event => event.preventDefault())
  document.addEventListener('drop', event => {
    const taken = event.defaultPrevented
    event.preventDefault()
    dragDepth = 0
    app.classList.remove('dragging')
    // Taken by the row it was dropped on (plugins.js dropFile).
    if (taken) return
    const files = [...(event.dataTransfer?.files ?? [])]
    if (files.length) importFiles(files)
  })
}

async function boot() {
  // Opened from a phone's home screen with the key in its address (manifest, login page): logged in by now.
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches
  if (standalone && location.hash.startsWith('#k=')) history.replaceState(null, '', location.pathname + location.search)
  bind()
  holdPresence()
  // The frames' localStorage is kept on the server (compat.js): what this browser kept itself before goes there first,
  // waited for before any chat (and so any frame) is drawn.
  // What stayed behind is said once, not at every start (the reviewer's L5 on 153d2cf).
  const frameStorageRead = moveOldFrameStorage().then(moved => {
    if (!moved?.fresh) return
    const text = moved.skipped
      ? t`卡和插件界面以前存在浏览器里的内容，有 ${moved.left} 项没能挪到应用里（超过上限，或者名字太长），先留在这个浏览器里。`
      : t`卡和插件界面以前存在浏览器里的内容，有 ${moved.left} 项因为超过它的上限没能挪到应用里，先留在这个浏览器里。`
    toast(text, 10000)
    fetch('/api/diagnostics/page', { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ kind: t`卡的界面`, message: text }) }).catch(() => {})
  })
  // Independent local reads. Apply them in the original order and keep
  // privacy, trust and frame storage ahead of the first conversation.
  const statusRead = api('/api/status').catch(() => null)
  const preferences = Promise.all([
    api('/api/settings').catch(() => null),
    api('/api/regex').catch(() => null),
    api('/api/global-scripts').catch(() => null),
    api('/api/blockwords').catch(() => null),
  ])
  const status = await statusRead
  if (status?.edition) document.documentElement.dataset.edition = status.edition
  // A phone's app keeps the place in the story and what was typed: the page can go at any moment.
  const keeper = android?.shelf || (status?.edition === 'ios' && window.webkit?.messageHandlers?.reading)
  if (keeper) {
    const { deviceReading, phoneShelf } = await import('/device-reading.js')
    readingDevice = deviceReading(keeper.postMessage ? keeper : phoneShelf(keeper), {
      chat: () => ui.chat, box: $('transcript'), input: $('input'), writers: draftWritersNow,
      setWriters: list => {
        draftWriters.clear()
        for (const author of list) draftWriters.add(author)
        renderDraftWriters()
      },
      fit: fitInput, zoom: pageZoom, atBottom,
      reveal: id => {
        ensureShown(id)
        ui.readFrom = { chatId: ui.chat.id, nodeId: id, moved: true }
        follow.on = false
      },
      settle: settleScroll, realign: keepPlace, warn: () => toast(t`本机读写失败，可能无法恢复阅读位置或草稿。`),
    })
  }
  // data-feature-lan="false" and the like hide what this edition cannot do (style.css).
  ui.features = status?.features ?? {}
  ui.extensions = status?.extensions ?? 0
  ui.displayBatch = status?.displayBatch
  if (ui.features.contentUpdates) await updateUi.initFixes().catch(error => reportError('small-fixes', error))
  if (['android', 'ios'].includes(status?.edition)) enableDeviceTrust()
  for (const [key, value] of Object.entries(ui.features)) {
    if (typeof value === 'boolean') document.documentElement.dataset[`feature${key[0].toUpperCase()}${key.slice(1)}`] = String(value)
  }
  ui.launcher = Boolean(status?.launcher)
  const [settings, regex, scripts, blockWords] = await preferences
  ui.settings = settings
  ui.globalRegex = regex?.scripts ?? []
  ui.regexSets = regex?.sets ?? []
  ui.globalScripts = scripts
  forgetGonePlugins(ui.globalScripts)
  await showBlockWords(blockWords?.words ?? [])
  // The style and the picture saved here win over the copy this browser drew at start.
  if (ui.settings) themeUi.apply()
  // The public builds say, once, what they connect to without being configured; nothing of it happens before.
  if (ui.features.privacyNotice && ui.settings && ui.settings.privacyNotice < (status?.privacyNoticeVersion ?? 1)) {
    allowLibraries(false)
    const update = await api('/api/update').catch(() => ({}))
    await showPrivacyNotice({
      el,
      features: ui.features,
      settings: ui.settings,
      autoCheck: update.autoCheck,
      contentAuto: updateUi.contentAuto(),
      async save(choice) {
        if (choice.contentAuto !== undefined) await updateUi.setContentAuto(choice.contentAuto)
        if (choice.autoCheck !== undefined) await api('/api/update/settings', { method: 'PUT', body: { autoCheck: choice.autoCheck } })
        ui.settings = await api('/api/settings', { method: 'PUT', body: { cdnLibraries: choice.cdnLibraries, privacyNotice: status.privacyNoticeVersion } })
      },
    })
  }
  allowLibraries(ui.settings?.cdnLibraries !== false)
  if (ui.features.subscription) {
    subscriptionPage = await import('/subscription.js').catch(() => null)
    document.querySelector('.brand-sub').textContent = t`开发版`
  }
  const appName = ui.features.appName ?? 'CicaTavern'
  document.querySelector('.brand-name').textContent = appName
  document.title = appName
  if (status) {
    document.querySelector('.brand').title = `${appName} v${status.version}`
    ui.rateLimit = status.rateLimit
    renderQuota(status.rateLimit)
  }
  checkAuth()
  watchModels($('chat-model'), refreshModelControls)
  loadModels()
  // The daily update check runs on the server; this only asks how it went.
  updateUi.boot()
  // 工坊: a malicious 下架 of something installed from it is told once (only after its first page was agreed to).
  workshopUi.checkAtStart()
  // What trust goes by, before any chat is drawn (the reviewer's 第 4 条): a file taken down as malicious is trusted on no
  // device from the start, without waiting for the check above (which may go online).
  const [, , books] = await Promise.all([loadTrustMarks(), frameStorageRead, api('/api/worldbooks').catch(() => [])])
  ui.books = books
  const [chats] = await Promise.all([api('/api/chats').catch(() => []), refreshCards()])
  updateActivity(chats)
  if (cardSort === 'recent') renderCards()
  // Start where the story last went on (selectCard opens that card's latest chat); archived cards wait until
  // asked for. With no chat anywhere yet, on the top card of the list as it shows.
  const open = new Set([...ui.cards.filter(card => !card.archived).map(card => card.id), ...(ui.features?.direct ? [DIRECT_CARD] : [])])
  const first = chats.find(chat => open.has(chat.cardId))?.cardId ?? $('card-list').querySelector('li[data-id]')?.dataset.id ?? (ui.cards.length ? ui.cards[0].id : ui.features?.direct ? DIRECT_CARD : null)
  refreshOverlays()
  const recovered = await readingDevice?.initial
  const place = recovered?.position
  if (!navigation.version && place?.chat) {
    // Unlike an explicit click, restoring a missing target must not select a neighbour.
    const held = takeHeldOpening()
    if ((open.has(place.card) || ui.cards.some(c => c.id === place.card)) && chats.some(c => c.cardId === place.card && c.id === place.chat)) {
      await navigate(place.card, place.chat, intent => showCard(place.card, false, held, intent, true), { visit: false })
      if (ui.chat?.id === place.chat) readingDevice.restorePlace(place)
    }
    if (!ui.chat && !navigation.pending) {
      renderChat()
      if (isDrawer('left') && !$('app').classList.contains('show-left')) togglePane('left')
    }
  } else if (first && !navigation.version) await selectCard(first, { held: takeHeldOpening() })
  else renderChat()
  sayTurnStopped()
  // After an update: what is new, once (someone with cards already has updated; a new player has not).
  ui.appVersion = status?.version ?? ''
  whatsNewUi.boot({ version: status?.version, returning: ui.cards.length > 0, recovered, device: readingDevice })
}

const booted = boot()
const updateSettled = booted.then(() => updateUi.ready()).catch(() => {})
// 扩展 last, once the app runs without them: nothing is asked for where none is installed.
booted.then(async () => {
  await updateSettled
  if (ui.extensions) await (await loadExtensions()).begin()
}).catch(error => reportError('extensions', error))
// An install the app was loaded again over goes on: shown again (this device's own list, no connection).
booted.then(() => workshopUi.watchDownloads()).catch(() => {})
