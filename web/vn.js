// 视觉小说模式: the latest reply shown a line at a time in a text box over the
// chat, like a visual novel — a name plate when the speaker can be told, the
// ones in the scene standing on the stage (立绘 cut out of a plain background,
// the speaker lit, each with the expression their lines last showed), a shake
// or a flash where the narration plainly calls for one, the place as a small
// sign over its background, choices as buttons at the end, save slots
// (web/vn-saves.js). On or off per card (localStorage). It only reads the chat:
// what the model is sent never changes. The transcript keeps rendering underneath.
import { t } from '/i18n.js'
import { createRosterReader } from '/card-media.js'
import { htmlFrame, segments, streamingText } from '/render.js'
import { timeBox } from '/status.js'
import { advanceDay, backdropFor, cardSelf, flowStart, heldGroup, joinTwins, isCreationPage, latestPlace, matchScene, normalizePlace, opensNextDay, placeIn, sameLine, sceneTime, speakerNames, splitLines, stateTime, storyDay, timeOfDay, timesIn, weatherOf, wornOn, fightGroupKind } from '/shared/vn.js'
import { cutOut, endsAtThigh, headShare, isFigure, HALF_FROM, TO_THIGH } from '/shared/cutout.js'
import { baseStyle, groupByStyle, hasStyles, inStyle, styleFor, styleName, stylesOf, stylesOn, styledGroups } from '/shared/art-styles.js'
import { picturesOnLines } from '/shared/draw.js'
import { EXPRESSIONS, PACK_PICTURE, heroOf, lineEffects, packFaces, stageAt } from '/shared/stage.js'
import { MOODS_MAX, MOOD_ID, MOOD_NAME_MAX, MOOD_TAGS_MAX, cleanMoodName, moodNamed, nearFace, picturesOf, pictureOf as pictureChosen, withMoods } from '/shared/closet.js'
import { initVnSaves } from '/vn-saves.js'
import { initVnHud, noteChips } from '/vn-hud.js'
import { initVnPage } from '/vn-page.js'
import { frameLender } from '/vn-frames.js'
import { changeNotes } from '/shared/hud.js'
import { glassScene, shrink, syncThemeColor, wantsGlassScene, zoomedQuery } from '/theme.js'
import { cgMotion, currentLook, currentVnTheme, headIn, heroNow, hoverPlay, isVideoCg, letters, videoThumb, lookFields, lookHints, lookNames, namePlaces, paletteNames, palettesOf, setHero, setLook, showHead, slideSlab } from '/game-look.js'
import { VN_ID, builtinBase, isBuiltinPreset } from '/shared/basic.js'
import { historyStrip, keptItems } from '/draw-choice.js'
import { smaller } from '/look-pictures.js'
import { zoomView } from '/zoom-view.js'
import { wordsOrPictures } from '/chat-pictures.js'
import { castOf } from '/shared/group.js'
import { moodIn } from '/shared/stickers.js'
import { mouthPlayer } from '/shared/lip-sync.js'
import { LIVE_PARTS, cleanLiveParts, createTracks, liveOf, liveStrengths, liveUrls, pictureMode } from '/shared/sprite-live.js'
import { createSpriteLive } from '/sprite-live.js'
import { initLiveMaker } from '/live-maker.js'

// How long 自动 lets a roll be seen before throwing the die.
const GATE_WAIT = 1200
// 快进: how long each line already read stays on screen.
const SKIP_MS = 55
// A layer switched on with its volume at nothing.
const SOUND_FIRST = 0.6
const MODE_KEY = 'cicatavern.vnMode'
const PREFS_KEY = 'cicatavern.vnPrefs'
// How much of a head has to stay in sight (the face, not the hair round it), and how far from what is near it.
const FACE_SHOWN = 0.62
const FACE_GAP = 8
const SMALLEST_STAGE = 0.42
const ROOM_FOR_TITLE = 0.62
// A scene drawn for one turn (画这一轮的场景) stays this chat's background while the place is the same.
const PINS_KEY = 'cicatavern.vnPins'
// Each card's 立绘 choices: { [cardId]: { off, manual, fixed: [names], player } }; nothing kept: on, and whoever speaks
// steps on (the player only with `player`: 你说话时也上台, or when one of the fixed).
const STAGE_KEY = 'cicatavern.vnStage'
// How much of the reply, up to the line on screen, 画 CG pictures.
const MOMENT_LINES = 12
// Tried at least once: the top bar's switch stops calling for attention.
const TRIED_KEY = 'cicatavern.vnTried'
// 视觉小说格式 (【名字|表情】「…」) switched on or off by hand, per card: { cardId: boolean }.
const FORMAT_KEY = 'cicatavern.vnFormat'
// 视觉小说预设 offered on going into the mode: 'never' once the player said 不再提示.
const PRESET_OFFER_KEY = 'cicatavern.vnPresetOffer'
// The preset a chat had before it took the 视觉小说预设 on the way in, offered back on the way out: { chatId: { id, name } }.
const PRESET_BEFORE_KEY = 'cicatavern.vnPresetBefore'
// 游戏规则 offered on going into the mode: { never: true } or { cardId: true } once asked.
const RULES_OFFER_KEY = 'cicatavern.vnRulesOffer'
// How far each reply has been read: { chatId: { nodeId: line } }, the chats and replies last read kept.
const READ_KEY = 'cicatavern.vnRead'
const READ_CHATS = 40
const READ_REPLIES = 300
// 提前合成: how many of the lines after the one read aloud are synthesised meanwhile.
const READ_AHEAD = { 0: t`关`, 1: t`1 句`, 2: t`2 句`, 3: t`3 句` }
// 同时合成: how many requests at once, the line being read included.
const READ_AT_ONCE = { 1: t`关`, 2: t`2 句`, 3: t`3 句` }
const SPEEDS = { slow: 25, normal: 45, fast: 90, instant: 0 }
const SPEED_LABEL = { slow: t`慢`, normal: t`中`, fast: t`快`, instant: t`瞬间` }
// A place with no background, a speaker with no 立绘: draw one at once, offer to, or leave it.
const NEW_ART = { auto: t`自动画`, ask: t`先问`, off: t`不画` }
// 背景画成: the shape a new background is drawn in. 跟着屏幕: upright on a screen taller than wide (a phone held
// upright, where a wide picture shows only its middle), wide otherwise. Kept on this device.
const SCENE_SHAPES = { auto: t`跟着屏幕`, landscape: t`横版`, portrait: t`竖版` }
// 回复里的界面: what a preset or card draws in the middle of the story (a phone, a little theatre, a panel), as a page
// of its own while reading, into 状态 with what comes after the story, or not at all. A creation page is always a page;
// what comes after the story (the card's status bar) is always in 状态. The player's choice is kept on this device;
// without one it goes by the chat's preset, as 对白标注 does: the built-in ones as they always were (a page of its own),
// an imported one into 状态 (its interfaces are what break the reading).
const PANEL_MODES = { show: t`照常显示`, status: t`收进「状态」`, hide: t`不显示` }
const LOG_REPLIES = 20
/** When the story offers a CG group to the model (its 出现条件 and 关键词, the card's own; shared/vn.js cgList), in words; '' for always. */
function cgWhenText(group) {
  const parts = (group.when?.vars ?? []).map(cond => `${cond.path} ${cond.op} ${cond.value}`)
  if (group.when?.plot) parts.push(t`在某个剧本里`)
  if (group.when?.seen) parts.push(t`剧本走过某一幕之后`)
  if (group.when?.unseen) parts.push(t`剧本走到某一幕之前`)
  if (group.keys?.length) parts.push(t`提到 ${group.keys.join(t`、`)} 时`)
  return parts.length ? t`只在这时给模型：${parts.join(t`；`)}` : ''
}
// 回看: how much of an action its round's name in the list shows, where a round counts as being read, how far ahead the rest are drawn.
const LOG_ACTION = 16
const LOG_TOP = 24
// How far up the text box a finger goes to open 全文.
const PULL = 56
const LOG_AHEAD = '900px 0px'
const SPRITE_SIDE = 1400
// Where the ones on stage stand (percent across), by how many there are.
const SLOTS = { 1: [50], 2: [32, 68], 3: [20, 50, 80] }
const FACE_LABEL = { neutral: t`平静`, smile: t`微笑`, happy: t`开心`, shy: t`害羞`, angry: t`生气`, sad: t`难过`, surprised: t`惊讶`, thinking: t`思考` }
// Why a 立绘 cannot be cut out (web/shared/cutout.js's why; 'load': not a picture the page can read).
const WHY_UNUSABLE = {
  busy: t`背景不是一种纯色，抠不出人物（重画一张，或上传白底的图）`,
  fill: t`人物占满了画面，几乎没有背景可抠（重画一张）`,
  faint: t`人物和背景颜色太近，几乎整张都被当成了背景（重画一张）`,
  edge: t`画面两边还留着一大块（另一种颜色的背景，或者人物被画框切掉了），抠不干净（重画一张）`,
  load: t`图片读不出来`,
}
// A phone (or a phone on its side) has room for two.
const NARROW = '(max-width: 560px), (orientation: landscape) and (max-height: 520px)'
// 立绘大小: how tall the people stand, as a share of their usual height (prefs.spriteSize, this device's for every card).
const SPRITE_SIZE = Object.freeze({ min: 0.5, max: 1.5, step: 0.05 })
const spriteSizeOf = value => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Math.min(SPRITE_SIZE.max, Math.max(SPRITE_SIZE.min, Math.round(Number(value) * 100) / 100)) : 1)
// 立绘高低: how far above (+) or below (-) where they stand, as a share of their usual height (prefs.spriteY, the same way).
const SPRITE_Y = Object.freeze({ min: -0.4, max: 0.4, step: 0.02 })
const spriteYOf = value => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Math.min(SPRITE_Y.max, Math.max(SPRITE_Y.min, Math.round(Number(value) * 100) / 100)) : 0)
// 对话框: how tall and wide it is (a share of the picture), and its words beside the story's size. Nothing kept: as the look has it.
const BOX_HEIGHT = Object.freeze({ min: 20, max: 70, step: 1 })
const BOX_WIDTH = Object.freeze({ min: 60, max: 100, step: 1 })
const BOX_TYPE = Object.freeze({ min: 80, max: 150, step: 5 })
const percentOf = (value, { min, max }) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Math.min(max, Math.max(min, Math.round(Number(value)))))
function recall(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}

function remember(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Private mode: the choice lasts until the page closes.
  }
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// Speech the story renderer leaves unmarked ('』' and straight quotes), and bracketed system text (【叮！…】, […]).
const MARKED = /『[^』\n]*』|"[^"\n]*"|【[^】\n]*】|\[[^\]\n]*\]/g
const HAS_MARKED = /『[^』\n]*』|"[^"\n]*"|【[^】\n]*】|\[[^\]\n]*\]/

/** Wraps unmarked quotes in .q and bracketed text in .vn-sys, so each has its colour (text box and backlog). */
function markSpeech(container) {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
  const nodes = []
  while (walker.nextNode()) nodes.push(walker.currentNode)
  for (const node of nodes) {
    const text = node.textContent
    if (!HAS_MARKED.test(text) || node.parentElement?.closest('.q, .vn-sys, button')) continue
    const pieces = []
    let last = 0
    for (const match of text.matchAll(MARKED)) {
      pieces.push(document.createTextNode(text.slice(last, match.index)))
      const span = document.createElement('span')
      span.className = /^[【[]/.test(match[0]) ? 'vn-sys' : 'q'
      span.textContent = match[0]
      pieces.push(span)
      last = match.index + match[0].length
    }
    pieces.push(document.createTextNode(text.slice(last)))
    node.replaceWith(...pieces)
  }
}

/** A hue for a cast member's name plate, the same every time. */
const hueOf = name => [...String(name)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 17)

/** A picture file from the player → a PNG data URL (a 立绘 keeps its transparency). */
async function asPng(file) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(t`读不出这张图片，换一张 PNG、JPG 或 WebP 试试`)
  })
  const scale = Math.min(1, SPRITE_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) })
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL('image/png')
}

/**
 * @param deps.display - (chat, node, latest) → { shown, raw, choices }: what the transcript shows for a reply
 *   (latest: as the newest reply, with its status bar and choices).
 * @param deps.live - () → the open chat's job while a turn is written ({ kind, text, echo }), or null.
 * @param deps.statusFor - (chat, node) → the status bar element for the latest reply, or null.
 * @param deps.readBeat - (nodeId, text, done, speaker, bindMouth) reads one line aloud, in its speaker's voice; done() once it has been read.
 * @param deps.readAhead - ([{ text, speaker }], { count, parallel, mouth }) synthesises the first `count` of these next lines ahead; [] gives up what was.
 * @param deps.fillQuick - (box, 'voice'|'image') fills the ▾ menu with the settings the transcript shares.
 * @param deps.mediaFlags - () → { read, image } as the transcript has them, or null before they load.
 * @param deps.openMedia - (section) opens 配图与朗读 there.
 * @param deps.rewriteChoices - (nodeId) → a promise: the latest reply's <choices> written again (重写选项).
 */
export function initVn(deps) {
  const { api, el, toast, guard, renderStory, getChat, live, display, statusFor, frameContext, cardOf, send, fill, fitInput, regenerate, selectNode, isGenerating, rewriteChoices } = deps
  const $ = id => document.getElementById(id)
  const stage = document.querySelector('.stage')
  const root = $('vn')
  const toggle = $('vn-toggle')
  const prefs = { speed: 'normal', newScene: 'auto', newSprite: 'auto', sceneShape: 'auto', readAhead: '1', readAtOnce: '1', ...recall(PREFS_KEY, {}) }
  const panelMode = (chat = getChat()) => (Object.hasOwn(PANEL_MODES, prefs.panels) ? prefs.panels : builtinPreset(chat) ? 'show' : 'status')
  /** The shape the next background is drawn in (SCENE_SHAPES). */
  const sceneShape = () => (prefs.sceneShape === 'portrait' || prefs.sceneShape === 'landscape' ? prefs.sceneShape : window.innerHeight > window.innerWidth ? 'portrait' : 'landscape')
  const stageChoices = recall(STAGE_KEY, {})
  const stageOf = cardId => stageChoices[cardId] ?? {}
  root.style.setProperty('--vn-sprite', String(spriteSizeOf(prefs.spriteSize)))
  root.style.setProperty('--vn-sprite-y', String(spriteYOf(prefs.spriteY)))
  const state = {
    on: false, chatId: null, cardId: null, key: null, node: null, steps: [], trailing: [], options: [], available: 0,
    index: -1, seen: -1, phase: 'idle', streaming: false, pending: false, auto: false, follow: false,
    typing: 0, autoTimer: 0, names: [], roster: new Map(), self: new Map(), readId: null, reading: false,
    readTo: -1, skipping: false, holding: false, skipTimer: 0, changeAt: Infinity, ahead: '',
  }

  // ─── The layers, back to front ──────────────────────────────────────
  const bg = el('div', { class: 'vn-bg' })
  const tint = el('div', { class: 'vn-tint' })
  let sceneWeather = ''
  const actors = el('div', { class: 'vn-actors' })
  // 配图在剧情里出现: the line's picture over the background, the people stepping aside (drawStepPicture).
  const stepPicture = el('div', { class: 'vn-step-picture', 'aria-hidden': 'true' })
  // 回忆滤镜: over the picture and the people while a memory's lines are read.
  const memoryLayer = el('div', { class: 'vn-memory', 'aria-hidden': 'true' })
  const flash = el('div', { class: 'vn-flash', 'aria-hidden': 'true' })
  // What a reply changed, across the whole picture for a moment: red for a wound, gold for a level.
  const pulse = el('div', { class: 'vn-pulse', 'aria-hidden': 'true' })
  const sign = el('div', { class: 'vn-sign' })
  const sceneChip = el('div', { class: 'vn-scene-chip', hidden: true })
  const cgButton = el('button', { type: 'button', class: 'vn-cg-thumb', hidden: true, title: t`这一轮的配图` })
  // 游戏式 HUD: a few variables under the time box; what a reply changed pops up at its end.
  const narrow = () => matchMedia(zoomedQuery(NARROW)).matches
  const hud = initVnHud({
    el, prefs, savePrefs: () => remember(PREFS_KEY, prefs), open: () => togglePop('hud'),
    slider: options => peekSlider(options), narrow: () => narrow(), tall: () => root.clientHeight, moved: () => placeHud(),
  })
  const cgRow = el('div', { class: 'vn-cg-row' }, [cgButton])
  const corner = el('div', { class: 'vn-corner' }, [sign, hud.box, sceneChip, cgRow])
  // The HUD's other place, under the controls (HUD 设置 → 位置).
  const sideCorner = el('div', { class: 'vn-corner-right' })
  const title = el('div', { class: 'vn-title', hidden: true })
  // A new day: its title across the picture for a moment (第 3 天, the date, the place).
  const chapter = el('div', { class: 'vn-chapter', 'aria-hidden': 'true' })
  // 读小说: a chapter's title across the picture until then (performance.now()); the place's title waits (drawScene).
  const placeTitle = title
  let chapterUntil = 0
  // 剧本: the ending reached, across the picture, with what may come after it.
  const plotEnd = el('div', { class: 'vn-plot-end', hidden: true, role: 'dialog', 'aria-label': t`结局` })
  const panel = el('div', { class: 'vn-panel', hidden: true })
  // The turn's choices, as a game's: a menu in the middle of the picture.
  const menu = el('div', { class: 'vn-menu', hidden: true, role: 'dialog', 'aria-label': t`行动选项` })
  // While the model writes: that it does, for how long, and what the player's action came to.
  const waitWords = el('b')
  const waitClock = el('span', { class: 'vn-wait-clock' })
  const waitResult = el('div', { class: 'vn-wait-result', hidden: true })
  const waitBox = el('div', { class: 'vn-wait', hidden: true, role: 'status' }, [
    el('div', { class: 'vn-wait-head' }, [el('span', { class: 'live-dots', 'aria-hidden': 'true' }, [el('i'), el('i'), el('i')]), waitWords, waitClock]),
    waitResult,
  ])
  // The line being read aloud (web/media.js announces it): a small sign in the text box.
  const voice = el('button', { type: 'button', class: 'vn-voice', hidden: true, title: t`正在朗读这一句：点一下暂停或继续（右上角「朗读」关掉就不读了）` }, [el('i'), el('i'), el('i')])
  const plate = el('div', { class: 'vn-name', hidden: true })
  const lineBox = el('div', { class: 'vn-text story' })
  const spoken = el('div', { class: 'vn-sr', 'aria-live': 'polite' })
  const nextMark = el('span', { class: 'vn-next', 'aria-hidden': 'true' })
  const endRow = el('div', { class: 'vn-end', hidden: true })
  // 快进: through what has been read, to the first new line or the choices.
  const fastButton = el('button', { type: 'button', class: 'vn-btn vn-fast', title: t`快进读过的内容，到新内容或选项停下（也可以按住 Ctrl）`, text: t`快进` })
  fastButton.addEventListener('click', event => {
    event.stopPropagation()
    if (!state.skipping && !canSkip()) return toast(t`后面没有读过的内容了`)
    setSkipping(!state.skipping)
  })
  // What reading needs, at the foot of the text box as a galgame has it (filled in below, with the controls).
  const quickBar = el('div', { class: 'vn-quickbar' })
  // 怀旧游戏机: who is speaking looks out of a frame beside the words.
  const face = el('div', { class: 'vn-box-face', hidden: true, 'aria-hidden': 'true' })
  const box = el('div', { class: 'vn-box' }, [plate, face, voice, lineBox, nextMark, endRow, quickBar, spoken])
  // Held at the box's upper edge: how tall it is, dragged (对话框 has the same as a slider).
  const grip = el('div', { class: 'vn-box-grip', 'aria-hidden': 'true', title: t`拖动调对话框的高度，双击恢复` })
  // 接着写: where lines are laid out to see how many of them fill the box (flowStartAt).
  const ruler = el('div', { class: 'vn-text story flow vn-ruler', 'aria-hidden': 'true' })
  box.append(ruler)
  const logBox = el('section', { class: 'vn-log', hidden: true, role: 'dialog', 'aria-label': t`回看` })
  const cgView = el('div', { class: 'vn-cg', hidden: true, role: 'dialog', 'aria-label': t`配图` })

  const control = (label, titleText, onClick) => {
    const b = el('button', { type: 'button', class: 'vn-btn', title: titleText, text: label })
    b.addEventListener('click', event => {
      event.stopPropagation()
      onClick(b)
    })
    return b
  }
  const autoButton = control(t`自动`, t`自动翻页（A）`, () => setAuto(!state.auto))
  const statusButton = control(t`状态`, t`状态栏`, () => togglePanel('status'))
  const hudControl = control('HUD', t`角落里常驻显示的变量：显示哪些、怎么显示，还有数值变化提示`, () => togglePop('hud'))
  const speedButton = control('', t`打字速度`, () => {
    const order = Object.keys(SPEEDS)
    prefs.speed = order[(order.indexOf(prefs.speed) + 1) % order.length]
    remember(PREFS_KEY, prefs)
    renderSpeed()
  })
  // 朗读 and 配图 here are kept apart from the transcript's own switches; ▾ opens their settings.
  const readButton = control(t`朗读`, t`逐句朗读：每显示一句读一句。和普通模式的「自动朗读」分开记。`, () => setQuick('read', !prefs.read))
  const imageButton = control(t`配图`, t`新回复自动配图，画好后在左上角点开看。和普通模式的「自动配图」分开记。`, () => setQuick('image', !prefs.image))
  const readMore = control('▾', t`朗读设置：音色、每个角色的音色、朗读模型`, () => togglePop('voice'))
  const imageMore = control('▾', t`配图设置：画图方式、模型、场景和立绘`, () => togglePop('image'))
  for (const b of [readMore, imageMore]) b.classList.add('vn-more')
  const split = (main, more) => el('span', { class: 'vn-split' }, [main, more])
  // The settings by those switches: this mode's own first, then what the transcript shares (web/media.js).
  const pop = el('div', { class: 'vn-pop', hidden: true, role: 'dialog' })
  // On a phone the menu is a sheet over a dimmed picture: a tap there closes it, and reaches nothing under it.
  const scrim = el('div', { class: 'vn-scrim', hidden: true })
  let popKind = null
  // 立绘大小 while its slider is held: the menu waits to redraw until it is let go (a new slider under the finger loses the drag).
  let sizing = null
  let popStale = false
  const optionsButton = control(t`选项`, t`这一轮的行动选项（O）`, () => (menu.hidden ? showMenu() : hideMenu()))
  const fullButton = control(t`全屏`, t`全屏（F），Esc 退出`, () => toggleFullscreen())
  const cgControl = control('CG', t`CG 回廊：这条故事线上所有的配图（G）`, () => openGallery())
  const drawCgControl = control(t`画 CG`, t`给眼前这一幕画一张 CG，画好后在左上角点开`, () => drawMoment())
  const wearControl = control(t`换装间`, t`谁现在穿哪一套：先看样子，再换上`, () => deps.openWear?.())
  cgRow.append(drawCgControl, wearControl)
  const hideControl = control(t`隐藏`, t`隐藏界面（H），点一下恢复`, () => root.classList.add('bare'))
  /** ✎ before a button's words in a box of its own: 琉璃 draws it as a line icon like the others. */
  const pencil = button => {
    if (button.textContent.startsWith('✎ ')) button.replaceChildren(el('span', { class: 'vn-pencil', 'aria-hidden': 'true', text: '✎ ' }), button.textContent.slice(2))
    return button
  }
  const actControl = control(t`✎ 行动`, t`写下你的行动（回车），再点一下收起`, () => compose(!stage.classList.contains('vn-compose')))
  const exitControl = control(t`退出`, t`退出视觉小说模式`, () => exitMode())
  // Where the top bar (and its switch) is gone: full screen, a phone on its side. Out in the open there, not only under 界面.
  const exitQuick = control(t`✕ 退出`, t`退出视觉小说模式，回到对话`, () => exitMode())
  exitQuick.classList.add('vn-exit')
  const saveControl = control(t`存档`, t`存档（F5 快速存档）`, () => saves.open('save'))
  const loadControl = control(t`读档`, t`读档（F9 快速读档）`, () => saves.open('load'))
  // The top bar and its 记忆 are gone in here on a phone on its side and in full screen.
  const memoryControl = control(t`记忆`, t`长期记忆（Beta）：记忆簿`, () => deps.openMemory())
  const guideControl = control(t`剧情向导`, t`剧情向导：在幕后聊这段故事、出方案引导剧情`, () => deps.openGuide?.())
  const selfControl = control(t`角色`, t`游戏菜单：属性、等级和技能（I）`, () => deps.openBag('self'))
  const thingsControl = control(t`背包`, t`游戏菜单：带着的东西，能用的可以用`, () => deps.openBag('bag'))
  const questsControl = control(t`任务`, t`游戏菜单：进行中和做完的任务`, () => deps.openBag('quests'))
  const bagControls = [selfControl, thingsControl, questsControl]
  const soundControl = control(t`声音`, t`音乐、音效和语音的开关与音量`, () => togglePop('sound'))
  const rulesControl = control(t`规则`, t`游戏规则：开关检定和战斗，调属性、技能和敌人`, () => deps.openRules())
  const simControl = control(t`经营`, t`2D 模拟经营：打开铺面排班、种田造物、鉴定交易与经营设置`, () => deps.openSim?.())
  // A card run as a venue: its board, one tap away, with a dot while something waits for the player (showSim).
  const simQuick = control(t`经营`, t`打开经营盘面`, () => deps.openSim?.())
  simQuick.classList.add('vn-sim')
  simQuick.hidden = true
  const logControl = control(t`回看`, t`回看（L）`, () => openLog())
  const pageControl = control(t`全文`, t`看这一轮的全文（R）`, () => page.open())
  const skipControl = control(t`跳过`, t`跳到最新一句`, () => skip())
  // 游戏规则 on: the 游戏菜单, where the hand already is.
  const bagQuick = control(t`菜单`, t`游戏菜单（I）`, () => deps.openBag())
  bagQuick.classList.add('vn-bag')
  // 读小说: the book's chapters (web/novel-vn.js).
  const contentsControl = control(t`目录`, t`这本小说的章节：选一章读，看整理到哪了（T）`, () => deps.openBook?.())
  contentsControl.classList.add('vn-contents')
  contentsControl.hidden = true
  const quickControls = [contentsControl, bagQuick, logControl, pageControl, autoButton, skipControl, fastButton, saveControl, loadControl]
  // 琉璃 on a phone has room for four, as icons: the rest of them wait behind ⋯ (look.css shows it there only).
  const quickMore = control('⋯', t`更多操作`, () => togglePop('quick'))
  quickMore.classList.add('vn-quick-more')
  for (const [button, op] of [[contentsControl, 'contents'], [bagQuick, 'menu'], [logControl, 'log'], [pageControl, 'page'], [autoButton, 'auto'], [skipControl, 'skip'], [fastButton, 'fast'], [saveControl, 'save'], [loadControl, 'load'], [quickMore, 'more']]) button.dataset.op = op
  quickBar.append(...quickControls, quickMore)
  // Clicked, they let go of the keyboard: Space goes on reading, not pressing the same button again.
  quickBar.addEventListener('click', event => {
    if (event.detail) document.activeElement?.blur()
  }, { capture: true })
  pencil(actControl)
  // Up top only what sets the mode up. The rest of it is behind 游戏 and 界面, the same on a phone.
  // The plugins' panels: the right column is away in here on a phone and in a narrow window, the top bar with its button too.
  const pluginsControl = control(t`插件`, t`插件的面板`, () => deps.openPluginPanels?.())
  const gameControls = [rulesControl, simControl, pluginsControl, ...bagControls, optionsButton, actControl, memoryControl, guideControl, cgControl]
  const lookControl = control(t`主题`, t`视觉小说、战斗和掷骰的样子`, () => togglePop('look'))
  const boxControl = control(t`对话框`, t`对话框的大小、字号，一次显示一句还是接着写`, () => togglePop('box'))
  const viewControls = [lookControl, boxControl, speedButton, statusButton, hudControl, hideControl, fullButton, exitControl]
  const menuButton = (kind, name, hint) => {
    const button = control(`${name} ▾`, hint, () => togglePop(kind))
    button.classList.add('vn-menu-btn')
    return button
  }
  const gameMenu = menuButton('game', t`游戏`, t`规则、角色、背包、任务、选项、行动、记忆、剧情向导和 CG`)
  const viewMenu = menuButton('view', t`界面`, t`主题、对话框、速度、状态、HUD、隐藏、全屏和退出`)
  const controls = el('div', { class: 'vn-controls' }, [
    el('span', { class: 'vn-quick' }, [split(readButton, readMore), split(imageButton, imageMore), soundControl]),
    simQuick,
    gameMenu,
    viewMenu,
    exitQuick,
  ])
  root.append(bg, tint, lookFields(el), actors, stepPicture, memoryLayer, flash, pulse, corner, sideCorner, title, chapter, panel, menu, plotEnd, waitBox, hud.notes, box, grip, controls, scrim, pop, logBox, cgView)

  // A card's page looked at here is the transcript's own, lent (web/vn-frames.js): its scripts run once, whoever shows it.
  const frames = frameLender({
    transcript: $('transcript'),
    taken: (ours, original) => {
      if (panelBodies.has(ours)) panelBodies.set(original, panelBodies.get(ours))
    },
    stray: root => {
      if (page.holds(root)) page.follow(true)
    },
  })

  // 看全文 (web/vn-page.js): over the picture, outside this mode's own colours, so a reply looks there as it does in the transcript.
  const page = initVnPage({
    el, after: root, control,
    rounds: () => readingRounds(getChat()),
    story: round => pageOf(round),
    lines: () => state.steps.map(step => (step.type === 'line' ? step.plain : '')),
    here: () => ({ index: state.index, available: state.available }),
    go: index => {
      state.pending = false
      state.follow = false
      state.index = index
      showStep(false)
    },
    pick: text => {
      toEnd()
      pick(text)
    },
    leave: () => {
      toEnd()
      hideMenu()
      compose(false)
    },
    log: () => openLog(),
    frames,
    onOpen: () => {
      setAuto(false)
      setSkipping(false)
      compose(false)
      closePop()
      closeLog()
    },
  })

  // Where the layers in between may go: under the controls (however they wrapped), above the text box and the input.
  // A look or a theme put on from the 主题 window while this is up.
  window.addEventListener('lookchange', () => { if (state.on) requestAnimationFrame(() => { placeLayers(); placeHud() }) })
  function placeLayers() {
    if (root.hidden) return
    clearFaces()
    const composer = $('composer')
    // The input box floats just above the text box.
    stage.style.setProperty('--vn-box-foot', `${root.clientHeight - box.offsetTop + 10}px`)
    const below = controls.offsetTop + controls.offsetHeight
    root.style.setProperty('--vn-above', `${below + 8}px`)
    root.style.setProperty('--vn-controls-wide', `${controls.offsetWidth}px`)
    // A phone on its side: the time box beside the controls if it fits there on one line, else under them.
    const told = [...sign.querySelectorAll('.time-box > *')]
    corner.classList.toggle('low', told.reduce((wide, part) => wide + part.offsetWidth + 10, 40) > root.clientWidth - controls.offsetWidth - 44)
    // What a reply changed pops up on the right: under the HUD, when that is where it stands.
    root.style.setProperty('--vn-notes-top', `${below + 8 + (sideCorner.offsetHeight ? sideCorner.offsetHeight + 8 : 0)}px`)
    const [boxLeft, boxWide] = [placeOf(box).left, box.offsetWidth]
    Object.assign(grip.style, { top: `${box.offsetTop}px`, left: `${boxLeft}px`, width: `${boxWide}px` })
    // The choices also keep clear of the time box (the CG under it may go behind them).
    const signFoot = sign.hidden || !sign.offsetHeight ? 0 : corner.offsetTop + sign.offsetTop + sign.offsetHeight
    const sideFoot = sideCorner.offsetHeight ? sideCorner.offsetTop + sideCorner.offsetHeight : 0
    root.style.setProperty('--vn-menu-top', `${Math.max(below, signFoot, sideFoot) + 8}px`)
    // What is above it stops at the input box, while it is open.
    const inputTop = composer ? composer.getBoundingClientRect().top - root.getBoundingClientRect().top : box.offsetTop
    // 琉璃 with the name out of the box: the choices stay above the name.
    const boxTop = box.offsetTop + (currentLook().nameAt === 'out' && currentLook().look === 'glass' && !plate.hidden ? Math.min(0, plate.offsetTop) : 0)
    const foot = stage.classList.contains('vn-compose') ? Math.min(inputTop, boxTop) : boxTop
    root.style.setProperty('--vn-below', `${root.clientHeight - foot + 10}px`)
  }
  /** Where a node is on the picture, in the picture's own pixels (the page may be zoomed). */
  function placeOf(node) {
    const [box, frame] = [node.getBoundingClientRect(), root.getBoundingClientRect()]
    const scale = frame.height ? root.offsetHeight / frame.height : 1
    return { left: (box.left - frame.left) * scale, right: (box.right - frame.left) * scale, top: (box.top - frame.top) * scale, bottom: (box.bottom - frame.top) * scale }
  }

  /** The faces on the stage, where they stand before the stage is moved. */
  async function facesOnStage() {
    const shown = [...onStage.values()].filter(actor => actor.src)
    const places = await Promise.all(shown.map(actor => headIn(actor.src)))
    // A look may slide the stage over while choosing: only as far as keeps every picture inside the frame.
    const room = roomOnRight(shown, places)
    actors.style.setProperty('--vn-room', `${room}px`)
    const moved = Math.min(((parseFloat(getComputedStyle(actors).getPropertyValue('--stage-x')) || 0) / 100) * actors.offsetWidth, room)
    return shown.flatMap((actor, i) => {
      if (!places[i]) return []
      const { face, ratio } = places[i]
      // The picture as drawn: a narrow window holds a wide one to its max-width, and it shrinks to fit (object-fit:
      // contain) standing at the box's foot, so its top is lower than the box's (立绘大小 and 高低 move the box itself).
      const shown = actor.box.querySelector(':scope > .show') ?? actor.box.querySelector('img')
      const [boxWidth, boxHeight] = [shown?.offsetWidth || actor.box.offsetHeight / ratio, actor.box.offsetHeight]
      const height = Math.min(boxHeight, boxWidth * ratio)
      const width = height / ratio
      const picture = actor.box.offsetTop + (boxHeight - height)
      const [x, y, half] = [moved + actor.box.offsetLeft + (face.x - 0.5) * width, picture + face.y * height, (face.side * height * FACE_SHOWN) / 2]
      return [{ left: x - half, right: x + half, top: y - half, bottom: y + half + half * 0.2, picture }]
    })
  }

  /** How far right the stage can move before someone's picture reaches the right edge (where each stands, not where it is on its way). */
  function roomOnRight(shown, places) {
    const width = actors.offsetWidth
    const edges = shown.flatMap((actor, i) => {
      const image = actor.box.querySelector('img.show') ?? actor.box.querySelector('img')
      const wide = image?.offsetWidth || (places[i] ? actor.box.offsetHeight / places[i].ratio : 0)
      return wide ? [((parseFloat(actor.box.style.getPropertyValue('--x')) || 50) / 100) * width + wide / 2] : []
    })
    return edges.length ? Math.max(0, Math.round(width - Math.max(...edges) - FACE_GAP)) : width
  }

  /** Between `ceiling` and what is over them, how small the people have to stand, and how far up. Smaller keeps the top of the picture where it is. */
  function stageRoom(faces, over, ceiling) {
    const floor = Math.min(...faces.flatMap(face => over.filter(box => face.left < box.right && face.right > box.left).map(box => box.top))) - FACE_GAP
    if (floor === Infinity) return { small: 1, up: 0 }
    const [top, bottom, picture] = [Math.min(...faces.map(face => face.top)), Math.max(...faces.map(face => face.bottom)), Math.min(...faces.map(face => face.picture))]
    const small = Math.min(1, Math.max(SMALLEST_STAGE, (floor - ceiling) / (bottom - top)))
    const up = Math.max(0, Math.min(picture + small * (bottom - picture) - floor, picture + small * (top - picture) - ceiling))
    return { small, up: Math.round(up) }
  }

  /** Where the menu starts as it is laid out (it may be half way through opening), a title or tab standing out of it included. */
  function menuTop() {
    const title = menu.firstElementChild
    return menu.offsetTop + (menu.classList.contains('tight') || !title ? 0 : Math.min(0, title.offsetTop))
  }

  /** The menu over the stage, without its title if that is what it takes to leave a face room. */
  function menuOverFaces(faces, input, under) {
    const box = placeOf(menu)
    menu.classList.remove('tight')
    const whole = menuTop()
    menu.classList.toggle('tight', stageRoom(faces, [{ ...box, top: whole }, ...input], under).small < ROOM_FOR_TITLE)
    const top = menuTop()
    // Writing an action in a small window: the choices wait until the input is put away.
    if (input.length && stageRoom(faces, [{ ...box, top }, ...input], under).small <= SMALLEST_STAGE) menu.classList.add('away')
    return { ...box, top }
  }

  // What opens over the stage has its turn first: the people move aside from the corner, then fit under the controls and over the menu.
  let facesAsked = 0
  async function clearFaces() {
    const asked = ++facesAsked
    const faces = await facesOnStage()
    if (asked !== facesAsked || !state.on) return
    const under = controls.offsetTop + controls.offsetHeight + FACE_GAP
    const input = stage.classList.contains('vn-compose') ? [placeOf($('composer'))] : []
    // A box the player made taller, or filled line after line, may reach a face; as the look has it, it never did.
    const talker = boxGrown() && !root.classList.contains('choosing') ? [placeOf(box)] : []
    if (!input.length) menu.classList.remove('away')
    const overAt = height => [...(menu.hidden || !menu.offsetParent ? [] : [menuOverFaces(faces, input, height)]), ...input, ...talker]
    let over = overAt(under)
    let ceiling = under
    let room = faces.length ? stageRoom(faces, over, ceiling) : { small: 1, up: 0 }
    let aside = 0
    if (faces.length === 1) {
      const [face, box] = [faces[0], placeOf(corner)]
      const topAt = face.picture + room.small * (face.top - face.picture) - room.up
      if (face.left < box.right && face.right > box.left && topAt < box.bottom && box.bottom > box.top) {
        aside = Math.round(Math.max(0, Math.min(box.right - face.left + FACE_GAP, root.offsetWidth - face.right - FACE_GAP)))
        if (face.left + aside < box.right) {
          ceiling = box.bottom + FACE_GAP
          over = overAt(ceiling)
          room = stageRoom(faces, over, ceiling)
        }
      }
    }
    actors.style.setProperty('--vn-up', `${room.up}px`)
    actors.style.setProperty('--vn-aside', `${aside}px`)
    actors.style.setProperty('--vn-small', String(room.small))
    actors.style.setProperty('--vn-small-at', `${faces.length ? Math.min(...faces.map(face => face.picture)) : 0}px`)
  }

  // Measured on their way to another place, they are measured again once there.
  actors.addEventListener('transitionend', event => {
    if (event.propertyName === 'left') clearFaces()
  })

  // A big 立绘 reaches past the frame: a focus or a key never scrolls the frame after it (old WebViews have no overflow: clip).
  root.addEventListener('scroll', () => {
    if (root.scrollLeft || root.scrollTop) root.scrollTo(0, 0)
  })
  const layout = new ResizeObserver(() => {
    placeSide()
    placeHud()
    fitChoices()
    fitFlow()
    hud.refit()
  })
  for (const node of [root, controls, box, sign, sideCorner, $('composer')]) if (node) layout.observe(node)
  // The keyboard moves the input without changing the size of anything.
  window.visualViewport?.addEventListener('resize', () => requestAnimationFrame(placeLayers))

  voice.addEventListener('click', event => {
    event.stopPropagation()
    deps.toggleReading?.()
  })
  document.addEventListener('cicatavern:reading', event => {
    const reading = event.detail?.state ?? ''
    voice.hidden = !reading || !state.on
    voice.dataset.state = reading
  })

  // 收起, above the input box (the only way to put it away on a phone).
  $('composer')?.prepend(el('button', { type: 'button', class: 'btn small vn-compose-close', text: t`收起`, title: t`收起输入框（Esc）`, onclick: () => compose(false) }))

  // ─── Fullscreen: the stage fills the window (side panels and top bar out of the way), and the
  // screen too where the browser allows it (not iPhone Safari, not every embedded view).
  let screenFull = false
  function setFull(on) {
    stage.classList.toggle('vn-full', on)
    fullButton.classList.toggle('on', on)
    fullButton.setAttribute('aria-pressed', String(on))
    deps.setScreenFull?.(on)
    if (on) stage.requestFullscreen?.().catch(() => {})
    else if (document.fullscreenElement === stage) document.exitFullscreen?.().catch(() => {})
  }
  const toggleFullscreen = () => setFull(!stage.classList.contains('vn-full'))
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement === stage) screenFull = true
    else if (screenFull) {
      // Left with Esc or the browser's own control: the window goes back to normal too.
      screenFull = false
      if (stage.classList.contains('vn-full')) setFull(false)
    }
  })

  function renderSpeed() {
    speedButton.textContent = t`速度：${SPEED_LABEL[prefs.speed]}`
  }
  renderSpeed()

  /** The first time: 朗读 and 配图 start as the transcript has them. */
  function quickDefaults() {
    if (prefs.read !== undefined) return
    const flags = deps.mediaFlags?.()
    if (!flags) return
    prefs.read = Boolean(flags.read)
    prefs.image = Boolean(flags.image)
    remember(PREFS_KEY, prefs)
  }

  function renderQuick() {
    for (const [button, on] of [[readButton, prefs.read], [imageButton, prefs.image]]) {
      button.classList.toggle('on', Boolean(on))
      button.setAttribute('aria-pressed', String(Boolean(on)))
    }
    renderPopOwn()
  }

  function setQuick(key, on) {
    prefs[key] = on
    remember(PREFS_KEY, prefs)
    renderQuick()
    if (key === 'read') {
      state.readId = null
      if (on) readStep()
      else if (state.reading) {
        setReading(false)
        deps.stopReading?.()
      }
      readAhead()
    }
  }

  // ─── 朗读 / 配图 settings (▾) ──────────────────────────────────────
  const popOwn = el('div', { class: 'vn-pop-own' })
  const popShared = el('div', { class: 'vn-pop-shared' })
  // Going on to the settings window: this menu is done.
  popShared.addEventListener('click', event => {
    if (event.target.closest('[data-settings]')) closePop()
  })

  function togglePop(kind) {
    if (!pop.hidden && popKind === kind) return closePop()
    openPop(kind)
  }

  function openPop(kind) {
    // Drawn again after a change in it: the keyboard stays on what it was on.
    const held = !pop.hidden && popKind === kind && pop.contains(document.activeElement) ? nameOf(document.activeElement) : ''
    popKind = kind
    const close = el('button', { type: 'button', class: 'vn-btn', text: '×', title: t`关闭（Esc）`, onclick: closePop })
    if (kind === 'hud') {
      pop.setAttribute('aria-label', t`HUD 设置`)
      // Drawn again after each change: the list stays where it was scrolled to.
      const kept = pop.dataset.kind === kind ? pop.scrollTop : 0
      requestAnimationFrame(() => {
        if (popKind === 'hud') pop.scrollTop = kept
      })
      pop.replaceChildren(el('div', { class: 'vn-pop-head' }, [el('b', { text: t`HUD` }), close]), el('div', { class: 'vn-pop-own vn-hud-settings' }, hud.settings(() => openPop('hud'))))
    } else if (kind === 'game' || kind === 'view' || kind === 'quick') {
      const [name, buttons] = { game: [t`游戏`, gameControls], view: [t`界面`, [...viewControls]], quick: [t`更多操作`, quickControls.filter(b => !['log', 'auto', 'skip'].includes(b.dataset.op))] }[kind]
      // 全文 has no button of its own on a phone: it is among what 琉璃 has behind ⋯, and the other looks in 界面.
      if (kind === 'view' && narrow() && currentLook().look !== 'glass') buttons.unshift(pageControl)
      pop.setAttribute('aria-label', name)
      pop.replaceChildren(el('div', { class: 'vn-pop-head' }, [el('b', { text: name }), close]), el('div', { class: 'vn-more-grid' }, buttons.filter(b => !b.hidden).map(proxyOf)))
      // What plugins and the card put by the input box, which is away in here: each one's under its name.
      let grid = null
      for (const entry of kind === 'game' ? deps.frameMenu?.() ?? [] : []) {
        if (entry.header) pop.append(el('p', { class: 'vn-pop-from', text: entry.header }), grid = el('div', { class: 'vn-more-grid' }))
        else grid.append(control(entry.label, entry.sub, () => {
          closePop()
          entry.onClick()
        }))
      }
    } else if (kind === 'box') {
      pop.setAttribute('aria-label', t`对话框`)
      pop.replaceChildren(el('div', { class: 'vn-pop-head' }, [el('b', { text: t`对话框` }), close]), el('div', { class: 'vn-pop-own' }, boxRows()))
    } else if (kind === 'look') {
      pop.setAttribute('aria-label', t`主题`)
      pop.replaceChildren(el('div', { class: 'vn-pop-head' }, [el('b', { text: t`主题` }), close]), el('div', { class: 'vn-pop-own' }, lookRows()))
    } else if (kind === 'sound') {
      pop.setAttribute('aria-label', t`声音设置`)
      pop.replaceChildren(el('div', { class: 'vn-pop-head' }, [el('b', { text: t`声音` }), close]), el('div', { class: 'vn-pop-own vn-sound' }, soundRows()))
    } else {
      const tabs = el('div', { class: 'seg' }, [['voice', t`朗读`], ['image', t`配图`]].map(([value, text]) => {
        const b = el('button', { type: 'button', 'aria-pressed': String(kind === value), text })
        b.addEventListener('click', () => openPop(value))
        return b
      }))
      pop.setAttribute('aria-label', kind === 'voice' ? t`朗读设置` : t`配图设置`)
      pop.replaceChildren(el('div', { class: 'vn-pop-head' }, [tabs, close]), popOwn, popShared)
      renderPopOwn()
    }
    // Just below the controls, wherever they wrapped to (on a phone it rises from the foot instead).
    placeLayers()
    // Never over what it is setting: the HUD on the right has it on the left.
    pop.classList.toggle('aside', kind === 'hud' && prefs.hudSide === 'right')
    pop.dataset.kind = kind
    pop.hidden = false
    scrim.hidden = false
    if (held) [...pop.querySelectorAll('button, select, input')].find(node => nameOf(node) === held)?.focus({ preventScroll: true })
    for (const [button, which] of [[readMore, 'voice'], [imageMore, 'image'], [gameMenu, 'game'], [viewMenu, 'view'], [soundControl, 'sound']]) button.classList.toggle('open', kind === which)
    if (kind !== 'voice' && kind !== 'image') return
    if (deps.fillQuick) deps.fillQuick(popShared, kind)
    else popShared.replaceChildren()
  }

  const nameOf = node => node.getAttribute('aria-label') ?? node.textContent

  /** 主题: the looks, the colours of the one chosen, and how far 撞色 washes the scene. */
  function lookRows() {
    const now = currentLook()
    const choose = patch => {
      setLook(patch)
      placeLayers()
      openPop('look')
    }
    const hints = lookHints()
    const cards = el('div', { class: 'vn-look-cards' }, Object.entries(lookNames()).map(([look, name]) => {
      const b = el('button', { type: 'button', class: `vn-look-card ${look}`, 'aria-pressed': String(look === now.look && !currentVnTheme()) }, [el('b', { text: name }), el('small', { text: hints[look] })])
      b.addEventListener('click', () => choose({ look }))
      return b
    }))
    const names = paletteNames()
    const palettes = palettesOf(now.look).map(palette => {
      const b = el('button', { type: 'button', 'aria-pressed': String(palette === now.palette), text: names[palette] })
      b.addEventListener('click', () => choose({ palette }))
      return b
    })
    const row = (label, control) => el('label', { class: 'vn-pop-row' }, [el('span', { text: label }), control])
    const strength = el('input', { type: 'range', min: 0, max: 100, step: 5, value: now.strength })
    const shown = el('b', { text: `${now.strength}%` })
    strength.addEventListener('input', () => {
      setLook({ strength: Number(strength.value) })
      shown.textContent = `${strength.value}%`
    })
    // 技能特写: a skill with its own picture cuts to it in a fight.
    const cutIns = el('input', { type: 'checkbox', checked: now.cutIns !== false, 'aria-label': t`技能特写` })
    cutIns.addEventListener('change', () => setLook({ cutIns: cutIns.checked }))
    // 立绘白边: 简约's alone (怀旧游戏机 always has it, the other two never).
    const outline = el('input', { type: 'checkbox', checked: now.outline === true, 'aria-label': t`立绘白边` })
    outline.addEventListener('change', () => setLook({ outline: outline.checked }))
    // 液态感: the same one as in 主题 → 琉璃. The page follows the finger, and it is kept when let go.
    const liquid = el('input', { type: 'range', min: 0, max: 100, step: 5, value: deps.liquid?.() ?? 60, 'aria-label': t`液态感` })
    const liquidShown = el('b', { text: `${liquid.value}%` })
    liquid.addEventListener('input', () => {
      root.ownerDocument.documentElement.style.setProperty('--liquid', String(liquid.value / 100))
      liquidShown.textContent = `${liquid.value}%`
    })
    liquid.addEventListener('change', () => deps.setLiquid?.(Number(liquid.value)))
    const worn = currentVnTheme()
    return [
      cards,
      worn ? el('p', { class: 'hint', text: t`现在穿的是主题「${worn.name}」。点上面任意一套就换回去；在左栏「主题 → 我的主题」里换别的。` }) : null,
      palettes.length && !worn ? el('div', { class: 'vn-pop-row' }, [el('span', { text: t`配色` }), el('div', { class: 'seg' }, palettes)]) : null,
      now.look === 'bold' ? row(t`场景滤镜`, el('span', { class: 'vn-look-strength' }, [strength, shown])) : null,
      now.look === 'plain' ? row(t`立绘白边`, outline) : null,
      now.look === 'glass' ? row(t`液态感`, el('span', { class: 'vn-look-strength' }, [liquid, liquidShown])) : null,
      now.look === 'glass' ? nameRow(choose) : null,
      row(t`技能特写`, cutIns),
    ].filter(Boolean)
  }

  /** 琉璃: where the name stands, in 主题 and in 对话框 alike. */
  const nameRow = choose => el('div', { class: `vn-pop-row${flowing() ? ' off' : ''}` }, [
    el('span', {}, [t`名字`, flowing() ? el('small', { text: t`接着写时名字写在句首` }) : null]),
    el('div', { class: 'seg' }, Object.entries(namePlaces()).map(([place, name]) => el('button', { type: 'button', disabled: flowing(), 'aria-pressed': String(place === (currentLook().nameAt ?? 'in')), text: name, onclick: () => choose({ nameAt: place }) }))),
  ])

  // ─── 对话框: how big it is, and how much it shows at once ───────────
  const flowing = () => prefs.boxFlow === 'flow'
  const boxGrown = () => flowing() || percentOf(prefs.boxHeight, BOX_HEIGHT) !== null

  /** The player's choices on the page: each left as the look has it until it is made. */
  function drawBox() {
    const [height, width, type] = [percentOf(prefs.boxHeight, BOX_HEIGHT), percentOf(prefs.boxWidth, BOX_WIDTH), percentOf(prefs.boxType, BOX_TYPE)]
    root.classList.toggle('vn-tall', height !== null)
    root.classList.toggle('vn-wide', width !== null)
    root.classList.toggle('vn-flowing', flowing())
    for (const [name, value] of [['--vn-box-h', height === null ? '' : `${height}%`], ['--vn-box-w', width === null ? '' : `${width}%`], ['--vn-type', type === null ? '' : String(type / 100)]]) {
      if (value) root.style.setProperty(name, value)
      else root.style.removeProperty(name)
    }
  }

  function setBox(patch, kept = true) {
    Object.assign(prefs, patch)
    if (kept) remember(PREFS_KEY, prefs)
    drawBox()
    placeSide()
    placeHud()
    if (state.on && 'boxFlow' in patch) redrawLine()
    else fitFlow()
  }

  /** The line on screen drawn again where it stands, with nothing played or read a second time. */
  function redrawLine() {
    const step = state.steps[state.index]
    if (step?.type !== 'line') return
    if (state.phase === 'typing') {
      cancelTyping()
      lineShown()
    }
    writeLine(step)
    drawPlate(step)
    if (!menu.hidden) showLast()
  }

  function boxRows() {
    const shown = percent => (percent === null ? t`默认` : `${percent}%`)
    const now = { height: percentOf(prefs.boxHeight, BOX_HEIGHT), width: percentOf(prefs.boxWidth, BOX_WIDTH) }
    const drawn = (share, range) => Math.min(range.max, Math.max(range.min, Math.round(share * 100)))
    const flow = { line: t`一句`, flow: t`接着写` }
    return [
      el('div', { class: 'vn-pop-row' }, [el('span', { text: t`每次显示` }), el('div', { class: 'seg', role: 'group', 'aria-label': t`每次显示` }, Object.entries(flow).map(([value, text]) => el('button', { type: 'button', 'aria-pressed': String((flowing() ? 'flow' : 'line') === value), text, onclick: () => {
        setBox({ boxFlow: value })
        openPop('box')
      } })))]),
      el('p', { class: 'hint', text: t`接着写：新的一句接在前面的下面，写满一框再翻页。朗读、立绘、存档还是一句一句地走。` }),
      peekSlider({ name: t`高度`, hint: narrow() ? t`占画面的多少` : t`也能拖框的上边缘`, ...BOX_HEIGHT, home: null, value: now.height, at: drawn(box.offsetHeight / Math.max(1, root.clientHeight), BOX_HEIGHT), text: shown, undo: t`回到默认高度`, set: (value, kept) => setBox({ boxHeight: value }, kept) }),
      narrow() ? null : peekSlider({ name: t`宽度`, hint: t`占画面的多少`, ...BOX_WIDTH, home: null, value: now.width, at: drawn(box.offsetWidth / Math.max(1, root.clientWidth), BOX_WIDTH), text: shown, undo: t`回到默认宽度`, set: (value, kept) => setBox({ boxWidth: value }, kept) }),
      peekSlider({ name: t`字号`, hint: t`只管视觉小说`, ...BOX_TYPE, home: 100, value: percentOf(prefs.boxType, BOX_TYPE) ?? 100, text: value => `${value}%`, undo: t`回到默认字号（100%）`, set: (value, kept) => setBox({ boxType: value === 100 ? null : value }, kept) }),
      // Only a phone is held on its side.
      narrow() ? el('div', { class: 'vn-pop-row' }, [el('span', {}, [t`手机横屏`, el('small', { text: t`横过来拿时怎么排` })]), el('div', { class: 'seg', role: 'group', 'aria-label': t`手机横屏` }, [[false, t`居中`], [true, t`人物在左`]].map(([side, text]) => el('button', { type: 'button', 'aria-pressed': String((prefs.boxSide === true) === side), text, onclick: () => {
        setBox({ boxSide: side })
        openPop('box')
      } })))]) : null,
      currentLook().look === 'glass' ? nameRow(patch => {
        setLook(patch)
        placeLayers()
        openPop('box')
      }) : null,
    ].filter(Boolean)
  }

  // Its upper edge dragged: the box follows, the people with it.
  grip.addEventListener('pointerdown', event => {
    if (event.button > 0) return
    event.preventDefault()
    grip.setPointerCapture(event.pointerId)
    const before = prefs.boxHeight ?? null
    let moved = false
    const { bottom } = placeOf(box)
    const move = at => {
      if (!moved && Math.abs(at.clientY - event.clientY) < 3) return
      moved = true
      root.classList.add('vn-sizing')
      const frame = root.getBoundingClientRect()
      const y = (at.clientY - frame.top) * (root.offsetHeight / Math.max(1, frame.height))
      setBox({ boxHeight: percentOf(((bottom - y) / Math.max(1, root.clientHeight)) * 100, BOX_HEIGHT) }, false)
    }
    const end = ended => {
      grip.removeEventListener('pointermove', move)
      for (const type of ['pointerup', 'pointercancel']) grip.removeEventListener(type, end)
      root.classList.remove('vn-sizing')
      if (moved) setBox({ boxHeight: ended.type === 'pointerup' ? prefs.boxHeight : before })
    }
    grip.addEventListener('pointermove', move)
    for (const type of ['pointerup', 'pointercancel']) grip.addEventListener(type, end)
  })
  grip.addEventListener('dblclick', () => setBox({ boxHeight: null }))

  /** A phone on its side (style.css): the people on the left and the box on the right, if chosen; the choices always have the right. */
  const placeSide = () => stage.classList.toggle('vn-aside', matchMedia(zoomedQuery('(orientation: landscape) and (max-height: 520px)')).matches && (prefs.boxSide === true || root.classList.contains('choosing')))

  /** The HUD in the corner the player gave it. */
  function placeHud() {
    // 人物在左 on a phone on its side has the time box on the right already: the HUD stands under it there, whichever was chosen.
    const right = prefs.hudSide === 'right' && !(prefs.boxSide === true && matchMedia(zoomedQuery('(orientation: landscape) and (max-height: 520px)')).matches)
    if (right && hud.box.parentElement !== sideCorner) sideCorner.append(hud.box)
    else if (!right && hud.box.parentElement !== corner) sign.after(hud.box)
    placeLayers()
  }

  /** 游戏's or 界面's menu: a control, as it is now. */
  function proxyOf(button) {
    const proxy = el('button', { type: 'button', class: 'vn-btn', title: button.title, text: button.textContent })
    proxy.classList.toggle('on', button.classList.contains('on'))
    proxy.addEventListener('click', event => {
      event.stopPropagation()
      // 速度 changes in place; the rest open something or leave, so the menu goes first.
      if (button === speedButton) {
        button.click()
        return openPop('view')
      }
      closePop()
      button.click()
    })
    return proxy
  }

  function closePop() {
    pop.hidden = true
    scrim.hidden = true
    sizing?.()
    popKind = null
    for (const button of [readMore, imageMore, gameMenu, viewMenu, soundControl]) button.classList.remove('open')
  }

  /** 声音: 音乐, 音效 and 环境音 are the rules' (web/game-sound.js), 语音 this mode's 朗读; each with its switch and its volume. */
  function soundRows() {
    const row = (label, hint, { on, level, off = false, toggle, change, done }) => {
      const tick = el('input', { type: 'checkbox', class: 'switch', checked: on, disabled: off, 'aria-label': label })
      const slider = el('input', { type: 'range', min: 0, max: 100, value: Math.round(level * 100), disabled: off, 'aria-label': t`${label}音量` })
      const shown = el('span', { class: 'vn-sound-level', text: `${Math.round(level * 100)}%` })
      tick.addEventListener('change', () => {
        toggle(tick.checked)
        openPop('sound')
      })
      slider.addEventListener('input', () => {
        shown.textContent = `${slider.value}%`
        change(Number(slider.value) / 100)
      })
      if (done) slider.addEventListener('change', done)
      return el('div', { class: 'vn-sound-row' }, [el('span', { class: 'vn-sound-name' }, [label, el('small', { text: hint })]), tick, slider, shown])
    }
    const sound = deps.sound?.() ?? null
    const now = sound?.prefs()
    const layer = (id, label, hint, done) => row(label, hint, {
      on: Boolean(now?.on && !now.off.includes(id) && now[id]),
      level: now?.[id] ?? 0,
      off: !sound,
      // Music starts silent, waiting to be asked for: asked for, it has to be heard.
      toggle: on => sound.setPrefs(on ? { on: true, off: now.off.filter(item => item !== id), ...(now[id] ? {} : { [id]: SOUND_FIRST }) } : { off: [...now.off, id] }),
      change: value => sound.setPrefs({ [id]: value }),
      done,
    })
    return [
      layer('music', t`音乐`, t`你上传的背景音乐`),
      layer('effects', t`音效`, t`掷骰、命中、治疗、胜负`, () => sound?.play('hit')),
      layer('ambience', t`环境音`, t`跟着天气的雨、风、雷`),
      row(t`语音`, t`逐句朗读`, { on: Boolean(prefs.read), level: deps.voiceVolume?.() ?? 1, toggle: on => setQuick('read', on), change: value => deps.setVoiceVolume?.(value) }),
      sound
        ? el('button', { type: 'button', class: 'btn small', text: t`管理背景音乐`, onclick: () => {
          closePop()
          deps.openBag('sound')
        } })
        : el('p', { class: 'hint', text: t`音乐、音效和环境音要打开这张卡的游戏规则才有。` }),
    ]
  }

  /** A way to the 场景 or 立绘 window, at the top of 配图's menu. */
  function artPage(tab, name, hint) {
    const go = el('button', { type: 'button', class: 'vn-pop-page' }, [el('b', { text: name }), el('small', { text: hint })])
    go.addEventListener('click', event => {
      event.stopPropagation()
      closePop()
      openLibrary(tab)
    })
    return go
  }

  /** A card's 立绘 choice changed: the line on screen shows it at once. */
  function setStage(patch) {
    stageChoices[state.cardId] = { ...stageOf(state.cardId), ...patch }
    remember(STAGE_KEY, stageChoices)
    cast.missing = null
    drawChip()
    renderPopOwn()
    drawStage()
  }

  /** 立绘 in the 配图 menu: whether they show, whether speaking brings someone on, and who stays there. */
  function stageRows(switchRow) {
    const cardId = state.cardId
    if (!cardId) return []
    const choice = stageOf(cardId)
    const rows = [switchRow(t`显示立绘`, !choice.off, on => setStage({ off: !on }), t`关掉后只看背景和文字（这张卡记住）`)]
    if (choice.off) return rows
    rows.push(spriteSizeRow(), spriteYRow())
    rows.push(switchRow(t`自动识别出场角色`, !choice.manual, on => setStage({ manual: !on }), t`谁说话谁上场；关掉后台上只有常驻角色`))
    // The player too: never on the stage by themselves, but there when chosen here (a cast that likes to see them), or
    // stepping on as they speak with 你说话时也上台.
    const me = state.names.find(entry => entry.player)
    if (me && !choice.manual) rows.push(switchRow(t`你说话时也上台`, choice.player, on => setStage({ player: on }), t`你说话时你的立绘也上场，和别的角色一样；要角色名册里有你自己的立绘`))
    const people = [...state.names.filter(entry => !entry.player), ...state.names.filter(entry => entry.player)]
    if (!people.length) return rows
    const fixed = choice.fixed ?? []
    const list = cast.lists.get(cardId)
    if (!list) spritesOf(cardId).then(() => renderPopOwn())
    const buttons = people.map(entry => {
      const held = fixed.includes(entry.name)
      const bare = list && !spriteSources(cardId, entry, list).length
      const title = bare ? t`还没有立绘，画好才能上台` : entry.player ? t`你自己：选上就一直站在台上；只想说话时上台，打开上面的「你说话时也上台」` : ''
      const b = el('button', { type: 'button', 'aria-pressed': String(held), title }, [entry.name, entry.player ? el('small', { text: t`你` }) : null, bare ? el('small', { text: t`无立绘` }) : null].filter(Boolean))
      b.addEventListener('click', () => setStage({ fixed: held ? fixed.filter(name => name !== entry.name) : [...fixed, entry.name] }))
      return b
    })
    rows.push(el('div', { class: 'vn-pop-cast' }, [
      el('span', {}, [t`常驻角色`, el('small', { text: choice.manual && !fixed.length ? t`还没选：台上不会有人` : t`一直站在台上，电脑最多三人，手机两人` })]),
      el('div', { class: 'vn-pop-cast-list' }, buttons),
    ]))
    return rows
  }

  /** 立绘大小: a slider the stage follows as it moves; the menu fades while it is held, so the people behind it show. */
  function spriteSizeRow() {
    const empty = !actors.querySelector('.vn-actor.show')
    return stageSlider({
      name: t`立绘大小`,
      hint: empty ? t`台上有人时拖动能直接看到效果；所有卡通用，这台设备记住` : t`拖动时台上的立绘跟着变；所有卡通用，这台设备记住`,
      range: SPRITE_SIZE, base: 1, of: spriteSizeOf, key: 'spriteSize', property: '--vn-sprite',
      text: percent => `${percent}%`,
      undo: t`回到默认大小（100%）`,
    })
  }

  /** 立绘高低: the same, up or down. */
  function spriteYRow() {
    return stageSlider({
      name: t`立绘高低`,
      hint: t`往右抬高，往左放低；所有卡通用，这台设备记住`,
      range: SPRITE_Y, base: 0, of: spriteYOf, key: 'spriteY', property: '--vn-sprite-y',
      text: percent => (percent > 0 ? `+${percent}%` : `${percent}%`),
      undo: t`回到原来的高度`,
    })
  }

  /** One of the 立绘 sliders: the stage follows as it moves, kept for every card on this device. */
  function stageSlider({ name, hint, range, base, of, key, property, text, undo }) {
    const hundred = value => Math.round(value * 100)
    return peekSlider({
      name, hint, min: hundred(range.min), max: hundred(range.max), step: hundred(range.step), home: hundred(base), value: hundred(of(prefs[key])), text, undo,
      set: (percent, keep) => {
        const value = of(percent / 100)
        prefs[key] = value
        root.style.setProperty(property, String(value))
        clearFaces()
        if (keep) remember(PREFS_KEY, prefs)
      },
    })
  }

  /**
   * A slider of a menu that fades while it is held, so what it changes is seen behind.
   * @param options.value - where it is now; `home`, where 还原 takes it. Either may be null: nothing chosen, the slider
   *   standing at `at`, what is on screen.
   * @param options.set - (value, kept): as it moves, then once more when it is let go (kept).
   */
  function peekSlider({ name, hint, min, max, step, home, value, at = value, text, undo, set: apply }) {
    const slider = el('input', { type: 'range', min, max, step, value: value ?? at, 'aria-label': name })
    const shown = el('span', { class: 'vn-sound-level', text: text(value) })
    // 重置 at the default only goes invisible: its column stays, so the slider never moves under the finger.
    const reset = el('button', { type: 'button', class: `btn small ghost${value === home ? ' off' : ''}`, text: t`重置`, disabled: value === home, title: undo })
    const set = (to, keep) => {
      shown.textContent = text(to)
      reset.disabled = to === home
      reset.classList.toggle('off', reset.disabled)
      apply(to, keep)
    }
    // Held: the menu fades to this row and the stage follows at once (no easing on the fit). Letting go anywhere, or the
    // window losing focus, ends it: the slider's own pointerup never comes if it was redrawn or the pointer left it.
    const row = el('div', { class: 'vn-size-row' }, [el('span', { class: 'vn-sound-name' }, [name, el('small', { text: hint })]), slider, shown, reset])
    const hold = () => {
      if (sizing) return
      const done = () => {
        if (sizing !== done) return
        sizing = null
        for (const type of ['pointerup', 'pointercancel']) window.removeEventListener(type, done, true)
        window.removeEventListener('blur', done)
        pop.classList.remove('peek')
        scrim.classList.remove('peek')
        row.classList.remove('held')
        root.classList.remove('vn-sizing')
        if (popStale) {
          popStale = false
          renderPopOwn()
        }
      }
      sizing = done
      for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, done, true)
      window.addEventListener('blur', done)
      pop.classList.add('peek')
      scrim.classList.add('peek')
      row.classList.add('held')
      root.classList.add('vn-sizing')
    }
    slider.addEventListener('input', () => set(Number(slider.value), false))
    slider.addEventListener('change', () => set(Number(slider.value), true))
    slider.addEventListener('pointerdown', hold)
    reset.addEventListener('click', event => {
      event.stopPropagation()
      slider.value = home ?? at
      set(home, true)
    })
    return row
  }

  /** This mode's own switches at the top of the menu, as they are now. */
  function renderPopOwn() {
    if (popKind !== 'voice' && popKind !== 'image') return
    if (sizing) {
      popStale = true
      return
    }
    const switchRow = (text, on, onChange, hint) => {
      const input = el('input', { type: 'checkbox', class: 'switch', checked: Boolean(on) })
      input.addEventListener('change', () => onChange(input.checked))
      return el('label', { class: 'vn-pop-switch' }, [el('span', {}, [text, el('small', { text: hint })]), input])
    }
    const aheadChanged = () => {
      renderPopOwn()
      readAhead()
    }
    popOwn.replaceChildren(...(popKind === 'voice'
      ? [
          switchRow(t`逐句朗读`, prefs.read, on => setQuick('read', on), t`每显示一句读一句`),
          switchRow(t`自动翻页`, state.auto, on => setAuto(on), t`读完一句接着下一句（A）`),
          artMode('readAhead', t`提前合成后面的：`, aheadChanged, READ_AHEAD),
          el('p', { class: 'hint', text: t`读这一句时先把后面的合成好，句子之间少等；后面的句子很短时会多备几句。用云端音色时，提前合成了但没听到的句子也会计费。` }),
          ...(prefs.readAhead === '0' ? [] : [
            artMode('readAtOnce', t`同时合成：`, aheadChanged, READ_AT_ONCE),
            el('p', { class: 'hint', text: t`句子之间还是要等，再打开同时合成。有的服务限制同时合成的数量，常报错就关掉。` }),
          ]),
        ]
      : [
          switchRow(t`新回复自动配图`, prefs.image, on => setQuick('image', on), t`画好后在左上角点开看`),
          switchRow(t`配图在剧情里出现`, prefs.pictures, on => {
            prefs.pictures = on
            remember(PREFS_KEY, prefs)
            drawStepPicture()
          }, t`念到画的那一句，图占满画面，念完退回`),
          artMode('newScene', t`到了新地点：`, renderPopOwn),
          artMode('newSprite', t`没有立绘的角色说话时：`, renderPopOwn),
          ...stageRows(switchRow),
        ]))
    if (popKind === 'image') popOwn.prepend(el('div', { class: 'vn-pop-pages' }, [artPage('scenes', t`场景`, t`这张卡的背景图，也可以自己挑一张`), artPage('sprites', t`立绘`, t`角色说话时显示的立绘`), artPage('cgs', 'CG', t`卡自带的 CG，剧情到了就全屏放`)]))
  }

  // ─── Saves (web/vn-saves.js): the line on screen, and getting back to it ──
  const saves = initVnSaves({
    api, el, toast, guard,
    // What a save keeps: the reply and the line in it, where and when, a picture of the stage.
    current: () => {
      const chat = getChat()
      const step = state.steps[state.index]
      if (!chat || !state.node || state.streaming || !step) return null
      const where = state.stepWhere ?? latestPlace(chat.path)
      return {
        cardId: chat.cardId, chatId: chat.id, chatTitle: chat.title ?? '', nodeId: state.node.id, line: state.index,
        place: where?.place ?? '', time: where?.time ?? '', text: `${step.speaker ? t`${shownName(step.speaker)}：` : ''}${step.plain ?? ''}`.slice(0, 80),
      }
    },
    snapshot: () => snapshot(),
    cardId: () => state.cardId,
    busy: () => isGenerating(),
    // A save's reply opened (its chat, its branch), then its line once that reply is on screen.
    open: async (save, chat) => {
      state.jump = { key: `${save.chatId}:${save.nodeId}`, line: save.line, at: Date.now() }
      await deps.showChat(chat)
    },
  })

  /** The stage as a small picture for a save: the background, then whoever stands there. */
  async function snapshot() {
    const width = 384
    const height = Math.round(width * Math.min(0.75, Math.max(0.42, root.clientHeight / Math.max(1, root.clientWidth))))
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const context = canvas.getContext('2d')
    context.fillStyle = getComputedStyle(root).getPropertyValue('--bg') || '#222'
    context.fillRect(0, 0, width, height)
    const load = src => new Promise(resolve => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => resolve(null)
      image.src = src
    })
    const back = bg.dataset.url ? await load(bg.dataset.url) : null
    if (back) {
      const scale = Math.max(width / back.width, height / back.height)
      context.drawImage(back, (width - back.width * scale) / 2, (height - back.height * scale) / 2, back.width * scale, back.height * scale)
    }
    for (const box of actors.querySelectorAll('.vn-actor.show')) {
      const shown = box.querySelector(':scope > .show')
      const face = shown?.still ?? shown
      if (!face?.naturalHeight) continue
      const h = height * 0.86 * spriteSizeOf(prefs.spriteSize)
      const w = face.naturalWidth * (h / face.naturalHeight)
      const x = (parseFloat(box.style.getPropertyValue('--x')) || 50) / 100 * width
      context.globalAlpha = box.classList.contains('idle') ? 0.75 : 1
      context.drawImage(face, x - w / 2, height - Math.min(h, height * 0.86) - height * 0.86 * spriteYOf(prefs.spriteY), w, h)
      context.globalAlpha = 1
    }
    return canvas.toDataURL('image/jpeg', 0.78)
  }

  // ─── On / off per card ─────────────────────────────────────────────
  const cardsOn = () => new Set(recall(MODE_KEY, []))
  const isOn = cardId => Boolean(cardId) && cardsOn().has(cardId)
  function setOn(cardId, on) {
    if (!cardId) return
    const set = cardsOn()
    if (on) set.add(cardId)
    else set.delete(cardId)
    remember(MODE_KEY, [...set])
    render(getChat())
    deps.modeChanged?.()
  }
  toggle?.addEventListener('click', guard(async () => {
    remember(TRIED_KEY, true)
    toggle.classList.remove('fresh')
    const chat = getChat()
    if (!chat) return
    if (isOn(chat.cardId)) return exitMode()
    if (chat.book && deps.beforeBook && (!(await deps.beforeBook(chat)) || getChat()?.id !== chat.id)) return
    setOn(chat.cardId, true)
    offerPreset(chat).then(() => offerRules(chat))
  }))

  /**
   * Out of the mode (退出, the switch): what is still being drawn for it stops (its errors with it), and the
   * preset the chat took on the way in may go back.
   */
  function exitMode() {
    const chat = getChat()
    const cardId = chat?.cardId ?? state.cardId
    if (!cardId) return
    setOn(cardId, false)
    const stopped = stopDrawing(cardId)
    if (stopped) toast(t`退出了视觉小说模式，还没画完的 ${stopped} 张图停下了`, 3000)
    if (chat) offerPresetBack(chat)
  }

  /** Stops the backgrounds and 立绘 drawn or waiting for a card. Not counted as failed: drawn again next time as before. → how many. */
  function stopDrawing(cardId) {
    const waiting = art.queue.get(cardId) ?? []
    const running = art.jobs.get(cardId)
    art.queue.delete(cardId)
    if (running) {
      running.dropped = true
      running.controller.abort()
    }
    if (art.error?.cardId === cardId) art.error = null
    drawChip()
    return waiting.length + (running ? 1 : 0)
  }

  /** The chat took the 视觉小说预设 on the way in (offerPreset) and still has it: offer the one it had. */
  function offerPresetBack(chat) {
    const before = recall(PRESET_BEFORE_KEY, {})
    const was = before[chat.id]
    if (!was) return
    // Another window in the way: asked the next time out, not forgotten.
    if (chat.presetId === VN_ID && deps.usePreset && document.querySelector('dialog[open]')) return
    delete before[chat.id]
    remember(PRESET_BEFORE_KEY, before)
    if (chat.presetId !== VN_ID || !deps.usePreset) return
    const box = el('dialog', { class: 'dialog vn-preset-offer' })
    const done = async back => {
      // A reply being written: its preset is not changed under it, the window waits.
      if (back && isGenerating()) return toast(t`这一轮还在写，写完再换`)
      box.close()
      box.remove()
      if (!back) return
      try {
        await deps.usePreset(chat.id, was.id, was.name)
      } catch (error) {
        toast(error.message)
      }
    }
    box.append(
      el('h2', { text: t`换回原来的预设？` }),
      el('p', { text: t`进入视觉小说模式时，这个对话改用了视觉小说预设。回到普通对话，可以换回原来的「${was.name}」；也可以继续用视觉小说预设。` }),
      el('p', { class: 'muted small', text: t`会重建这个对话的固定前缀，下一轮重写一次缓存。之后也可以在「预设」里换。` }),
      el('div', { class: 'row end' }, [
        el('button', { type: 'button', class: 'btn', text: t`继续用视觉小说预设`, onclick: () => done(false) }),
        el('button', { type: 'button', class: 'btn primary', text: t`换回「${was.name}」`, onclick: () => done(true) }),
      ]),
    )
    box.addEventListener('cancel', () => done(false))
    document.body.append(box)
    box.showModal()
  }

  // Chats offered the preset in this page already: asked once each.
  const offered = new Set()

  /**
   * Going into the mode with another preset: offer the 视觉小说预设 (more dialogue, short
   * narration). Switching rebuilds the chat's prefix (deps.usePreset). Resolves once answered.
   */
  function offerPreset(chat) {
    // A book's chat sends nothing to a model: no preset to offer.
    if (chat?.book) return Promise.resolve(false)
    if (!chat || builtinBase(chat.presetId) === VN_ID || offered.has(chat.id) || recall(PRESET_OFFER_KEY, '') === 'never' || !deps.usePreset) return Promise.resolve(false)
    offered.add(chat.id)
    return new Promise(resolve => {
      const box = el('dialog', { class: 'dialog vn-preset-offer' })
      const done = async answer => {
        box.close()
        box.remove()
        if (answer === 'never') remember(PRESET_OFFER_KEY, 'never')
        if (answer === 'use') {
          // What it had, offered back on the way out (the last few chats).
          const before = Object.entries(recall(PRESET_BEFORE_KEY, {})).filter(([id]) => id !== chat.id).slice(-30)
          const name = isBuiltinPreset(chat.presetId) ? t`基础预设` : chat.presetName || t`不用预设`
          remember(PRESET_BEFORE_KEY, Object.fromEntries([...before, [chat.id, { id: chat.presetId ?? '', name }]]))
          try {
            await deps.usePreset(chat.id, VN_ID)
          } catch (error) {
            toast(error.message)
          }
        }
        resolve(answer === 'use')
      }
      const imported = chat.presetId && !isBuiltinPreset(chat.presetId) ? chat.presetName : ''
      box.append(
        el('h2', { text: t`改用视觉小说预设？` }),
        el('p', { text: t`为了获得更好的体验，可以让这个对话改用视觉小说预设：对白更多，旁白和场景描写简明扼要，段落短，更像视觉小说和 galgame 的写法。对白比重、旁白长短、展开方式这些都能在「预设」里调。` }),
        el('p', { class: 'muted small', text: imported
          ? t`现在用的是「${imported}」，换了之后它的条目不再生效，随时可以在「预设」里换回来。会重建这个对话的固定前缀，下一轮重写一次缓存。`
          : t`会重建这个对话的固定前缀，下一轮重写一次缓存。随时可以在「预设」里换回来。` }),
        el('div', { class: 'row end' }, [
          el('button', { type: 'button', class: 'btn ghost', text: t`不再提示`, onclick: () => done('never') }),
          el('span', { class: 'grow' }),
          el('button', { type: 'button', class: 'btn', text: t`这次不用`, onclick: () => done('no') }),
          el('button', { type: 'button', class: 'btn primary', text: t`改用视觉小说预设`, disabled: isGenerating(), onclick: () => done('use') }),
        ]),
      )
      box.addEventListener('cancel', () => done('no'))
      document.body.append(box)
      box.showModal()
    })
  }

  let offeringRules = false

  /** Going into the mode with a card whose rules are off: once per card, what they would add. With another window open, next time. */
  async function offerRules(chat) {
    const asked = recall(RULES_OFFER_KEY, {})
    if (offeringRules || !chat || chat.book || asked.never || asked[chat.cardId]) return
    offeringRules = true
    const level = await deps.rulesLevel(chat.cardId)
    if (level !== 'off' || !isOn(chat.cardId) || getChat()?.id !== chat.id || document.querySelector('dialog[open]')) {
      offeringRules = false
      return
    }
    const box = el('dialog', { class: 'dialog vn-preset-offer' })
    const done = answer => {
      offeringRules = false
      box.close()
      box.remove()
      remember(RULES_OFFER_KEY, answer === 'never' ? { ...recall(RULES_OFFER_KEY, {}), never: true } : { ...recall(RULES_OFFER_KEY, {}), [chat.cardId]: true })
      if (answer === 'light' || answer === 'full') deps.setRules(chat.cardId, answer).catch(error => toast(error.message))
    }
    box.append(
      el('h2', { text: t`开启游戏规则？` }),
      el('p', { text: t`给这张卡加上骰子检定、回合制战斗、背包、任务和成长。成败和数值由程序计算，模型只按结果写故事。` }),
      el('ul', { class: 'vn-offer-list' }, [
        el('li', { text: t`有风险的选项标着成功率，点了就掷骰，冒险成功收获更大` }),
        el('li', { text: t`遇到敌人时进入回合制战斗，全程不调用模型` }),
        el('li', { text: t`物品、任务、生命的变化都由程序记下，随时能在「游戏菜单」里看` }),
      ]),
      el('p', { class: 'muted small', text: t`只对这张卡生效，已有的对话不受影响，随时可以在顶栏「规则」里改。` }),
      el('div', { class: 'row end' }, [
        el('button', { type: 'button', class: 'btn ghost', text: t`不再提示`, onclick: () => done('never') }),
        el('span', { class: 'grow' }),
        el('button', { type: 'button', class: 'btn', text: t`先不开`, onclick: () => done('no') }),
        el('button', { type: 'button', class: 'btn', text: t`只开检定`, onclick: () => done('light') }),
        el('button', { type: 'button', class: 'btn primary', text: t`全部开启`, onclick: () => done('full') }),
      ]),
    )
    box.addEventListener('cancel', () => done('no'))
    document.body.append(box)
    box.showModal()
  }

  // ─── How far each reply has been read ──────────────────────────────
  const readBefore = (chatId, nodeId) => recall(READ_KEY, {})[chatId]?.[nodeId] ?? -1

  function keepRead(chatId, nodeId, line) {
    const all = recall(READ_KEY, {})
    const replies = all[chatId] ?? {}
    if ((replies[nodeId] ?? -1) >= line) return
    delete replies[nodeId]
    replies[nodeId] = line
    delete all[chatId]
    all[chatId] = Object.fromEntries(Object.entries(replies).slice(-READ_REPLIES))
    remember(READ_KEY, Object.fromEntries(Object.entries(all).slice(-READ_CHATS)))
  }

  /** The line on screen counts as read; a reply still being written is kept once it has its place in the story. */
  function noteRead() {
    state.readTo = Math.max(state.readTo, state.index)
    if (state.node) keepRead(state.chatId, state.node.id, state.readTo)
  }

  // ─── 快进 ───────────────────────────────────────────────────────────
  const canSkip = () => state.index + 1 < state.available && state.index + 1 <= state.readTo

  const drawFast = () => fastButton.classList.toggle('idle', !canSkip() && !state.skipping)

  function setSkipping(on) {
    if (state.skipping === on) return
    state.skipping = on
    clearTimeout(state.skipTimer)
    fastButton.classList.toggle('on', on)
    if (on) {
      // The voice of a line left behind stops; with nothing read ahead (Ctrl held on the newest line) it reads on.
      if (state.reading && canSkip()) {
        state.readId = null
        setReading(false)
        deps.stopReading?.()
      }
      return skipOn()
    }
    drawFast()
    // Where it stopped is read like any other line, and 自动 goes on from there.
    readStep()
    if (state.auto && state.phase === 'shown') lineShown()
  }

  /** One read line more, until the next one is new: the end of the reply stops it by itself. */
  function skipOn() {
    if (!state.skipping) return
    if (state.phase === 'typing') {
      cancelTyping()
      lineShown()
    }
    if (!canSkip()) return setSkipping(false)
    state.index++
    showStep(false)
    state.skipTimer = setTimeout(skipOn, SKIP_MS)
  }

  // ─── The text and its steps ────────────────────────────────────────
  /** The latest reply on the path (the greeting counts); in a book's chat, the chapter being read. */
  const latestReply = chat => bookReply(chat) ?? [...(chat?.path ?? [])].reverse().find(node => node.role === 'assistant') ?? null
  /** 读小说 (web/novel-vn.js): the chapter the book's chat is at, when it is on the path. */
  const bookReply = chat => (chat?.book?.at ? chat.path.find(node => node.id === chat.book.at && node.role === 'assistant') ?? null : null)

  /**
   * Story lines become steps; a card's HTML between them is a step of its own;
   * HTML after the story waits behind 状态; the story's options (1️⃣ …) wait for the end.
   */
  function stepsOf(text, partial) {
    const parts = segments(text)
    const lines = parts.map((part, i) => (part.kind === 'story' ? splitLines(part.body, { names: state.names, partial: partial && i === parts.length - 1 }) : null))
    // The last part with a line to show: an options block after a variable-update card is not story.
    const lastStory = lines.findLastIndex(list => list?.some(line => line.kind !== 'option' && line.kind !== 'scene'))
    const panels = panelMode()
    const steps = []
    const trailing = []
    const options = []
    // Each line carries the place it happens in once the reply has named one (a header line, at the top or halfway).
    let where = null
    parts.forEach((part, i) => {
      if (part.kind === 'story') {
        for (const line of lines[i]) {
          if (line.kind === 'option') options.push(line.plain)
          else if (line.kind === 'scene') where = line.where
          else steps.push({ type: 'line', ...line, where })
        }
      } else if (partial) {
        // A frame still being written is not shown yet.
      } else if (isCreationPage(part) || (i < lastStory && panels === 'show')) steps.push({ type: 'panel', kind: part.kind, body: part.body, plain: '' })
      else if (i > lastStory || panels === 'status') trailing.push(part)
    })
    return { steps, trailing, options }
  }

  /** A reply's story lines only: no status panels, code, options (the backlog, 画这一轮的场景). */
  function storyLines(chat, node, latest = false) {
    return stepsOf(display(chat, node, latest).shown, false).steps.filter(step => step.type === 'line')
  }

  const rosterReader = createRosterReader({ api, roster: state.roster, accept: takeRoster })
  const loadRoster = rosterReader.load

  /**
   * Who can speak in a card's chats (web/shared/vn.js speakerNames), with 这张卡本身是谁 decided on the whole
   * cast even when `roster` is only part of it; each with the 表情 and 动作 of their own (`moods`), as far as the card's
   * closet has been read (takeSprites names them again once it has).
   */
  function namesFor(chat, cardId, roster = state.roster.get(cardId) ?? []) {
    const self = cardSelf({ self: state.self.get(cardId) ?? '', char: chat?.names?.char, roster: state.roster.get(cardId) ?? [] })
    return withMoods(joinTwins(speakerNames({ char: chat?.names?.char, user: chat?.names?.user, roster, self }), name => deps.sexIn?.(chat, name)), cast.closets.get(cardId))
  }

  /**
   * A card's 角色名册 as it is now: the names, the stage and the library follow.
   * Its 人设图 and picture are cut out again: they keep their address when replaced
   * (a drawn 立绘 gets a new file name each time).
   */
  function takeRoster(cardId, roster, self = '') {
    state.roster.set(cardId, Array.isArray(roster) ? roster : [])
    state.self.set(cardId, self ?? '')
    cast.none.clear()
    for (const url of cast.cuts.keys()) if (url.startsWith(`/api/cards/${cardId}/`)) cast.cuts.delete(url)
    if (state.cardId !== cardId) return
    if (state.on) {
      render(getChat())
      // The same line stays on screen: its people in their new pictures.
      drawStage()
    }
    if (library?.open) renderLibrary()
  }
  // Saved in 配图与朗读 (web/media.js): the cast here is that one from now on.
  document.addEventListener('cicatavern:card-media', event => {
    const { cardId, media } = event.detail ?? {}
    rosterReader.saved(cardId, media)
  })

  /** Redraws from the chat as it is now: a new reply starts at its first line, the same one keeps its place. */
  function render(chat) {
    // The 换装间 open over it (from an ordinary chat too): what they wear may have changed with it.
    closetUi?.chatShown(chat)
    if (wantsGlassScene()) wallScene()
    const on = Boolean(chat) && isOn(chat.cardId)
    memoryControl.hidden = !deps.memoryOn()
    for (const b of [...bagControls, bagQuick]) b.hidden = !deps.rulesRunning()
    pluginsControl.hidden = !deps.pluginPanels?.()
    // A book is read, not played: its chapters instead of the player's moves.
    const reading = Boolean(chat?.book)
    contentsControl.hidden = !reading
    for (const b of [actControl, optionsButton]) b.hidden = reading
    rulesControl.classList.toggle('on', deps.rulesRunning())
    toggle?.setAttribute('aria-pressed', String(on))
    if (toggle) {
      toggle.hidden = !chat
      toggle.classList.toggle('fresh', !recall(TRIED_KEY, false))
    }
    const leaving = state.on && !on
    if (leaving) leave()
    const entering = on && !state.on
    state.on = on
    root.hidden = !on
    stage.classList.toggle('vn-on', on)
    // Only as it comes on or goes off: the colour reads the page's style, which a long chat just drawn makes the browser
    // work out for every message (half a second on a phone, at each drawing of the chat, the visual novel off or not).
    if (entering || leaving) syncThemeColor()
    if (!on) return fitInput?.()
    if (entering) offerRules(chat)
    quickDefaults()
    renderQuick()
    if (chat.cardId !== state.cardId) {
      // The settings menu was another card's.
      if (state.cardId) closePop()
      state.cardId = chat.cardId
      loadRoster(chat.cardId)
    }
    state.names = namesFor(chat, chat.cardId)
    const job = live()
    const writing = job?.kind === 'turn'
    const node = latestReply(chat)
    const key = writing ? `live:${chat.id}` : `${chat.id}:${node?.id}`
    const text = writing ? streamingText(job.text) : node ? display(chat, node, true).shown : ''
    const { steps, trailing, options } = stepsOf(text, writing)
    // The reply that was streaming, now finished: the same reply, read on from where the player is.
    const finishing = !writing && state.key === `live:${chat.id}`
    const fresh = key !== state.key && !finishing
    const before = state.steps
    const current = before[state.index]
    const furthest = before[state.seen]
    state.key = key
    // Another chat's pictures don't stay open over this one.
    if (state.chatId !== chat.id) {
      page.close()
      closeCg()
      plotEnd.hidden = true
    }
    state.chatId = chat.id
    state.node = writing ? null : node
    // 剧本: a reply that went into another scene says so (web/plot.js keeps the progress on it).
    if (!writing && node) enteredScene(chat, node)
    // 读小说: a chapter opened shows its title across the picture.
    if (fresh && !writing && node && chat.book && node.chapter != null) openedChapter(chat, node)
    state.steps = steps
    state.trailing = trailing
    state.options = options
    state.streaming = writing
    state.available = writing ? Math.max(0, steps.length - 1) : steps.length
    state.changeAt = writing || !node ? Infinity : changeLine(node, steps)
    if (writing) compose(false)
    if (finishing && node) noteRead()
    if (fresh) {
      // Which day the story had reached before this reply; its own dates count on from there.
      // Opening a chat (or coming back to this mode) shows no title for the reply already there.
      const quiet = state.day?.chatId !== chat.id
      const before = (chat.path ?? []).filter(item => item.role === 'assistant' && (writing || item.id !== node?.id))
      state.day = { chatId: chat.id, at: storyDay(before.map(item => ({ text: item.raw ?? item.text, time: stateTime(item.state) }))), dated: false, shown: false, quiet }
      // The HUD shows the state before this reply until the player reaches its end (one already there counts as read).
      state.reached = quiet ? key : null
      state.index = -1
      state.seen = -1
      state.readTo = !writing && node ? readBefore(chat.id, node.id) : -1
      state.stepWhere = null
      state.follow = false
      state.pending = true
      state.readId = null
      setSkipping(false)
      // The choices of the turn just taken go, whatever comes next: a reply may have no line to take them away.
      hideMenu()
      endRow.hidden = true
      closePanel()
    } else if (current) {
      // The same reply again (more of it in, finished, or its regex changed): stay on the same line.
      const same = sameLine(before, state.index, steps)
      const far = furthest ? sameLine(before, state.seen, steps) : -1
      state.index = same >= 0 ? same : Math.min(state.index, steps.length - 1)
      state.seen = Math.max(state.index, far >= 0 ? far : Math.min(state.seen, steps.length - 1))
    }
    // Whether this reply says its date (its time box may still be coming): then 次日 in it is no new day.
    if (state.day && !state.day.dated) state.day.dated = timesIn(writing ? job.text : node ? node.raw ?? node.text : '').length > 0 || Boolean(!writing && stateTime(node?.state))
    // Loaded from a save (a moment ago): straight to its line, everything before it read.
    const jumped = state.jump?.key === key && Date.now() - state.jump.at < 10_000 && steps.length > 0
    if (jumped) {
      state.index = Math.min(state.jump.line, steps.length - 1)
      state.seen = Math.max(state.seen, state.index)
      state.stepWhere = [...steps.slice(0, state.index + 1)].reverse().find(step => step.where)?.where ?? null
      state.pending = false
      state.follow = false
      state.jump = null
      closePanel()
    }
    drawScene(chat, writing ? job.text : null)
    drawStatus(chat)
    drawCg(chat)
    drawHud(chat)
    // Read past where it changes before the reply was all in.
    if (state.index >= state.changeAt) reachEnd()
    if (!writing && node) labelFaces()
    if (jumped) showStep(false)
    else if (state.index < 0 || state.pending) catchUp()
    else if (!writing && state.index >= state.available - 1 && state.phase !== 'typing') showStep(false)
    else {
      // The cast arrived while this line was being typed (it names someone else now): its plate follows.
      const now = state.steps[state.index]
      if (now?.type === 'line' && current?.type === 'line' && now.plain === current.plain && now.speaker !== current.speaker) drawSpeaker(now)
    }
    if (writing && state.index < 0) waitingLine(job.echo)
    drawWait(writing ? job : null)
    drawFast()
    page.follow()
    readAhead()
  }

  /** While a turn is written: what the model is doing, for how long, and what the player's action came to. */
  let waitTimer = 0
  function drawWait(job) {
    waitBox.hidden = !job
    clearInterval(waitTimer)
    waitTimer = 0
    if (!job) return
    const tick = () => {
      const seconds = Math.floor((Date.now() - (job.startedAt ?? Date.now())) / 1000)
      waitClock.textContent = seconds ? t`${seconds} 秒` : ''
      const busy = job.noteBefore != null || /…$/.test(job.note ?? '') && job.note !== '…'
      waitWords.textContent = job.tail || (busy ? job.note : job.text ? t`模型正在写` : job.reasoning ? t`模型在思考` : t`等模型回复`)
    }
    waitBox.classList.toggle('small', state.index >= 0)
    waitResult.hidden = !job.outcome
    if (job.outcome) {
      waitResult.textContent = job.outcome.text
      waitResult.className = `vn-wait-result ${job.outcome.tier}`
    }
    tick()
    waitTimer = setInterval(tick, 1000)
  }

  /** The text arrived since the last frame: lines that are complete now may show. */
  let frame = 0
  function streamed() {
    if (!state.on || frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      // 性能记录 (render.js perf), when the page passes it: the visual novel's share of a reply streaming.
      const timing = deps.perf?.start('vn') ?? (() => {})
      render(getChat())
      timing()
    })
  }

  /** While waiting for the first line: what the player just said, dimmed. */
  function waitingLine(echo) {
    plate.hidden = true
    box.dataset.kind = 'narration'
    lineBox.classList.remove('flow', 'hang')
    lineBox.replaceChildren(el('p', { class: 'vn-waiting', text: echo ? `${echo}` : '…' }))
    nextMark.className = 'vn-next wait'
    clearStage()
  }

  /** Moves on when the player is waiting for a line that has now arrived. */
  function catchUp() {
    if (!state.pending) return
    if (state.follow && state.available) {
      state.index = state.available - 1
      state.pending = state.streaming
      return showStep(false)
    }
    if (state.index + 1 < state.available) {
      state.index++
      state.pending = false
      showStep(true)
    } else if (!state.streaming && state.available) {
      state.pending = false
      state.index = Math.max(0, Math.min(state.index, state.available - 1))
      showStep(false)
    } else if (!state.streaming && state.node) {
      // A reply that is nothing but its mark: straight to what it asks of the player.
      state.pending = false
      plate.hidden = true
      lineBox.replaceChildren()
      nextMark.className = 'vn-next end'
      reachEnd()
      showEnd()
    }
  }

  // ─── One line ──────────────────────────────────────────────────────
  function cancelTyping() {
    cancelAnimationFrame(state.typing)
    state.typing = 0
  }

  /** The speaker's name as the plate shows it (the default player name reads 你 on a Chinese page, You in English). */
  const shownName = speaker => (speaker === '你' ? t`你` : speaker) // i18n-ignore: the default player name

  /** Who a name is: the card's own, the player, or someone else in the cast (each their own colour). */
  function whoIs(speaker) {
    const entry = state.names.find(item => item.name === speaker)
    return entry?.char ? 'char' : entry?.player ? 'player' : 'cast'
  }

  /** Who speaks, over the line; 接着写 writes the name at the head of the line instead (flowLine). */
  function drawPlate(step) {
    box.dataset.kind = step.kind
    plate.hidden = !step.speaker || flowing()
  }

  /** The name plate and the stage, for a line; `fresh`: just reached, so its effects play. */
  function drawSpeaker(step, fresh = false) {
    drawPlate(step)
    plate.textContent = step.speaker ? shownName(step.speaker) : ''
    plate.dataset.who = step.speaker ? whoIs(step.speaker) : ''
    plate.style.setProperty('--who', step.speaker ? String(hueOf(step.speaker)) : '')
    // 演出效果 as the line arrives: the picture's own (闪白, 震屏) at once, whether or not anyone stands on the stage
    // (显示立绘 off too); the speaker's (跳一下, 发抖) once the stage is drawn, by whichever drawing of it comes to this line.
    if (fresh) {
      const effects = lineEffects(step)
      playScreen(effects.screen)
      cast.pendingActor = effects.actor ? { step, actor: effects.actor } : null
    }
    drawStage()
    // 【CG|组名】 on the line before: the card's CG, as the line arrives.
    if (fresh && step.effects?.cg && state.cardId) showCardCg(state.cardId, step.effects.cg)
    // 【表情包|名字|情绪】 sent with this line: the sticker pops up above the text box for a moment.
    if (fresh && step.effects?.sticker?.length && state.cardId) showSticker(state.cardId, step.effects.sticker).catch(() => {})
  }

  // ─── 表情包 (plans/27): a sticker sent pops up above the text box, then goes ─────────────
  const STICKER_SHOWN_MS = 2600
  const stickerPacks = new Map() // cardId → { at, packs }: asked again after a while (pictures drawn meanwhile)
  let stickerPop = null
  async function packsOf(cardId) {
    const kept = stickerPacks.get(cardId)
    if (kept && Date.now() - kept.at < 30000) return kept.packs
    const packs = (await api(`/api/cards/${cardId}/stickers`).catch(() => null))?.packs ?? {}
    stickerPacks.set(cardId, { at: Date.now(), packs })
    return packs
  }
  async function showSticker(cardId, sent) {
    const packs = await packsOf(cardId)
    // The last one sent that has a picture (a sticker with none shows nothing here).
    const found = [...sent].reverse().map(one => {
      const who = castOf(one.name, state.names ?? [])
      const item = who.id ? moodIn(packs[who.id]?.items ?? [], one.mood, { drawn: true }) : null
      return item?.file ? { who, item } : null
    }).find(Boolean)
    if (!found || !state.on || state.cardId !== cardId) return
    stickerPop?.remove()
    const image = el('img', { src: `/api/stickers/${cardId}/${found.item.file}`, alt: t`${found.who.name}发了表情：${found.item.mood}` })
    const pop = el('div', { class: 'vn-sticker', role: 'img', 'aria-label': image.alt }, [image])
    // Just above the text box, at its left.
    const frame = root.getBoundingClientRect()
    const line = box.getBoundingClientRect()
    pop.style.left = `${Math.max(8, line.left - frame.left + 12)}px`
    pop.style.bottom = `${Math.max(8, frame.bottom - line.top + 10)}px`
    root.append(pop)
    stickerPop = pop
    setTimeout(() => {
      pop.classList.add('leaving')
      setTimeout(() => pop.remove(), 400)
    }, STICKER_SHOWN_MS)
  }

  // ─── 接着写: line after line till the box is full ────────────────────
  // What is read is still a line: only how the box draws the ones before it on the same page changes.
  const heights = { sign: '', of: new Map() }

  /** A line as the filled box has it: the name at its head when it is another's than the line before. */
  function flowLine(i, first) {
    const step = state.steps[i]
    const line = el('div', { class: `vn-line${/^[“‘「『]/.test(step.plain.trim()) ? ' hang' : ''}`, 'data-kind': step.kind, html: renderStory(step.text) })
    markSpeech(line)
    const before = first ? null : state.steps[i - 1]
    if (step.speaker && step.speaker !== before?.speaker) {
      line.classList.add('named')
      ;(line.querySelector('p') ?? line).prepend(el('b', { class: 'vn-line-name', 'data-who': whoIs(step.speaker), style: `--who: ${hueOf(step.speaker)}`, text: shownName(step.speaker) }))
    }
    return line
  }

  /** The line the box on screen begins at (shared/vn.js flowStart), by how tall each is drawn at this width and size. */
  function flowStartAt(index) {
    const style = getComputedStyle(lineBox)
    const scale = root.offsetHeight / Math.max(1, root.getBoundingClientRect().height)
    const sign = [lineBox.offsetWidth, style.font, style.letterSpacing].join('|')
    if (heights.sign !== sign) {
      heights.sign = sign
      heights.of.clear()
    }
    ruler.style.width = `${lineBox.offsetWidth}px`
    const keyOf = (i, first) => {
      const { speaker, text } = state.steps[i]
      return `${speaker && (first || speaker !== state.steps[i - 1]?.speaker) ? speaker : ''}\n${text}`
    }
    // All of them laid out in one go, then read: one at a time, each would have the page laid out again.
    const measure = wanted => {
      const missing = wanted.filter(([i, first]) => state.steps[i].type === 'line' && !heights.of.has(keyOf(i, first)))
      if (!missing.length) return
      const lines = missing.map(([i, first]) => flowLine(i, first))
      ruler.replaceChildren(...lines)
      const tall = lines.map(line => line.getBoundingClientRect().height * scale)
      tall.forEach((height, at) => heights.of.set(keyOf(...missing[at]), height))
      ruler.replaceChildren()
    }
    measure(state.steps.slice(0, index + 1).map((_, i) => [i, i === 0]))
    const pad = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)
    return flowStart(index, {
      room: lineBox.clientHeight - pad,
      gap: parseFloat(style.rowGap) || 0,
      alone: i => i >= 0 && state.steps[i].type !== 'line',
      heightOf: (i, first) => {
        if (state.steps[i].type !== 'line') return 0
        measure([[i, first]])
        return heights.of.get(keyOf(i, first))
      },
    })
  }

  /** The words of a line in the box, after those before it on the same page when 接着写 is on. → the element the new words are in. */
  function writeLine(step) {
    const flow = flowing()
    lineBox.classList.toggle('flow', flow)
    if (flow) {
      lineBox.classList.remove('hang')
      const start = flowStartAt(state.index)
      const lines = []
      for (let i = start; i <= state.index; i++) lines.push(flowLine(i, i === start))
      for (const line of lines.slice(0, -1)) line.classList.add('past')
      lineBox.replaceChildren(...lines)
      lineBox.dataset.from = String(start)
      lineBox.scrollTop = 0
      return lines.at(-1)
    }
    lineBox.innerHTML = renderStory(step.text)
    markSpeech(lineBox)
    // 琉璃: a line that opens on a quote mark hangs it, so its first word stands under the name's.
    lineBox.classList.toggle('hang', /^[“‘「『]/.test(step.plain.trim()))
    return lineBox
  }

  /** The box changed its size, or its words theirs: the page it shows is filled again, if it holds more or fewer now. */
  function fitFlow() {
    if (!state.on || !flowing() || state.phase === 'typing' || !lineBox.classList.contains('flow')) return
    // Over the choices it stands lower for a while: the same page, its last line in sight.
    if (root.classList.contains('choosing')) return showLast()
    const step = state.steps[state.index]
    if (step?.type === 'line' && String(flowStartAt(state.index)) !== lineBox.dataset.from) writeLine(step)
  }

  const showLast = () => {
    if (flowing()) lineBox.scrollTop = lineBox.scrollHeight
  }

  // vn.onChange (plans/56): once the line, the place or who stands there moved, a moment later (lines read in a run
  // say so once).
  let stateTimer = 0
  const stateMoved = () => {
    clearTimeout(stateTimer)
    stateTimer = setTimeout(() => state.on && deps.onState?.(getChat()), 150)
  }

  function showStep(animate) {
    stateMoved()
    const step = state.steps[state.index]
    clearTimeout(state.autoTimer)
    cancelTyping()
    hideMenu()
    endRow.hidden = true
    if (!step) return
    state.seen = Math.max(state.seen, state.index)
    noteRead()
    state.phase = 'showing'
    drawFast()
    if (state.index >= state.changeAt) reachEnd()
    // The story moved on to another place or time: the sign, the background and the day follow.
    if (step.where?.place && (step.where.place !== state.stepWhere?.place || step.where.time !== state.stepWhere?.time || step.where.weather !== state.stepWhere?.weather)) {
      state.stepWhere = step.where
      const chat = getChat()
      if (chat) drawScene(chat, state.streaming ? live()?.text ?? null : null)
    }
    // A story that writes no dates: a paragraph opening on 次日 is the next day.
    if (step.type === 'line' && state.day && !state.day.dated && opensNextDay(step.text)) {
      state.day.at = { day: state.day.at.day + 1, date: null }
      turnDay(state.day.at.day, state.stepWhere ?? latestPlace(getChat()?.path))
    }
    paintMemory(step)
    if (step.type === 'panel') {
      plate.hidden = true
      box.dataset.kind = 'narration'
      clearStage()
      drawStepPicture()
      lineBox.classList.remove('flow', 'hang')
      lineBox.replaceChildren(el('p', { class: 'vn-waiting', text: isCreationPage(step) ? t`（填好上面的表，故事就开始）` : t`（卡片画面）` }))
      showPanel(step.kind === 'html' ? frameOf(step.body, getChat()) : el('pre', { class: 'code', text: step.body }))
      return lineShown()
    }
    closePanel()
    drawSpeaker(step, animate)
    drawStepPicture()
    const words = writeLine(step)
    page.moved()
    spoken.textContent = `${step.speaker ? t`${shownName(step.speaker)}：` : ''}${step.plain}`
    // Not the last line's 'shown' any more: a line with nothing to read is done at once, and must not take it for its own.
    state.phase = 'showing'
    readStep()
    const cps = SPEEDS[prefs.speed]
    if (!animate || !cps || reducedMotion() || state.follow) return lineShown()
    // Type it out: fill the text nodes a few characters per frame, markup and all.
    const walker = document.createTreeWalker(words, NodeFilter.SHOW_TEXT)
    const nodes = []
    while (walker.nextNode()) if (!walker.currentNode.parentElement.closest('.vn-line-name')) nodes.push({ node: walker.currentNode, text: walker.currentNode.textContent })
    for (const item of nodes) item.node.textContent = ''
    const total = nodes.reduce((sum, item) => sum + item.text.length, 0)
    const start = performance.now()
    state.phase = 'typing'
    nextMark.className = 'vn-next'
    const tick = now => {
      let left = Math.floor(((now - start) / 1000) * cps)
      for (const item of nodes) {
        const take = Math.max(0, Math.min(item.text.length, left))
        item.node.textContent = item.text.slice(0, take)
        left -= item.text.length
      }
      if (Math.floor(((now - start) / 1000) * cps) >= total) {
        state.typing = 0
        lineShown()
      } else state.typing = requestAnimationFrame(tick)
    }
    state.typing = requestAnimationFrame(tick)
    state.typed = () => {
      for (const item of nodes) item.node.textContent = item.text
    }
  }

  /** 朗读 on: the line on screen is read once (not again when the page redraws). */
  /** A line being read aloud: the weather and the music step back from the voice. */
  function setReading(on) {
    state.reading = on
    deps.readingSound(on)
  }

  /** The lines after the one read aloud, as far as they are written, are synthesised meanwhile; none of them while nothing is read. */
  function readAhead() {
    const going = prefs.read && state.readId && !state.skipping && prefs.readAhead !== '0'
    const lines = going ? state.steps.slice(state.index + 1, state.available).filter(step => step.type === 'line').map(({ text, speaker }) => ({ text, speaker })) : []
    const options = { count: Number(prefs.readAhead), parallel: Number(prefs.readAtOnce), mouth: prefs.mouth !== false && prefs.live !== false }
    // Asked again only for other lines: a reply being written comes by here at every frame.
    const asked = lines.length ? JSON.stringify([lines, options]) : ''
    if (asked === state.ahead) return
    state.ahead = asked
    deps.readAhead?.(lines, options)
  }

  function readStep() {
    readLine()
    readAhead()
  }

  function readLine() {
    const step = state.steps[state.index]
    if (!prefs.read || !deps.readBeat || step?.type !== 'line' || state.skipping) return
    const id = `${state.key}#${state.index}`
    if (state.readId === id) return
    state.readId = id
    setReading(true)
    // Called once the line has been read, or the voice gave up on it (failed, refused, stopped).
    deps.readBeat(state.node?.id ?? 'vn-live', step.text, () => {
      if (state.readId !== id || !state.reading || !state.on) return
      setReading(false)
      // 自动 waits for the voice, then moves on (one timer: a line read at once must not leave one behind).
      clearTimeout(state.autoTimer)
      if (state.auto && state.phase === 'shown') state.autoTimer = setTimeout(() => state.auto && cgView.hidden && advance(), 450)
    }, step.speaker, prefs.mouth !== false && prefs.live !== false && breathing.mode() === 'gl'
      ? (speaker, audio, track) => {
          if (state.readId !== id || !state.reading || !state.on) return null
          return mouths.bind(speaker, audio, track)
        }
      : null)
  }

  function lineShown() {
    state.typed?.()
    state.typed = null
    state.phase = 'shown'
    const last = state.index >= state.available - 1
    const ended = last && !state.streaming
    nextMark.className = `vn-next${last && state.streaming ? ' wait' : ''}${ended ? ' end' : ''}`
    if (ended) reachEnd()
    if (ended) showEnd()
    else if (state.auto && !state.reading && !state.skipping) {
      const step = state.steps[state.index]
      state.autoTimer = setTimeout(() => {
        if (state.auto && state.phase === 'shown' && !state.reading && !document.hidden && cgView.hidden) advance()
      }, Math.min(9000, Math.max(1500, 800 + 55 * (step?.plain.length ?? 0))))
    }
  }

  /** The reply's choices: its <choices>, else its 1️⃣ options. */
  function currentChoices() {
    if (state.streaming) return []
    const view = state.node ? display(getChat(), state.node, true) : null
    if (view?.hideChoiceButtons) return []
    return view?.choices?.length ? view.choices : state.options
  }

  /** The choices as a game's menu: number keys pick one, ✎ edits it first, 自己写 opens the input. */
  function showMenu() {
    if (getChat()?.book) return void (state.phase === 'ended' && showBookEnd())
    const gate = deps.pendingGate()
    if (gate) return showGate(gate)
    const choices = currentChoices()
    if (!choices.length) {
      menuNote.textContent = ''
      if (!menu.hidden) hideMenu()
      return
    }
    const busy = isGenerating()
    const noteOf = state.node ? deps.choiceNote(getChat(), state.node) : () => null
    const notes = choices.map(noteOf)
    const rows = choices.map((text, i) => {
      const note = notes[i]
      const go = el('button', { type: 'button', class: 'vn-choice', disabled: busy, style: `--i: ${i}` }, [
        el('span', { class: 'vn-choice-n', text: String(i + 1) }),
        el('span', { class: 'vn-choice-text', text }),
        note ? el('span', { class: `choice-risk vn-choice-tag ${note.risk}` }, [note.short ? el('i', { class: 'vn-seal', text: note.risk.includes('fight') ? t`战` : t`险` }) : null, note.text]) : null,
        note?.short ? el('span', { class: `choice-risk vn-choice-short ${note.risk}`, text: note.short }) : null,
      ])
      go.addEventListener('click', event => {
        event.stopPropagation()
        pick(text)
      })
      const edit = el('button', { type: 'button', class: 'vn-choice-edit', title: t`填进输入框改一改`, disabled: busy, text: '✎' })
      edit.addEventListener('click', event => {
        event.stopPropagation()
        fill(text)
        compose(true)
      })
      return el('div', { class: 'vn-choice-row', style: `--i: ${i}` }, [go, edit])
    })
    const own = pencil(el('button', { type: 'button', class: 'vn-menu-own', text: t`✎ 自己写行动` }))
    own.addEventListener('click', event => {
      event.stopPropagation()
      compose(true)
    })
    openMenu(t`轮到你了`, notes.some(Boolean) ? t`冒险成功收获更大，稳妥的只推进一小步` : t`选一个，或者自己写`, rows, own, detailsButton)
  }

  // 剧本's own reading of a plot, loaded once a chat has one: this file loads with the page, and a server started
  // before the file was there would not serve it.
  let plotLib = null
  const loadPlotLib = () => import('/shared/plot.js').then(lib => { plotLib = lib }).catch(() => {})
  const plotScene = (plot, id) => plot?.scenes.find(scene => scene.id === id) ?? null

  /** 剧本's open ways from the scene now (two or more make a fork), as the player may see them. */
  function plotWays(chat) {
    const view = chat?.plot
    if (view && !plotLib) loadPlotLib()
    if (!view || !plotLib || view.paused || view.progress.ended) return []
    const { exitLacks, shown: plotShown } = plotLib
    const scene = plotScene(view.copy, view.progress.at)
    if (!scene || scene.ending) return []
    const state = (chat.path ?? []).findLast(node => node.role === 'assistant')?.state ?? null
    return scene.exits.filter(exit => !exitLacks(exit, view.progress, state).length).map(exit => {
      const target = plotScene(view.copy, exit.to)
      return { to: exit.to, label: exit.hint || (plotShown(target, view.spoiler, view.progress) === 'none' ? t`？（还没发现的路）` : target?.title ?? t`？`), when: view.spoiler === 'blind' ? '' : exit.when }
    })
  }

  /** 岔路 in the picture: the ways as the turn's choices are drawn; one picked goes with the next turn. */
  function showPlotFork() {
    const chat = getChat()
    const ways = plotWays(chat)
    if (ways.length < 2) return showMenu()
    const rows = ways.map((way, i) => {
      const go = el('button', { type: 'button', class: 'vn-choice', disabled: isGenerating(), style: `--i: ${i}` }, [
        el('span', { class: 'vn-choice-n', text: String(i + 1) }),
        el('span', { class: 'vn-choice-text', text: way.label }),
        way.when ? el('span', { class: 'vn-choice-tag', text: way.when }) : null,
      ].filter(Boolean))
      go.addEventListener('click', guard(async event => {
        event.stopPropagation()
        await deps.plotAct?.({ action: 'exit', to: way.to })
        toast(t`下一轮去「${way.label}」：写下你的行动`)
        showMenu()
      }))
      return el('div', { class: 'vn-choice-row', style: `--i: ${i}` }, [go])
    })
    const back = el('button', { type: 'button', class: 'vn-menu-own', text: t`看行动选项` })
    back.addEventListener('click', event => {
      event.stopPropagation()
      showMenu()
    })
    openMenu(t`岔路`, t`选一条，下一轮照着走；不选就按你的行动来定`, rows, back)
  }

  // 琉璃 has no title over the choices: what it says stands at the foot of the text box, after the word that it is the player's move.
  const menuNote = el('span', { class: 'vn-menu-note' })

  function openMenu(title, hint, rows, own, more = null) {
    const info = ![t`轮到你了`, t`本章完`, t`全书完`].includes(title)
    menuNote.textContent = info ? `${title} · ${hint}` : hint
    const list = el('div', { class: 'vn-menu-list' }, rows)
    slideSlab(el, list, '.vn-choice')
    menu.replaceChildren(
      el('div', { class: info ? 'vn-menu-head vn-menu-info' : 'vn-menu-head' }, [el('b', {}, letters(el, title)), el('span', { text: hint })]),
      list,
      el('div', { class: 'vn-menu-foot' }, [own, more, control(t`收起`, t`先收起选项看看画面（「游戏」里的「选项」或 O 再打开）`, () => hideMenu())]),
    )
    menu.classList.toggle('has-details', Boolean(more))
    drawDetails()
    placeLayers()
    menu.hidden = false
    root.classList.add('choosing')
    placeSide()
    optionsButton.classList.add('on')
    fitChoices()
    clearFaces()
    showLast()
  }

  // On a phone each choice takes one line: the whole words, the full tag and ✎ wait behind 详情.
  const detailsButton = control(t`详情`, t`看选项的全文、检定和敌人，也能改一改再发`, () => {
    prefs.choiceDetails = !prefs.choiceDetails
    remember(PREFS_KEY, prefs)
    drawDetails()
    placeLayers()
    fitChoices()
    clearFaces()
  })
  detailsButton.classList.add('vn-menu-more')
  function drawDetails() {
    menu.classList.toggle('brief', menu.classList.contains('has-details') && !prefs.choiceDetails)
    detailsButton.classList.toggle('on', Boolean(prefs.choiceDetails))
  }

  /** One line each: the type comes down for all of them together, as far as it still reads; what is left over ends in …. */
  function fitChoices() {
    menu.style.removeProperty('--vn-choice-size')
    if (menu.hidden || !menu.classList.contains('brief') || !matchMedia(zoomedQuery(NARROW)).matches) return
    const texts = [...menu.querySelectorAll('.vn-choice-text')]
    for (let size = 14; size >= 13 && texts.some(text => text.scrollWidth > text.clientWidth); size -= .5) menu.style.setProperty('--vn-choice-size', `${size}px`)
  }

  /** A reply stopped at a roll or a fight: the player's to take on, or their own action instead. */
  function showGate(gate) {
    const row = (n, label, act) => {
      const button = el('button', { type: 'button', class: 'vn-choice', disabled: isGenerating() }, [el('span', { class: 'vn-choice-n', text: String(n) }), el('span', { class: 'vn-choice-text', text: label })])
      button.addEventListener('click', event => {
        event.stopPropagation()
        act()
      })
      return el('div', { class: 'vn-choice-row' }, [button])
    }
    const own = pencil(el('button', { type: 'button', class: 'vn-menu-own', text: t`✎ 自己写行动` }))
    own.addEventListener('click', event => {
      event.stopPropagation()
      compose(true)
    })
    if (gate.kind === 'check') return openMenu(t`检定`, gate.line, [row(1, t`掷骰`, throwDie)], own)
    const start = row(1, gate.resumes ? t`继续战斗` : t`开始战斗`, () => intoFight())
    // Taken from the choices it can still be left; one the story brought on cannot.
    // Against those far below, it can be settled without the screen.
    const quick = gate.quick ? [row(gate.choice ? 4 : 2, t`直接了结`, () => quickFight())] : []
    // One the story forced can be left to it all the same when there is no winning it.
    const leave = gate.leavable ? [row(2, t`交给剧情`, () => leaveFight())] : []
    if (!gate.choice) return openMenu(t`遭遇战`, gate.line, [gate.panel(), start, ...leave, ...quick], own)
    openMenu(t`战斗`, gate.line, [gate.panel(), start, row(2, t`交给剧情`, () => leaveFight()), row(3, t`换个选择`, () => dropFight()), ...quick], own)
  }

  function quickFight() {
    hideMenu()
    compose(false)
    deps.quickFight()
  }

  function intoFight() {
    hideMenu()
    compose(false)
    deps.startFight()
  }

  function leaveFight() {
    hideMenu()
    compose(false)
    deps.leaveFight()
  }

  function dropFight() {
    hideMenu()
    deps.dropFight()
  }

  function throwDie() {
    clearTimeout(state.autoTimer)
    hideMenu()
    compose(false)
    deps.rollGate()
  }

  function hideMenu() {
    menu.hidden = true
    root.classList.remove('choosing')
    placeSide()
    optionsButton.classList.remove('on')
    if (flowing()) lineBox.scrollTop = 0
    clearFaces()
  }

  function pick(text) {
    hideMenu()
    compose(false)
    send(text)
  }

  /** 读小说: a chapter's title across the picture as it opens, and the book's page told (its CG). */
  function openedChapter(chat, node) {
    const title = chat.path.find(item => item.id === node.parent)?.text ?? ''
    if (title) {
      // The place's own title keeps off the band while it shows (drawScene).
      chapterUntil = performance.now() + 3600
      placeTitle.classList.remove('show')
      chapter.replaceChildren(el('b', { text: title }), el('span', { text: chat.title ?? '' }))
      chapter.classList.remove('show')
      void chapter.offsetWidth
      chapter.classList.add('show')
    }
    deps.bookOpened?.(chat, node)
  }

  /** 读小说: a chapter read to its end: the next one, or the contents. */
  function showBookEnd() {
    state.phase = 'ended'
    setSkipping(false)
    drawFast()
    const chat = getChat()
    const next = deps.bookNext?.(chat, state.node) ?? null
    const rows = []
    if (next) {
      const go = el('button', { type: 'button', class: 'vn-choice', style: '--i: 0' }, [el('span', { class: 'vn-choice-n', text: '›' }), el('span', { class: 'vn-choice-text', text: t`下一章：${next.title}` })])
      go.addEventListener('click', event => {
        event.stopPropagation()
        // 自动's own turn to the next chapter is not taken as well.
        clearTimeout(state.autoTimer)
        hideMenu()
        next.open()
      })
      rows.push(el('div', { class: 'vn-choice-row', style: '--i: 0' }, [go]))
    }
    const contents = el('button', { type: 'button', class: 'vn-menu-own', text: t`目录` })
    contents.addEventListener('click', event => {
      event.stopPropagation()
      deps.openBook?.()
    })
    openMenu(next ? t`本章完` : t`全书完`, next ? t`接着读下一章，或者从目录里挑一章` : t`读到最后一章了，可以从目录里挑一章重读`, rows, contents)
    // 目录 is on the card above and in the row of controls already.
    endRow.replaceChildren(el('span', { class: 'vn-turn-hint', text: next ? t`本章完` : t`全书完` }), menuNote, endPage())
    endRow.hidden = false
    // 自动 reads on into the next chapter.
    clearTimeout(state.autoTimer)
    if (next && state.auto) state.autoTimer = setTimeout(() => state.auto && state.phase === 'ended' && next.open(), 1500)
  }

  /** On a phone, 全文 stands with the turn's tools once it is read (style.css shows it there only). */
  const endPage = () => {
    const button = control(t`全文`, t`看这一轮的全文（R）`, () => page.open())
    button.classList.add('vn-end-page')
    return button
  }

  /** After the last line: the menu, and under the line the turn's tools and a word that it is the player's move. */
  function showEnd() {
    if (getChat()?.book) return showBookEnd()
    state.phase = 'ended'
    setSkipping(false)
    drawFast()
    const node = state.node
    const busy = isGenerating()
    menuNote.textContent = ''
    showMenu()
    const gate = deps.pendingGate()
    // 自动 reads on through a roll, after a moment to see what it is.
    if (gate?.kind === 'check' && state.auto) state.autoTimer = setTimeout(() => state.auto && state.phase === 'ended' && deps.pendingGate() && throwDie(), GATE_WAIT)
    // Only its thinking came: said here, where the text would be; what gets the text out of it comes before 重新生成, which costs a turn again.
    const thoughtOnly = Boolean(node?.thoughtOnly)
    const tools = [el('span', { class: 'vn-turn-hint', text: thoughtOnly ? t`这一轮只有思考，没有正文` : t`轮到你了` }), endPage(), ...deps.queueChips()]
    if (thoughtOnly) tools.push(control(t`从思考里取正文`, t`到对话里挑出思考里的正文，不用再调用模型`, () => {
      setOn(getChat()?.cardId, false)
      deps.editNode?.(node.id)
    }))
    if (node && node.siblingCount > 1) {
      const swipe = (delta, label) => control(label, '', () => selectNode(node.siblingIds[node.siblingIndex + delta]))
      const back = swipe(-1, '‹')
      back.disabled = busy || node.siblingIndex === 0
      const forward = swipe(1, '›')
      forward.disabled = busy || node.siblingIndex === node.siblingCount - 1
      tools.push(back, el('span', { class: 'vn-swipe', text: `${node.siblingIndex + 1}/${node.siblingCount}` }), forward)
    }
    // With the player's message deleted there is nothing to write it from again.
    if (node && node.id !== 'root' && getChat()?.path.some(other => other.id === node.parent)) {
      const again = control(t`重新生成`, '', () => regenerate(node.parent))
      again.disabled = busy
      tools.push(again)
    }
    // 重写选项, as under the reply in the transcript: not over a card's own options.
    const own = node && /<choices>/i.test(display(getChat(), node, true).raw ?? '')
    if (node && node.id !== 'root' && !node.compaction && !thoughtOnly && !node.closed && !gate && getChat()?.asksChoices && (own || !currentChoices().length)) {
      const label = own ? t`换一组选项` : t`补写选项`
      const redo = control(label, t`只重写这一轮结尾的四个行动选项，正文不动`, async () => {
        await rewriteChoices(node.id)
        if (state.on && state.phase === 'ended') showEnd()
      })
      redo.disabled = busy
      tools.push(redo)
    }
    tools.push(pencil(control(t`✎ 行动`, '', () => compose(true))))
    // 剧本: a fork here, picked the way the turn's choices are.
    const ways = plotWays(getChat())
    if (ways.length > 1) {
      tools.push(control(t`岔路`, t`自己选一条路，下一轮照着走`, () => showPlotFork()))
      // 到岔路主动问我: once a scene, in place of the choices.
      const view = getChat()?.plot
      const key = `${getChat()?.id}:${view?.progress.at}:${view?.progress.seen.length}`
      if (view?.askAtFork && !view.pending && state.forkAsked !== key) {
        state.forkAsked = key
        showPlotFork()
      }
    }
    if (menuNote.textContent) tools.splice(1, 0, menuNote)
    endRow.replaceChildren(...tools)
    endRow.hidden = false
    // 剧本: an ending read to its last line, once.
    if (node?.plot?.ended && state.plotEnded !== node.id) {
      state.plotEnded = node.id
      showPlotEnd(getChat(), node)
    }
  }

  // ─── Moving through the lines ──────────────────────────────────────
  function advance() {
    if (!state.on) return
    if (state.skipping) return setSkipping(false)
    if (state.phase === 'typing') {
      cancelTyping()
      return lineShown()
    }
    if (state.index + 1 < state.available) {
      state.index++
      return showStep(true)
    }
    if (state.streaming) {
      state.pending = true
      nextMark.className = 'vn-next wait'
      return
    }
    if (state.phase === 'ended') {
      if (menu.hidden && (currentChoices().length || deps.pendingGate())) return showMenu()
      return compose(true)
    }
    showEnd()
  }

  function back() {
    if (state.index <= 0) return
    state.index--
    setAuto(false)
    showStep(false)
  }

  function skip() {
    setAuto(false)
    if (state.streaming) state.follow = true
    if (!state.available) return
    state.index = state.available - 1
    showStep(false)
  }

  /** Straight to the turn's end, for what is chosen in 全文 before the last line was read: a fight or a roll is asked about there. Not read aloud. */
  function toEnd() {
    if (state.streaming || !state.available || state.phase === 'ended') return
    setAuto(false)
    state.index = state.available - 1
    state.readId = `${state.key}#${state.index}`
    showStep(false)
  }

  function setAuto(on) {
    const changed = state.auto !== on
    state.auto = on
    autoButton.classList.toggle('on', on)
    autoButton.setAttribute('aria-pressed', String(on))
    clearTimeout(state.autoTimer)
    if (changed && popKind === 'voice') renderPopOwn()
    if (on && state.phase === 'shown') lineShown()
  }

  // ─── The composer, the card's frames, the status bar, the turn's pictures ──
  /** The input box at the foot; opening it brings the turn's choices back too. */
  function compose(open) {
    // A book's chat is read, not written in.
    if (open && getChat()?.book) open = false
    stage.classList.toggle('vn-compose', open)
    actControl.classList.toggle('on', open)
    // The choices above keep clear of it.
    placeLayers()
    if (open) {
      deps.foldSim?.()
      // Filled while hidden, it has its height only now.
      fitInput?.()
      setAuto(false)
      setSkipping(false)
      if (state.phase === 'ended' && menu.hidden) showMenu()
      $('input')?.focus()
    }
  }

  /** A card's HTML in its frame, loaded at once (a lazy frame over the transcript never starts loading). */
  function frameOf(body, chat) {
    // A reply still being written has no floor yet: its page shows with its scripts off (the strictest policy, render.js
    // framePolicy) until it is done and drawn again with its floor. Never a frame with no policy at all.
    const frame = htmlFrame(body, (state.node && frameContext(chat, state.node)) || { scriptsOff: true, cardId: chat.cardId, hosts: Array.isArray(cardOf(chat.cardId)?.workshopHosts) ? cardOf(chat.cardId).workshopHosts : [] })
    frame.removeAttribute('loading')
    panelBodies.set(frame, body)
    return frame
  }

  // The pages in the panel, by frame: made again when what is trusted changes (the reviewer's 第 6 条 on 838d06d: a panel
  // kept its frame, scripts on, after its 正则集 was taken back, until the next step).
  const panelBodies = new WeakMap()
  function remakePanelFrames() {
    if (panel.hidden) return
    const chat = getChat()
    if (!chat) return
    // What its reply's pages may run, worked out again first (app.js replyDisplay keeps it for frameContext).
    if (state.node) display(chat, state.node, true)
    const old = [...panel.querySelectorAll('iframe')].filter(frame => panelBodies.has(frame))
    for (const frame of old) {
      const drawn = document.createDocumentFragment()
      drawn.append(frameOf(panelBodies.get(frame), chat))
      frame.before(state.node ? frames.hold(drawn) : drawn)
    }
    // What was lent goes back first (to be drawn again there, or out, by the same change); what was made here is gone.
    frames.giveBack(panel)
    for (const frame of old) if (panel.contains(frame)) frame.remove()
    if (state.node) frames.lend(panel, state.node.id)
  }
  addEventListener('agentTavernTrustChanged', remakePanelFrames)
  addEventListener('agentTavernTrustMarksChanged', remakePanelFrames)

  function showPanel(content, kind = 'step') {
    frames.giveBack(panel)
    panel.dataset.kind = kind
    // One still being written has no floor in the transcript yet: its page is its own, its scripts off (frameOf).
    const theirs = state.node && !state.streaming
    const drawn = document.createDocumentFragment()
    drawn.append(content)
    panel.replaceChildren(theirs ? frames.hold(drawn) : drawn)
    panel.hidden = false
    if (theirs) frames.lend(panel, state.node.id)
  }

  function closePanel() {
    frames.giveBack(panel)
    panel.hidden = true
    panel.replaceChildren()
  }

  function togglePanel(kind) {
    if (!panel.hidden && panel.dataset.kind === kind) return closePanel()
    const chat = getChat()
    const parts = [
      ...state.trailing.map(part => (part.kind === 'html' ? frameOf(part.body, chat) : el('pre', { class: 'code', text: part.body }))),
      state.node ? statusFor(chat, state.node) : null,
    ].filter(Boolean)
    if (!parts.length) return
    const close = control(t`收起`, '', () => closePanel())
    showPanel(el('div', { class: 'vn-status' }, [...parts, close]), kind)
  }

  /** The assistant message before a reply on the path. */
  function replyBefore(chat, node) {
    const index = chat.path.findIndex(item => item.id === node.id)
    return chat.path.slice(0, Math.max(0, index)).reverse().find(item => item.role === 'assistant') ?? null
  }

  /** What the HUD reads off a reply: its state, and the sheet when the rules keep one. `next`: the reply after it, on its way. */
  const hudValues = (reply, next) => (reply ? deps.hudValues(reply, next) : null)

  /** The line a reply's changes come with: the first where the rules were told of one; the end for a reply with no such mark. */
  function changeLine(node, steps) {
    const words = deps.changeWords?.(node) ?? null
    if (words === null) return Infinity
    const bare = text => String(text).replace(/【[^】]*】/g, '').replace(/[\s「」『』“”"*]/g, '')
    const tail = bare(words)
    if (!tail) return 0
    for (const size of [8, 4]) {
      const found = steps.findIndex(step => step.plain && bare(step.plain).includes(tail.slice(-size)))
      if (found >= 0) return found
    }
    return Infinity
  }

  /** The HUD: the state as the reply on screen left it once its changes are reached, the one before (with what the turn settled) until then. */
  function drawHud(chat) {
    // While a turn is written, the reply before it (its state is the one before).
    const node = state.node ?? latestReply(chat)
    const spec = node ? deps.hudSpec?.(chat, node) ?? null : null
    hudControl.hidden = !spec?.fields?.some(field => field.show !== 'hidden')
    const reached = Boolean(state.node) && state.reached === state.key
    hud.draw({ cardId: chat.cardId, spec, state: (state.node && !reached ? hudValues(replyBefore(chat, state.node), state.node) : hudValues(node)) ?? {} })
  }

  /** The reply read as far as its changes, or to its end: the HUD moves to its state, and what it changed pops up. */
  function reachEnd() {
    const chat = getChat()
    if (!chat || !state.node || state.reached === state.key) return
    state.reached = state.key
    drawHud(chat)
    const notes = changesOf(chat, state.node)
    hud.notify(notes)
    if (prefs.hudNotes !== false) feelChanges(notes)
  }

  /** What a reply changed. The rules say so themselves, with more to say about it than a variable has. */
  function changesOf(chat, node) {
    const before = replyBefore(chat, node)
    const spec = deps.hudSpec?.(chat, node) ?? null
    const own = spec ? { ...spec, fields: (spec.fields ?? []).filter(field => !field.path.startsWith('$game.')) } : null
    return [...changeNotes(own, hudValues(before), hudValues(node)), ...deps.sheetNotes(before, node)]
  }

  /** What was lost or won, felt: the picture takes it for a moment, with the sound that goes with it. */
  function feelChanges(notes) {
    const life = notes.find(note => note.field === 'life')
    const big = notes.some(note => note.kind === 'level' || note.kind === 'achievement')
    const kind = life?.delta < 0 ? 'hurt' : big ? 'bright' : life ? 'healed' : ''
    if (!kind) return
    deps.noteSound?.({ hurt: 'hit', bright: 'win', healed: 'heal' }[kind])
    pulse.className = 'vn-pulse'
    void pulse.offsetWidth
    pulse.classList.add(kind)
  }

  function drawStatus(chat) {
    statusButton.hidden = !(state.trailing.length || (state.node && statusFor(chat, state.node)))
  }

  /**
   * 配图在剧情里出现 (off unless turned on): a picture that has its line (image.anchor) fills the stage while that line is
   * on screen, and goes as the player reads on. The others stay in the corner.
   */
  function drawStepPicture() {
    const chat = getChat()
    const step = state.steps[state.index]
    // 读小说: a chapter's CG shows at its moment whatever 配图在剧情里出现 says.
    const on = (prefs.pictures || Boolean(chat?.book)) && state.on && !state.streaming && !state.skipping && state.node && step?.type === 'line'
    const images = on ? (chat?.path.find(node => node.id === state.node.id) ?? state.node)?.media?.images ?? [] : []
    const image = images.some(item => item.anchor) ? picturesOnLines(images, state.steps.map(item => (item.type === 'line' ? item.plain ?? '' : ''))).get(state.index) : null
    const src = image ? `/api/media/${chat.id}/${image.file}` : ''
    if ((stepPicture.dataset.src ?? '') === src) return
    stepPicture.dataset.src = src
    const show = () => {
      for (const old of [...stepPicture.children]) if (old.dataset.src !== src) {
        old.classList.remove('show')
        setTimeout(() => old.remove(), 700)
      }
      root.classList.toggle('picturing', Boolean(src))
    }
    if (!src) return show()
    const img = el('img', { src, alt: '' })
    const layer = el('div', { class: 'vn-step-layer', 'data-src': src, style: `--picture: url("${src}")` }, [img])
    img.addEventListener('load', () => {
      if (stepPicture.dataset.src !== src) return
      // Near the screen's own shape it fills it; else it is shown whole, over a blur of itself.
      const shape = (img.naturalWidth / img.naturalHeight) / (root.clientWidth / Math.max(1, root.clientHeight))
      layer.classList.toggle('whole', shape > 1.45 || shape < 0.69)
      stepPicture.append(layer)
      void layer.offsetWidth
      layer.classList.add('show')
      show()
    })
    img.addEventListener('error', () => {
      if (stepPicture.dataset.src !== src) return
      show()
      root.classList.remove('picturing')
    })
  }

  /** The turn's illustrations (配图) as a CG: a small picture in the corner, opened full size. */
  function drawCg(chat) {
    wearControl.hidden = !deps.hasWardrobe?.()
    // From the chat as it is now: a picture just drawn joined that copy of the reply.
    const images = (chat?.path.find(node => node.id === state.node?.id) ?? state.node)?.media?.images ?? []
    const last = images.at(-1)
    if (state.index >= 0) drawStepPicture()
    cgButton.hidden = !last
    // Only the corner picture goes: a CG or the 回廊 open from an earlier turn stays until it is closed.
    if (!last) return void delete cgButton.dataset.src
    const src = `/api/media/${chat.id}/${last.file}`
    if (cgButton.dataset.src === src) return
    cgButton.dataset.src = src
    cgButton.replaceChildren(el('img', { src, alt: '' }), el('span', { text: images.length > 1 ? `CG ${images.length}` : 'CG' }))
  }

  /**
   * Every illustration on the story's path so far, oldest first, with the turn it belongs to (0: the opening); with
   * them, the card's CG each reply marked (【CG|组名】), as `card` ones: those are the card's, not drawn here.
   */
  function allCgs(chat) {
    const out = []
    let turn = 0
    const groups = chat ? (shownCgs(chat.cardId) ?? []) : []
    for (const node of chat?.path ?? []) {
      if (node.role === 'user') turn += 1
      if (node.role !== 'assistant') continue
      for (const image of node.media?.images ?? []) out.push({ src: `/api/media/${chat.id}/${image.file}`, file: image.file, nodeId: node.id, turn, prompt: image.prompt ?? '' })
      if (!groups.length) continue
      const marked = new Set()
      for (const [, name] of String(node.text ?? '').matchAll(CG_MARK)) {
        const group = matchScene(name, groups)
        if (!group || marked.has(group.id)) continue
        marked.add(group.id)
        // 卡的画风 (plans/37): the group in each of the card's styles, each picture saying which.
        const artSet = cast.art.get(chat.cardId)
        for (const { picture, style } of groupByStyle(group, artSet)) out.push({ src: cgSrc(chat.cardId, picture), file: picture.file, nodeId: node.id, turn, prompt: group.name, card: chat.cardId, ...(hasStyles(artSet) ? { style: styleName(artSet, style) } : {}) })
      }
    }
    return out
  }
  const cgLabel = cg => [cg.turn ? t`第 ${cg.turn} 轮` : t`开场`, cg.card ? cg.prompt : '', cg.style ?? ''].filter(Boolean).join(' · ')

  /** 画 CG: the reply on screen, up to the line being read. */
  function drawMoment() {
    const node = state.node
    if (!getChat() || !node) return
    if (state.streaming) return toast(t`等这段写完再画`)
    const lines = state.steps.slice(0, state.index + 1).filter(step => step.type === 'line' && step.plain)
    const moment = lines.slice(-MOMENT_LINES).map(step => (step.speaker && !step.plain.includes(step.speaker) ? `${shownName(step.speaker)}: ${step.plain}` : step.plain)).join('\n')
    if (!moment.trim()) return toast(t`这一轮没有能读的正文`)
    if (!deps.drawMoment(node, moment, lines.at(-1).plain)) toast(t`这一轮的图还在画`)
  }

  /**
   * The picture's frame in openCg and showCardCg (web/zoom-view.js): two fingers or the wheel make it bigger, a finger or
   * the mouse drags it about once it is, a swipe at its whole size turns to the next, a double tap goes in and out; with
   * its 铺满 / 看全貌 button. → { frame, button, view }
   */
  function cgZoom(options) {
    const frame = el('div', { class: 'vn-cg-frame' })
    const button = control(t`铺满`, t`铺满屏幕 / 看全貌（双击画面也行；双指或滚轮缩放，放大后拖动看别处；键盘 + − 0）`, () => view.toggle())
    button.classList.add('vn-cg-fit')
    const view = zoomView(frame, {
      ...options,
      onChange: ({ zoomed, covers }) => {
        button.textContent = zoomed ? t`看全貌` : covers ? t`铺满` : t`放大`
        button.setAttribute('aria-pressed', String(zoomed))
      },
    })
    state.cgZoom?.destroy()
    state.cgZoom = view
    return { frame, button, view }
  }
  /** ‹ › at the sides, big enough for a thumb, apart from 关闭. */
  const cgSides = (on, step) => (on ? [
    Object.assign(control('‹', t`上一张（←，或在画面上往右滑）`, () => step(-1)), { className: 'vn-btn vn-cg-side prev' }),
    Object.assign(control('›', t`下一张（→，或在画面上往左滑）`, () => step(1)), { className: 'vn-btn vn-cg-side next' }),
  ] : [])

  /**
   * One picture full size, ‹ › through all of them (←/→), with 重画 and 改提示词. Without `start`,
   * this turn's newest; from the gallery, closing it in any way goes back to the gallery.
   */
  function openCg(start = null, fromGallery = false) {
    const chat = getChat()
    let all = allCgs(chat)
    if (!chat || !all.length) return
    setAuto(false)
    closePop()
    let at = start ?? Math.max(0, all.findLastIndex(cg => cg.nodeId === state.node?.id))
    // 动态 CG: the card's video plays here muted and looping; the element swaps when stepping between a video and a picture.
    let picture = el('img', { alt: '' })
    const count = el('span', { class: 'vn-cg-count' })
    const note = el('span', { class: 'vn-cg-note', hidden: true })
    /** What the buttons work on: the picture on screen, from the chat as it is now. */
    const onScreen = () => {
      const now = getChat()
      const node = now?.path.find(item => item.id === all[at].nodeId)
      const image = node?.media?.images?.find(item => item.file === all[at].file)
      return image ? { chatId: now.id, node, image } : null
    }
    const redraw = control(t`重画`, t`同一段提示词再画一张换掉这张，可以先选画图方式和模型；这张留在旧图里`, () => {
      const here = onScreen()
      if (here) deps.redrawPicture(here.node, here.image, here.chatId)
    })
    const edit = control(t`改提示词`, t`改这张图的提示词再画，新画的换掉这张`, () => {
      const here = onScreen()
      if (here) deps.editPicturePrompt(here.node, here.image, here.chatId)
    })
    const keep = control(t`存为 CG`, t`放进卡的 CG：剧情再写到这一幕时全屏放`, () => {
      const here = onScreen()
      if (here) deps.keepCg?.(getChat(), here.node, here.image)
    })
    const show = () => {
      state.cgAt = at
      const video = isVideoCg(all[at].file)
      if (video !== (picture.tagName === 'VIDEO')) {
        const fresh = video ? el('video', { muted: true, loop: true, autoplay: true, playsinline: true }) : el('img', { alt: '' })
        picture = fresh
      }
      zoom.view.show(picture)
      if (picture.getAttribute('src') !== all[at].src) {
        picture.src = all[at].src
        if (video) {
          picture.muted = true
          picture.play?.()?.catch?.(() => {})
        }
      }
      if (video) picture.setAttribute('aria-label', all[at].prompt)
      else picture.alt = all[at].prompt
      count.textContent = `${cgLabel(all[at])} · ${at + 1} / ${all.length}`
      const work = deps.pictureWork?.(getChat()?.id) ?? { jobs: [], failures: [] }
      const job = work.jobs.find(item => item.nodeId === all[at].nodeId)
      const failure = work.failures.find(item => item.nodeId === all[at].nodeId)
      // The card's own CG is not drawn here: nothing to draw again.
      redraw.disabled = edit.disabled = Boolean(job) || Boolean(all[at].card)
      keep.hidden = Boolean(all[at].card) || chat.cardId === 'direct'
      note.textContent = job ? t`这一轮的新图正在画…` : failure ? t`配图没画出来：${failure.message}` : ''
      note.classList.toggle('bad', !job && Boolean(failure))
      note.hidden = !note.textContent
    }
    // A picture redrawn comes in here: in the place of the one it replaces.
    state.cgRefresh = () => {
      const now = allCgs(getChat())
      if (!now.length) return closeCg()
      const same = now.findIndex(cg => cg.src === all[at].src)
      at = same >= 0 ? same : Math.min(at, now.length - 1)
      all = now
      show()
    }
    const step = by => {
      at = (at + by + all.length) % all.length
      show()
    }
    // A tap shows or hides the buttons (the whole picture, nothing over it); a click beside the picture closes it, with
    // a mouse only: a finger that misses a button never closes what it is looking at.
    const zoom = cgZoom({
      onTap: ({ onPicture, mouse }) => (mouse && !onPicture ? leaveCg() : cgView.classList.toggle('bare')),
      onStep: by => step(by),
      canStep: () => all.length > 1,
    })
    cgView.replaceChildren(zoom.frame, ...cgSides(all.length > 1, step), el('div', { class: 'vn-cg-tools vn-cg-top' }, [
      count,
      zoom.button,
      // Opened from the gallery, 关闭 is the way back to it.
      Object.assign(control(fromGallery ? t`‹ 回廊` : t`✕ 关闭`, fromGallery ? t`回到 CG 回廊（Esc）` : t`关闭（Esc）`, () => leaveCg()), { className: 'vn-btn vn-cg-close' }),
    ]), el('div', { class: 'vn-cg-tools vn-cg-bottom' }, [
      fromGallery ? null : control(t`回廊`, t`这条故事线上所有的 CG（G）`, () => openGallery(state.cgAt)),
      redraw,
      edit,
      keep,
      control(t`导出`, t`把这张存下来`, () => exportCg(all[at])),
      note,
    ].filter(Boolean)))
    Object.assign(cgView.dataset, { mode: 'one', back: fromGallery ? '1' : '' })
    cgView.classList.remove('bare')
    state.cgStep = step
    show()
    cgView.hidden = false
  }

  /** CG 回廊: every picture on the story's path as a wall of thumbnails, this turn's marked; `from`, the one just looked at, in view. */
  function openGallery(from = null) {
    const chat = getChat()
    if (!chat) return
    const all = allCgs(chat)
    setAuto(false)
    closePop()
    const grid = el('div', { class: 'vn-gallery-grid' }, all.map((cg, i) => {
      const item = el('button', { type: 'button', class: `vn-gallery-item${cg.nodeId === state.node?.id ? ' here' : ''}`, title: cg.prompt }, [isVideoCg(cg.file) ? videoThumb(cg.src) : el('img', { src: cg.src, alt: '', loading: 'lazy' }), el('span', { text: cgLabel(cg) })])
      if (isVideoCg(cg.file)) hoverPlay(item)
      item.addEventListener('click', event => {
        event.stopPropagation()
        openCg(i, true)
      })
      return item
    }))
    cgView.replaceChildren(el('section', { class: 'vn-gallery' }, [
      el('div', { class: 'vn-gallery-head' }, [
        el('b', { text: t`CG 回廊` }),
        el('span', { class: 'muted small', text: all.length ? t`这条故事线上的 ${all.length} 张配图` : '' }),
        deps.rulesRunning() ? control(t`成就`, t`这条故事线上做到的事`, () => deps.openBag('deeds')) : null,
        all.length ? control(t`全部导出`, t`这条故事线上的 CG 打成一个压缩包；别的对话和卡的图在「图库」里`, () => exportCgs(chat, all)) : null,
        control(t`关闭`, t`Esc`, () => closeCg()),
      ]),
      all.length ? grid : el('p', { class: 'vn-waiting', text: t`这条故事线上还没有配图。右上角「配图」开着时，新回复会自动配图。` }),
    ]))
    Object.assign(cgView.dataset, { mode: 'gallery', back: '' })
    cgView.classList.remove('bare')
    state.cgZoom?.destroy()
    state.cgZoom = null
    state.cgStep = null
    state.cgAt = null
    state.cgRefresh = null
    cgView.hidden = false
    ;(from === null ? grid.querySelector('.here') : grid.children[from])?.scrollIntoView({ block: 'center' })
  }

  /** One CG saved under the chat's title and its turn. */
  function exportCg(cg) {
    const title = getChat()?.title ?? 'CG'
    const mime = { png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm' }[cg.file.split('.').pop()] ?? 'image/jpeg'
    deps.download(cg.src, `${title} ${cgLabel(cg)} ${cg.file}`, mime)
  }

  /** CG 回廊's 全部导出: the story line's pictures as a zip, through 图库's export (server/gallery.mjs). */
  const exportCgs = guard(async (chat, all) => {
    const { path, count, missing } = await api('/api/gallery/export', { method: 'POST', body: { ids: all.map(cg => (cg.card ? `cg:${cg.card}:${cg.file}` : `reply:${chat.id}:${cg.file}`)) } })
    deps.download(path, `${chat.title || 'CG'}.zip`, 'application/zip')
    toast(missing ? t`导出了 ${count} 张，${missing} 张已经不在了` : t`导出了 ${count} 张`, 5000)
  })

  function closeCg() {
    cgView.hidden = true
    cgView.replaceChildren()
    cgView.classList.remove('bare')
    state.cgZoom?.destroy()
    state.cgZoom = null
    state.cgStep = null
    state.cgAt = null
    state.cgRefresh = null
    state.cgNext = null
    state.cgDone = null
  }

  /** Out of what is showing: a picture opened from the gallery goes back to it, the card's CG to the story, anything else closes. */
  const leaveCg = () => (cgView.dataset.back ? openGallery(state.cgAt) : state.cgDone ? state.cgDone() : closeCg())
  cgButton.addEventListener('click', event => {
    event.stopPropagation()
    openCg()
  })
  // A picture's own taps are its frame's (cgZoom): a click here is beside the 回廊 window, which closes it.
  cgView.addEventListener('click', event => {
    event.stopPropagation()
    if (event.target === cgView && cgView.dataset.mode === 'gallery') leaveCg()
  })

  /**
   * Where the story is (the newest reply that says, or the one being written
   * once its first lines are complete): the sign, the tint for the time of day, the weather.
   */
  function drawScene(chat, writing) {
    // Where the line on screen happens (its reply's header lines), else where the newest reply says. A book's chapter
    // (读小说) is where it says itself: one not tidied yet says nowhere, rather than the chapter read before.
    let where = state.stepWhere ?? latestPlace(chat.book ? (state.node ? [state.node] : []) : chat.path)
    if (writing && !state.stepWhere) {
      // Complete lines only: a header still being written would name half a place.
      const live = placeIn(writing.slice(0, writing.lastIndexOf('\n') + 1), { keep: false })
      if (live?.place) where = live
    }
    root.dataset.time = timeOfDay(where?.time) ?? ''
    sceneWeather = weatherOf(where?.weather) ?? ''
    paintWeather()
    deps.sceneSound(sceneWeather, where?.place ?? '')
    const parts = where ? [where.time, where.place, where.weather].filter(Boolean) : []
    sign.replaceChildren(...(parts.length ? [timeBox(el, parts)] : []))
    sign.hidden = !parts.length
    // A later date: the day's title (which names the place too).
    let turned = false
    if (state.day && where?.time) {
      const next = advanceDay(state.day.at, where.time)
      state.day.at = { day: next.day, date: next.date }
      if (next.changed) turned = turnDay(next.day, where)
    }
    // A new place: its name fades in for a moment.
    if (where?.place && where.place !== state.place) {
      // Not across a chapter's title (读小说): the sign names the place meanwhile.
      if (state.place !== undefined && !turned && performance.now() > chapterUntil) {
        // A way (上城区街道→下城区街巷→…) breaks after its arrows, each place kept whole where it fits.
        title.replaceChildren(...where.place.split(/(?<=→)/).map(part => el('span', { text: part })))
        title.hidden = false
        title.classList.remove('show')
        void title.offsetWidth
        title.classList.add('show')
      }
      state.place = where.place
    }
    showScene(chat, where, Boolean(writing))
  }

  /**
   * 剧本: a new scene's title once, when its reply is in: a new chapter across the picture (as a day's), a scene of the
   * same chapter on the sign of a place. The replies already there when the chat opens show none.
   */
  function enteredScene(chat, node) {
    if (state.plotChat !== chat.id) {
      state.plotChat = chat.id
      state.plotShown = new Set(chat.path.map(item => item.id))
      return
    }
    const view = chat.plot
    if (!view || !node.plot || state.plotShown.has(node.id)) return
    // Into a scene by the model's word (on the reply), or by the player's (a way picked, a jump: on their message).
    const asked = chat.path.find(item => item.id === node.parent)
    const jumped = asked?.plotSet?.of === view.copy.id ? asked.plotSet.at : null
    if (!node.plot.from && !jumped) return
    state.plotShown.add(node.id)
    const scene = view.copy.scenes.find(item => item.id === node.plot.at)
    const fromId = node.plot.from && node.plot.from !== jumped ? node.plot.from : chat.path.slice(0, chat.path.indexOf(asked)).findLast(item => item.role === 'assistant' && item.plot?.of === view.copy.id)?.plot.at
    const from = view.copy.scenes.find(item => item.id === fromId)
    if (!scene) return
    // 卷: into another volume of the plot, its name across the picture, the chapter and the scene under it.
    const volumes = view.copy.volumes?.length > 1 ? view.copy.volumes : []
    const volumeOf = item => (volumes.some(volume => volume.id === item?.volume) ? item.volume : volumes[0]?.id)
    const volume = from && volumeOf(scene) !== volumeOf(from) ? volumes.find(item => item.id === volumeOf(scene)) : null
    if (volume || (scene.chapter && scene.chapter !== from?.chapter)) {
      chapter.replaceChildren(el('b', { text: volume ? volume.name : scene.chapter }), el('span', { text: volume && scene.chapter ? `${scene.chapter} · ${scene.title}` : scene.title }))
      chapter.classList.remove('show')
      void chapter.offsetWidth
      chapter.classList.add('show')
    } else {
      title.textContent = scene.title
      title.hidden = false
      title.classList.remove('show')
      void title.offsetWidth
      title.classList.add('show')
    }
  }

  /** 剧本: the ending a reply played out, once it is read to its end: three ways on, or stay and read. */
  function showPlotEnd(chat, node) {
    const view = chat.plot
    const scene = view?.copy.scenes.find(item => item.id === node.plot?.at)
    if (!scene?.ending) return
    const names = { good: t`圆满结局`, normal: t`结局`, sad: t`遗憾结局`, hidden: t`隐藏结局` }
    const button = (label, then, primary = false) => el('button', { type: 'button', class: `vn-btn${primary ? ' primary' : ''}`, text: label, onclick: guard(async event => {
      event.stopPropagation()
      plotEnd.hidden = true
      await then()
    }) })
    plotEnd.className = `vn-plot-end ${scene.ending.kind}`
    plotEnd.replaceChildren(el('div', { class: 'vn-plot-end-card' }, [
      el('span', { class: 'vn-plot-end-kind', text: names[scene.ending.kind] ?? t`结局` }),
      el('h2', { text: scene.title }),
      scene.ending.text ? el('p', { text: scene.ending.text }) : null,
      el('p', { class: 'vn-plot-end-meta', text: t`「${view.copy.name}」· 走过 ${node.plot.seen.length + 1} 幕` }),
      el('p', { class: 'vn-plot-end-route', text: [...node.plot.seen, node.plot.at].map(id => plotScene(view.copy, id)?.title).filter(Boolean).join(' → ') }),
      node.plot.first ? el('p', { class: 'vn-plot-end-new', text: t`新结局` }) : null,
      el('div', { class: 'vn-plot-end-tools' }, [
        button(t`继续写下去`, () => deps.plotAct?.({ action: 'stop' })),
        button(t`回到岔路口`, () => deps.openPlotMap?.({ fork: true })),
        button(t`开新对话`, () => deps.newChat?.(), true),
        button(t`留在这里`, () => {}),
      ]),
    ].filter(Boolean)))
    plotEnd.hidden = false
  }

  /**
   * A later day: its title across the picture for a moment, once a reply (none for
   * the reply already there when the chat opens). → whether it showed.
   */
  function turnDay(day, where) {
    if (!state.day || state.day.quiet || state.day.shown) return false
    state.day.shown = true
    // The day count is the title; the date line says the rest.
    const time = String(where?.time ?? '').replace(/第\s*[\d零〇一二两三四五六七八九十百]+\s*[天日]|\bday\s*\d+\b/i, '').trim() // i18n-ignore: a day count
    const when = [time, where?.weather].filter(Boolean).join(' · ')
    chapter.replaceChildren(...[el('b', { text: t`第 ${day} 天` }), when ? el('span', { text: when }) : null, where?.place ? el('span', { text: where.place }) : null].filter(Boolean))
    chapter.classList.remove('show')
    void chapter.offsetWidth
    chapter.classList.add('show')
    return true
  }

  // ─── Pictures drawn for the card (server/scenes.mjs): one at a time per card ──
  // `tried`: 立绘 drawn by themselves once this session; one that still gives no picture (no plain background to cut
  // out) is offered again (画立绘), not drawn again and again.
  // preparing: cards 做成视觉小说 / 一键备齐 is getting ready (nothing drawn by itself meanwhile, with the settings' 画图方式).
  const art = { jobs: new Map(), queue: new Map(), failed: new Set(), tried: new Set(), error: null, preparing: new Set(), done: new Map() }
  // done: cardId → the latest pictures finished, newest first ({ label, key, ok, message, at, job }), for 画图进度.
  const DONE_KEPT = 40
  // The same news in the library (场景 / 立绘): the window covers the chip under the time box.
  const libraryStatus = el('div', { class: 'vn-library-status', hidden: true, 'aria-live': 'polite' })
  let libraryClock = null

  /**
   * Draws a scene or a 立绘. One runs per card; the rest wait their turn, the one nearest the reading first (takeNext).
   * @param job - { key, label, url, body, done(data), spot }: spot { chapter, frac } a picture a book's chapter needs
   *   further on (读小说, drawn ahead); without one it is wanted now (on screen, or asked for) and goes first.
   *   A job of several steps (立绘微动: read the picture, edit the eyes twice, paste, save) has run(signal, report) in
   *   place of url and body: it does them, report(text) saying which step it is at, and resolves to what done takes.
   *   `byItself`: the page draws it without being asked just now; the server is told (ChatGPT 会员 may be kept from it).
   *   `again`: what 重试 does in place of queueing it again (an outfit of the 换装间 brings its faces).
   * @returns whether it was queued (false: already there).
   */
  function enqueue(cardId, job) {
    const running = art.jobs.get(cardId)
    const queue = art.queue.get(cardId) ?? []
    const waiting = queue.findIndex(other => other.key === job.key)
    // The same picture asked for again: once is enough, unless this time with a 画图方式 picked for it (一键备齐)
    // and the one there goes another way (drawn by itself, as the settings say): the picked one takes its place.
    const same = other => JSON.stringify(other.body ?? {}) === JSON.stringify(job.body ?? {})
    const there = running?.key === job.key ? running : queue[waiting]
    if (there && (!job.body?.backend || same(there))) {
      // Wanted now after all (on screen, asked for): it goes first.
      if (!job.spot && there.spot) there.spot = null
      if (!job.byItself) there.byItself = false
      return false
    }
    if (art.error?.key === job.key) art.error = null
    if (waiting >= 0) queue.splice(waiting, 1)
    if (running?.key === job.key) running.controller.abort()
    if (!art.jobs.has(cardId)) {
      runJob(cardId, job)
      return true
    }
    art.queue.set(cardId, [...queue, job])
    drawChip()
    return true
  }

  /** 重试 of one that failed. */
  function drawAgain(cardId, job) {
    art.failed.delete(job.key)
    if (job.again) job.again()
    else enqueue(cardId, { ...job, byItself: false })
  }

  /** Those waiting for a card are not drawn after all. */
  function dropQueue(cardId) {
    art.queue.set(cardId, [])
    drawChip()
    if (progress?.box.open) progress.render()
  }

  /** Where the book open is read: its chapter and how far into it (0–1); null when no book is read here. */
  function readingSpot(cardId) {
    if (!state.on || state.cardId !== cardId || state.node?.chapter == null || !state.steps.length) return null
    return { chapter: state.node.chapter, frac: Math.max(0, state.index) / state.steps.length }
  }

  /**
   * The waiting pictures in the order they will be drawn: those wanted now first, as asked; then a book's, from where
   * it is read on (the rest of this chapter, then the next ones), those already read past last.
   */
  function ranked(cardId) {
    const here = readingSpot(cardId)
    const rank = job => {
      if (!job.spot) return -1
      if (!here) return job.spot.chapter + job.spot.frac
      const ahead = job.spot.chapter - here.chapter
      if (ahead === 0) return job.spot.frac >= here.frac - 0.05 ? job.spot.frac - here.frac : 5000 + job.spot.frac
      return ahead > 0 ? ahead + job.spot.frac : 10000 - ahead + job.spot.frac
    }
    return (art.queue.get(cardId) ?? []).map((job, i) => ({ job, i, r: rank(job) })).sort((a, b) => a.r - b.r || a.i - b.i).map(item => item.job)
  }

  function takeNext(cardId) {
    const queue = art.queue.get(cardId) ?? []
    const next = ranked(cardId)[0]
    if (!next) return null
    queue.splice(queue.indexOf(next), 1)
    return next
  }

  function noteDone(cardId, job, ok, message = '') {
    const list = art.done.get(cardId) ?? []
    list.unshift({ label: job.label, key: job.key, ok, message, at: Date.now(), job })
    art.done.set(cardId, list.slice(0, DONE_KEPT))
  }

  async function runJob(cardId, job) {
    const controller = new AbortController()
    // The player may ask for it while it waits (enqueue): `running` says so, not `job`.
    const running = { ...job, controller, started: Date.now() }
    art.jobs.set(cardId, running)
    drawChip()
    const tick = setInterval(drawChip, 1000)
    try {
      // 读小说: a chapter's CG being drawn goes first; pictures are drawn one at a time.
      while (getChat()?.book && deps.pictureWork?.(getChat().id)?.jobs.length && !controller.signal.aborted) await new Promise(resolve => setTimeout(resolve, 1500))
      if (controller.signal.aborted) throw new Error(t`已取消`)
      // The player may have picked a background while this chapter's pictures were waiting.
      if (job.spot && job.key.startsWith('scene:') && scenes.own.get(cardId)?.scope === 'all') return
      let data
      if (job.run) {
        data = await job.run(controller.signal, text => {
          const running = art.jobs.get(cardId)
          if (running?.controller !== controller) return
          running.step = String(text ?? '')
          drawChip()
          if (progress?.box.open) progress.render()
        })
      } else {
        const res = await fetch(job.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' },
          // `now`: what is taken as its turn comes, not as it was queued (背景画成 changed while a dozen wait).
          body: JSON.stringify({ ...job.body, ...job.now?.(), ...(running.byItself ? { auto: true } : {}) }),
          signal: controller.signal,
        })
        data = await res.json().catch(() => ({}))
        if (!res.ok) throw Object.assign(new Error(data.error || t`请求失败（${res.status}）`), { code: data.code })
      }
      job.done(data)
      noteDone(cardId, job, true)
      justDrawn.add(job.key)
      if (data.note) toast(data.note, 6000)
    } catch (error) {
      // Failed or cancelled (取消): not drawn again by itself; 画一张, 画立绘, 重试 and the library still can.
      // Stopped by leaving the mode: as if never asked.
      if (!art.jobs.get(cardId)?.dropped) art.failed.add(job.key)
      // Kept from the ChatGPT plan by its switch: left out without a word; 场景 still offers it.
      if (running.byItself && error.code === 'chatgpt_not_allowed') return
      if (!controller.signal.aborted) art.error = { cardId, key: job.key, label: job.label, message: error.message, job }
      if (!art.jobs.get(cardId)?.dropped) noteDone(cardId, job, false, controller.signal.aborted ? t`取消了` : error.message)
    } finally {
      clearInterval(tick)
      art.jobs.delete(cardId)
      const chat = getChat()
      if (chat?.cardId === cardId && state.on) {
        drawScene(chat, null)
        // A new picture may bring someone onto the stage.
        cast.none.clear()
        drawStage()
      }
      if (library?.open) renderLibrary()
      closetUi?.refresh(cardId)
      const next = takeNext(cardId)
      if (next) runJob(cardId, next)
      else drawChip()
    }
  }

  /** The small sign under the time box: what is being drawn, what failed, what (先问) could be. */
  function drawChip() {
    const cardId = state.cardId
    const job = cardId ? art.jobs.get(cardId) : null
    const waiting = cardId ? (art.queue.get(cardId) ?? []).length : 0
    const parts = []
    if (job) {
      parts.push(el('span', { text: t`正在画「${job.label}」· ${Math.round((Date.now() - job.started) / 1000)} 秒${waiting ? t`，还有 ${waiting} 张排着` : ''}` + (job.step ? ` · ${job.step}` : '') }))
      parts.push(control(t`取消`, '', () => job.controller.abort()))
      parts.push(control(t`看进度`, t`画图进度：正在画的、排着的、画好的和没画成的`, () => openProgress(cardId)))
    }
    // The replies' own pictures (配图): their frames are in the story, out of sight here.
    const pictures = deps.pictureWork?.(getChat()?.id) ?? { jobs: [], failures: [] }
    for (const picture of pictures.jobs) {
      const seconds = Math.max(0, Math.round((Date.now() - picture.started) / 1000))
      parts.push(el('span', { text: picture.drawing ? t`正在画配图${picture.backend ? ` · ${picture.backend}` : ''} · ${seconds} 秒` : t`正在构思配图 · 写提示词 · ${seconds} 秒` }))
      parts.push(control(t`取消`, '', picture.cancel))
    }
    for (const failure of pictures.failures) {
      parts.push(el('span', { class: 'bad', text: failure.drawing ? t`配图没画出来：${failure.message}` : t`配图的提示词没写出来：${failure.message}` }))
      parts.push(control(t`重试`, '', failure.retry))
      parts.push(control(t`关掉`, '', failure.dismiss))
    }
    const failed = art.error
    if (failed && failed.cardId === cardId) {
      parts.push(el('span', { class: 'bad', text: t`「${failed.label}」没画成：${failed.message}` }))
      parts.push(control(t`重试`, '', () => drawAgain(cardId, failed.job)))
      parts.push(control(t`关掉`, '', () => {
        art.error = null
        drawChip()
      }))
    }
    const now = scenes.current
    if (!job && now?.cardId === cardId && now.place && !now.scene && scenes.own.has(cardId) && prefs.newScene === 'ask' && scenes.own.get(cardId)?.scope !== 'all') {
      parts.push(el('span', { text: t`新地点「${now.place}」还没有背景` }))
      parts.push(control(t`画一张`, '', () => drawPlace(cardId, now.place)))
    }
    const missing = cast.missing
    const offered = missing && (prefs.newSprite === 'ask' || art.tried.has(`sprite:${missing.entry.id}`))
    if (offered && missing.cardId === cardId && !art.jobs.get(cardId)?.key.endsWith(missing.entry.id)) {
      const trouble = spriteTrouble(cardId, missing.entry.id)
      parts.push(el('span', { text: trouble ? t`「${missing.entry.name}」的立绘用不了：${trouble}` : t`「${missing.entry.name}」还没有立绘` }))
      parts.push(control(t`画立绘`, '', () => drawSprite(cardId, missing.entry)))
    }
    sceneChip.replaceChildren(...parts)
    sceneChip.hidden = !parts.length
    drawLibraryStatus()
  }

  /** What is being drawn (or failed) for the library's card. Built again only when that changes, so its buttons stay clickable while the seconds tick. */
  function drawLibraryStatus() {
    const cardId = getChat()?.cardId
    const job = cardId ? art.jobs.get(cardId) : null
    const waiting = cardId ? (art.queue.get(cardId) ?? []).length : 0
    const failed = art.error?.cardId === cardId ? art.error : null
    const line = job ? t`正在画「${job.label}」· ${Math.round((Date.now() - job.started) / 1000)} 秒${waiting ? t`，还有 ${waiting} 张排着` : ''}` + (job.step ? ` · ${job.step}` : '') : ''
    const shown = [job?.key, job?.started, job?.step, waiting, failed?.key, failed?.message].join('|')
    if (shown === libraryStatus.dataset.shown) {
      if (libraryClock) libraryClock.textContent = line
      return
    }
    libraryStatus.dataset.shown = shown
    libraryClock = job ? el('span', { text: line }) : null
    const parts = []
    if (job) parts.push(el('span', { class: 'vn-library-spin', 'aria-hidden': 'true' }), libraryClock, act(t`取消`, () => job.controller.abort()), act(t`看进度`, () => openProgress(cardId)))
    if (failed) {
      parts.push(el('span', { class: 'bad', text: t`「${failed.label}」没画成：${failed.message}` }))
      parts.push(act(t`重试`, () => drawAgain(cardId, failed.job)))
      parts.push(act(t`关掉`, () => {
        art.error = null
        drawChip()
      }))
    }
    // Over the list, and come or gone it would push what is being looked at down or up.
    const kept = library?.open && library.scrollTop ? scrollOf(library) : null
    libraryStatus.replaceChildren(...parts)
    libraryStatus.hidden = !parts.length
    if (kept) scrollBack(library, kept)
  }

  // ─── Scenes: a background per place, drawn once per card ──────────
  // own: each card's 自选背景 ({ file, scope }, or null), read with its list.
  const scenes = { lists: new Map(), own: new Map(), loading: new Map(), current: null }
  const pins = () => recall(PINS_KEY, {})

  async function scenesOf(cardId) {
    if (scenes.lists.has(cardId) && scenes.own.has(cardId)) return scenes.lists.get(cardId)
    if (!scenes.loading.has(cardId)) {
      const loading = api(`/api/cards/${cardId}/scenes`)
        .then(view => {
          scenes.own.set(cardId, view.own ?? null)
          scenes.lists.set(cardId, view.scenes)
          return view.scenes
        })
        .catch(() => [])
        .finally(() => scenes.loading.delete(cardId))
      scenes.loading.set(cardId, loading)
    }
    return scenes.loading.get(cardId)
  }

  // ─── 卡的 CG: groups of pictures the card brings (server/card-cgs.mjs) ──
  // A reply's 【CG|组名】 opens its group full screen from the line after it: the pictures one by one
  // (click, Enter or →), then the story goes on. The list is kept per card; the library changes it.
  const cardCgs = { lists: new Map(), loading: new Map() }
  // A reply's 【CG|组名】 as the text keeps it (CG 回廊 lists what each reply showed).
  const CG_MARK = /【\s*(?:CG|cg|插图|事件图)\s*[|｜]\s*([^【】\n]{1,40}?)\s*】/g

  function cgsOf(cardId) {
    if (cardCgs.lists.has(cardId)) return Promise.resolve(cardCgs.lists.get(cardId))
    if (!cardCgs.loading.has(cardId)) {
      cardCgs.loading.set(cardId, api(`/api/cards/${cardId}/cgs`)
        .then(view => {
          cast.art.set(cardId, view.artStyles ?? null)
          return view.groups
        })
        .catch(() => [])
        .then(list => {
          cardCgs.lists.set(cardId, list)
          cardCgs.loading.delete(cardId)
          return list
        }))
    }
    return cardCgs.loading.get(cardId)
  }
  /** The groups with pictures, as far as they are known now (null: not read yet). */
  const shownCgs = cardId => cardCgs.lists.get(cardId)?.filter(group => group.pictures?.length) ?? null
  const cgSrc = (cardId, picture) => `/api/cgs/${cardId}/${picture.file}`
  /** A card's CG changed outside this window (存为 CG under a picture). */
  /** 换衣服 in this chat: whoever stands there may look different, and someone drawn only in these clothes may step on. */
  function wearChanged(chatId) {
    if (!state.on || getChat()?.id !== chatId) return
    cast.none.clear()
    drawStage()
  }
  function cgsChanged(cardId, groups, artStyles) {
    cardCgs.lists.set(cardId, groups)
    // With its styles, as cgsOf takes them: the list is not asked for again.
    cast.art.set(cardId, artStyles ?? null)
    if (library?.open) renderLibrary()
  }

  /** A reply's 【CG|组名】 reached: its group full screen (a name the card has no group for: nothing). */
  async function showCardCg(cardId, name) {
    const group = matchScene(name, (await cgsShown(cardId)).filter(item => item.pictures?.length))
    if (!group || !state.on || state.cardId !== cardId) return
    clearTimeout(state.autoTimer)
    closePop()
    let at = 0
    let timer = null
    const pictures = group.pictures
    let picture = el('img', { alt: group.name })
    const flash = el('div', { class: 'cg-flash' })
    const count = el('span', { class: 'vn-cg-count' })
    const show = () => {
      // 动态 CG (plans/29): a short video loops without sound, where it is one.
      const video = /\.(mp4|webm)$/.test(pictures[at].file)
      if (video !== (picture.tagName === 'VIDEO')) {
        picture = video ? el('video', { muted: true, loop: true, autoplay: true, playsinline: true, 'aria-label': group.name }) : el('img', { alt: group.name })
      }
      zoom.view.show(picture)
      picture.src = cgSrc(cardId, pictures[at])
      if (video) {
        picture.muted = true
        picture.play?.()?.catch?.(() => {})
      }
      // 假动态 (game-look.js cgMotion): started over for each picture.
      picture.className = ''
      flash.classList.remove('on')
      void picture.offsetWidth
      picture.className = cgMotion(group.motion, at, pictures.length)
      if (picture.classList.contains('cg-climax')) {
        if (effectOn('flash')) flash.classList.add('on')
        if (!effectOn('shake')) picture.classList.remove('cg-climax')
      }
      count.textContent = pictures.length > 1 ? `${group.name} · ${at + 1} / ${pictures.length}` : group.name
      // 自动: each picture a while, then on.
      clearTimeout(timer)
      if (state.auto) timer = setTimeout(() => state.cgNext?.(), 4000)
    }
    const done = () => {
      clearTimeout(timer)
      closeCg()
      if (state.auto && state.phase === 'shown' && !state.reading) state.autoTimer = setTimeout(() => state.auto && state.phase === 'shown' && advance(), 900)
    }
    const next = () => {
      if (at < pictures.length - 1) {
        at++
        show()
      } else done()
    }
    // A tap is the next picture, as it always was; a pinch, a drag or a double tap only looks closer.
    const zoom = cgZoom({
      onTap: () => state.cgNext?.(),
      onStep: by => state.cgStep?.(by),
      canStep: by => by > 0 || at > 0,
    })
    cgView.replaceChildren(zoom.frame, flash, ...cgSides(pictures.length > 1, by => state.cgStep(by)), el('div', { class: 'vn-cg-tools vn-cg-top' }, [
      count,
      zoom.button,
    ]), el('div', { class: 'vn-cg-tools vn-cg-bottom' }, [
      control(t`继续 ›`, t`点画面、Enter 或空格：下一张，最后一张之后回到故事`, () => next()),
    ]))
    Object.assign(cgView.dataset, { mode: 'event', back: '' })
    cgView.classList.remove('bare')
    state.cgStep = by => {
      if (at + by >= pictures.length) return done()
      at = Math.max(0, at + by)
      show()
    }
    state.cgNext = next
    state.cgAt = null
    state.cgRefresh = null
    state.cgDone = done
    show()
    cgView.hidden = false
  }

  /** `picture`: a scene, or the 自选背景 (backdropFor), or none. */
  function setBackground(cardId, picture) {
    const url = picture?.file ? `/api/scenes/${cardId}/${picture.file}` : ''
    // 自选背景's 显示哪一段: where the screen cuts the picture, its start, middle or end (a scene's own: the middle).
    bg.style.backgroundPosition = picture?.own && picture.position !== 'center' ? (picture.position === 'start' ? '0% 0%' : '100% 100%') : ''
    if (bg.dataset.url === url) return
    bg.dataset.url = url
    bg.style.backgroundImage = url ? `url("${url}")` : ''
    root.style.setProperty('--vn-picture', url ? `url("${url}")` : 'none')
    root.classList.toggle('has-picture', Boolean(url))
  }

  /** 琉璃's 场景色: the picture of where the chat is, for the page's wall; the plain chat has one too. */
  async function wallScene() {
    const chat = getChat()
    if (!chat) return glassScene('')
    const list = await scenesOf(chat.cardId)
    if (getChat()?.id !== chat.id) return
    const where = (state.on && state.stepWhere) || latestPlace(chat.path)
    const place = normalizePlace(where?.place) ? where.place : ''
    const pin = pins()[chat.id]
    const scene = (pin && pin.place === place && list.find(item => item.id === pin.sceneId)) || (place ? matchScene(place, list, sceneTime(where)) : null)
    // 自选背景 stands in as it does behind the story.
    const shown = backdropFor(scene, scenes.own.get(chat.cardId) ?? null)
    glassScene(shown ? `/api/scenes/${chat.cardId}/${shown.file}` : '')
  }
  window.addEventListener('glasswall', () => wantsGlassScene() && wallScene())

  /** The place's picture (or the one drawn for this chat's turn there), or the fallback while it has none. */
  async function showScene(chat, where, writing) {
    // The card's CG, read while the story opens (the next turn offers them: marks()).
    cgsOf(chat.cardId)
    const list = await scenesOf(chat.cardId)
    if (getChat()?.id !== chat.id || !state.on) return
    // A place with nothing to tell it by (???, ……) is none: no scene could ever match it, so each picture drawn
    // for it would start another.
    const place = normalizePlace(where?.place) ? where.place : ''
    let scene = place ? matchScene(place, list, sceneTime(where)) : null
    const pin = pins()[chat.id]
    if (pin && pin.place === place) scene = list.find(item => item.id === pin.sceneId) ?? scene
    // 自选背景: everywhere, or only where the place has no picture of its own.
    const own = scenes.own.get(chat.cardId) ?? null
    const shown = backdropFor(scene, own)
    scenes.current = { cardId: chat.cardId, place, scene, when: sceneTime(where), own: Boolean(shown?.own) }
    setBackground(chat.cardId, shown)
    if (wantsGlassScene()) wallScene()
    // Used everywhere, a new place's own picture would never be seen: none is drawn for it.
    if (!scene && place && !writing && scenes.own.has(chat.cardId) && prefs.newScene === 'auto' && own?.scope !== 'all') autoDraw(chat.cardId, place)
    drawChip()
  }

  function toldOnce(key, text) {
    if (prefs[key]) return
    prefs[key] = true
    remember(PREFS_KEY, prefs)
    toast(text, 7000)
  }

  function autoDraw(cardId, place) {
    if (art.failed.has(`scene:${place}`) || art.preparing.has(cardId)) return
    toldOnce('toldAuto', t`到了新地点，会自动画一张背景。不想自动画，可以在「场景」里改成「先问」或「不画」。`)
    drawPlace(cardId, place, {}, null, true)
  }

  /** Draws a place's background (or a scene again: extra.sceneId). `spot`: a book's chapter needs it further on. */
  function drawPlace(cardId, place, extra = {}, spot = null, byItself = false) {
    return enqueue(cardId, {
      spot,
      byItself,
      key: extra.sceneId ? `scene-again:${extra.sceneId}` : `scene:${place}`,
      label: place,
      url: `/api/cards/${cardId}/scenes/draw`,
      body: { place, ...extra },
      now: () => ({ shape: sceneShape() }),
      done: data => scenes.lists.set(cardId, data.scenes),
    })
  }

  /** 建角页: a picture for one of its options, made small here and put on the page (the card's form keeps it). */
  function drawOption(cardId, { label, option, prompt }, extra = {}) {
    enqueue(cardId, {
      key: `creation:${label}:${option}`,
      label: option,
      url: `/api/cards/${cardId}/creation/draw`,
      body: { prompt, ...extra },
      done: async data => {
        try {
          const image = await smaller(data.image, { side: OPTION_SIDE })
          await api(`/api/cards/${cardId}/creation/picture`, { method: 'PUT', body: { label, option, image } })
        } catch (error) {
          toast(t`「${option}」的图没存上：${error.message}`, 6000)
        }
      },
    })
  }

  /** 画这一轮的场景: the helper reads the latest reply; the picture becomes this chat's background here. */
  function drawTurn(cardId) {
    const chat = getChat()
    const node = latestReply(chat)
    if (!chat || !node) return
    const passage = storyLines(chat, node, true).map(step => step.plain).join('\n').slice(0, 4000)
    if (!passage.trim()) return toast(t`这一轮没有能读的正文`)
    const place = scenes.current?.cardId === cardId ? scenes.current.place : ''
    enqueue(cardId, {
      key: `turn:${chat.id}:${node.id}`,
      label: place || t`这一轮的场景`,
      url: `/api/cards/${cardId}/scenes/draw`,
      body: { passage, place },
      now: () => ({ shape: sceneShape() }),
      done: data => {
        scenes.lists.set(cardId, data.scenes)
        remember(PINS_KEY, { ...pins(), [chat.id]: { place, sceneId: data.scene.id } })
      },
    })
  }

  // ─── 立绘: the ones in the scene, cut out of a plain background ──────
  // lists: { entryId: 立绘 }; faces: { entryId: { smile: … } } (表情差分); none: names with no picture at all;
  // frames: a cut-out's address → how it was cut, and its head's share (cutPicture); thighs: → it from the thighs up.
  // why: a picture's address → why it could not be cut out (cutOut's why, or 'load').
  // pictures: `${cardId}:${name}` → the picture last shown of them (and the player's), for 撞色's figure; hero: who it was.
  // pendingActor: the speaker's 演出效果 for the line just come ({ step, actor }), played by the drawing of the stage that
  // reaches that line (one drawn while pictures load may be overtaken by the next).
  const cast = { lists: new Map(), faces: new Map(), outfits: new Map(), closets: new Map(), art: new Map(), styleSeen: new Map(), loading: new Map(), cuts: new Map(), frames: new Map(), thighs: new Map(), lives: new Map(), why: new Map(), token: 0, missing: null, none: new Map(), pictures: new Map(), hero: null, pendingActor: null }

  // 立绘微动 made here (plans/33): the 「微动」 button and its dialog (web/live-maker.js), its runs in the pictures' queue.
  let liveMaker = null
  // 微动细节 opened: kept open when the library is drawn again.
  let livePartsOpen = false
  let effectsOpen = false
  function liveMade() {
    if (!liveMaker) {
      liveMaker = initLiveMaker({
        api, el, toast, guard,
        enqueue: (cardId, job) => enqueue(cardId, job),
        jobOf: cardId => art.jobs.get(cardId) ?? null,
        queued: (cardId, key) => (art.queue.get(cardId) ?? []).some(job => job.key === key),
        pickDraw: deps.pickDraw,
        parts: () => prefs.liveParts,
        cut: url => cutPicture(url),
        frameOf: src => cast.frames.get(src),
        sprites: cardId => spritesView(cardId),
        saved: (cardId, view) => {
          takeSprites(cardId, view)
          if (library?.open) renderLibrary()
          if (getChat()?.cardId === cardId && state.on) drawStage()
        },
      })
    }
    return liveMaker
  }

  /** A sprites view from the server (GET, a drawing, an upload) becomes the lists. */
  function takeSprites(cardId, view) {
    // 卡的画风 (plans/37): the card's styles come with its sprites and its CG.
    if (view) cast.art.set(cardId, view.artStyles ?? null)
    cast.lists.set(cardId, view?.sprites ?? {})
    cast.faces.set(cardId, view?.expressions ?? {})
    cast.outfits.set(cardId, view?.outfits ?? {})
    // 自己加的表情和动作, and each outfit's own faces (plans/85, shared/closet.js).
    const before = JSON.stringify(cast.closets.get(cardId)?.moods ?? {})
    cast.closets.set(cardId, view?.closet ?? { moods: {}, own: {}, dressed: {} })
    // One added, renamed or gone (or the closet just read): the marks of the reply on screen may mean another face now.
    if (state.on && state.cardId === cardId && getChat()?.cardId === cardId && JSON.stringify(cast.closets.get(cardId).moods ?? {}) !== before) {
      render(getChat())
      drawStage()
    }
  }
  /** The 表情 and 动作 someone has of their own: [{ id, name, kind, tags }]. */
  const moodsOf = (cardId, entryId) => cast.closets.get(cardId)?.moods?.[entryId] ?? []
  /** A face as the player reads it: one of the app's eight, or the name of one of their own. */
  const faceName = (cardId, entryId, key) => FACE_LABEL[key] ?? moodsOf(cardId, entryId).find(mood => mood.id === key)?.name ?? t`表情`
  /** What the lists hold of a card, as GET /api/cards/:id/sprites gives it (shared/closet.js picturesOf reads it). */
  const spritesView = cardId => ({ sprites: cast.lists.get(cardId) ?? {}, expressions: cast.faces.get(cardId) ?? {}, outfits: cast.outfits.get(cardId) ?? {}, closet: cast.closets.get(cardId) ?? { moods: {}, own: {}, dressed: {} } })

  // ─── 换装间 (web/closet.js, plans/85): loaded when first opened ─────────
  let closetUi = null
  /** @param entryId - who to show first; `chat`: whose clothes 「穿上」 changes (none: the card's wardrobe only). */
  const openCloset = guard(async ({ cardId = getChat()?.cardId, entryId = '', chat = getChat()?.cardId === cardId ? getChat() : null } = {}) => {
    if (!cardId || cardId === 'direct') return
    if (!closetUi) closetUi = (await import('/closet.js')).initCloset({
      api, el, toast, guard, getChat,
      load: spritesOf,
      view: spritesView,
      take: takeSprites,
      rosterOf: id => state.roster.get(id) ?? [],
      // The cast changed there (an outfit added, renamed or taken away): the stage, the library and 角色名册 follow.
      takeRoster: (id, roster) => {
        takeRoster(id, roster, state.self.get(id) ?? '')
        deps.onRoster?.(id, roster)
      },
      changed: id => {
        if (library?.open) renderLibrary()
        if (getChat()?.cardId === id && state.on) {
          // A new picture may bring someone onto the stage.
          cast.none.clear()
          drawStage()
        }
        deps.onSprites?.(id)
      },
      enqueue, dropQueue,
      // A failure dealt with there (a picture put in its place, or 关掉) is not told by the corner chip any more.
      settled: (id, key) => {
        if (art.error?.cardId !== id || art.error.key !== key) return
        art.error = null
        drawChip()
      },
      jobOf: id => art.jobs.get(id) ?? null,
      queue: ranked,
      // The chip under the time box and the 场景 / 立绘 window say what is drawn; an ordinary chat has neither.
      watching: id => (state.on && state.cardId === id) || Boolean(library?.open),
      faceLabel: FACE_LABEL,
      cutPicture, frameOf: src => cast.frames.get(src),
      styleOf: styleNow, inStyle,
      pickPicture, asPng,
      live: liveMade,
      pickDraw: deps.pickDraw,
      openMedia: deps.openMedia,
      onWear: deps.onWear,
      viewPicture: deps.viewPicture,
    })
    await closetUi.open({ cardId, entryId, chat })
  })

  async function spritesOf(cardId) {
    if (cast.lists.has(cardId)) return cast.lists.get(cardId)
    if (!cast.loading.has(cardId)) {
      cast.loading.set(cardId, api(`/api/cards/${cardId}/sprites`)
        .catch(() => ({}))
        .then(view => {
          takeSprites(cardId, view)
          cast.loading.delete(cardId)
          return cast.lists.get(cardId)
        }))
    }
    return cast.loading.get(cardId)
  }

  const memberOf = (cardId, entry) => (entry?.id ? (state.roster.get(cardId) ?? []).find(member => member.id === entry.id) ?? null : null)

  // ─── 卡的画风 (plans/37, shared/art-styles.js): which of the card's styles shows ─────────
  /**
   * The styles shown at the line on screen ({ base, people }), from the open chat's path as wornNow reads it; null
   * for a card with one style (or none).
   */
  function stylesNow(cardId) {
    const artSet = cast.art.get(cardId)
    if (!hasStyles(artSet)) return null
    const chat = getChat()
    const path = chat?.cardId === cardId ? chat.path : []
    const at = state.on ? path.findIndex(node => node.id === state.node?.id) : -1
    const here = at < 0 ? path : path.slice(0, at + 1)
    return stylesOn(here, artSet, { read: at < 0 || state.index >= Math.min(state.changeAt, state.steps.length - 1) })
  }
  /** The style someone shows in now ('' for a card without styles). */
  const styleNow = (cardId, entryId) => {
    const shown = stylesNow(cardId)
    return shown ? styleFor(shown, entryId) : ''
  }
  /** Pictures kept by name (the fight's party, the hero) are of the styles they were taken in: forgotten when those change. */
  function freshStyles(cardId) {
    const shown = JSON.stringify(stylesNow(cardId))
    const before = cast.styleSeen.get(cardId)
    cast.styleSeen.set(cardId, shown)
    // The first look, or no change: what is kept is of these styles.
    if (before === undefined || before === shown) return
    for (const key of [...cast.pictures.keys()]) if (key.startsWith(`${cardId}:`)) cast.pictures.delete(key)
  }
  /** The card's CG groups as the open chat shows them now (styledGroups: each group's pictures of the whole card's style). */
  async function cgsShown(cardId) {
    const list = await cgsOf(cardId)
    const shown = stylesNow(cardId)
    return shown ? styledGroups(list, shown.base) : list
  }
  /** 换画风 in this chat (art-style.js): whoever stands there may look different. */
  function artStyleChanged(chatId) {
    const chat = getChat()
    if (chat?.id !== chatId) return
    freshStyles(chat.cardId)
    if (state.on) drawStage()
    if (library?.open) renderLibrary()
  }

  /** Pictures that may stand for someone, best first: their 立绘, their reference picture, the card's picture (its own character). */
  function spriteSources(cardId, entry, list, style = '') {
    const out = []
    const drawn = entry.id ? inStyle(list[entry.id], style) : null
    if (drawn) out.push({ url: `/api/sprites/${cardId}/${drawn.file}`, kind: 'sprite' })
    if (memberOf(cardId, entry)?.ref) out.push({ url: `/api/cards/${cardId}/roster/${entry.id}/ref`, kind: 'ref' })
    if (entry.char && cardOf(cardId)?.hasAvatar) out.push({ url: `/api/cards/${cardId}/avatar`, kind: 'avatar' })
    return out
  }

  /**
   * A picture with its plain background cut out → an object URL, or null when its background is not plain: the whole
   * figure, as the windows show it (how it stands on the stage: stood). `figure`:
   * null too when what is left is no one person (a card's picture that is a title, see-through around its letters).
   */
  function cutPicture(url, { figure = false } = {}) {
    if (!cast.cuts.has(url)) {
      cast.cuts.set(url, (async () => {
        const blob = await fetch(url).then(res => (res.ok ? res.blob() : null)).catch(() => null)
        if (!blob) return null
        const bitmap = await createImageBitmap(blob).catch(() => null)
        if (!bitmap) {
          cast.why.set(url, 'load')
          return null
        }
        const scale = Math.min(1, SPRITE_SIDE / bitmap.height)
        const width = Math.round(bitmap.width * scale)
        const height = Math.round(bitmap.height * scale)
        const canvas = Object.assign(document.createElement('canvas'), { width, height })
        const context = canvas.getContext('2d', { willReadFrequently: true })
        context.drawImage(bitmap, 0, 0, width, height)
        bitmap.close()
        const image = context.getImageData(0, 0, width, height)
        const result = cutOut(image)
        if (!result.ok) {
          cast.why.set(url, result.why)
          return null
        }
        if (figure && !isFigure(image)) return null
        context.putImageData(image, 0, 0)
        // Just the figure, so it stands on the bottom edge.
        const { x, y, width: w, height: h } = result.box
        const out = Object.assign(document.createElement('canvas'), { width: w, height: h })
        out.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, w, h)
        const png = await new Promise(resolve => out.toBlob(resolve, 'image/png'))
        if (!png) return null
        const src = URL.createObjectURL(png)
        // How it was cut, so 立绘微动's extra pictures (made for the whole file) are cut the same way.
        cast.frames.set(src, { width, height, x, y, w, h, head: headShare(image, result.box) })
        return src
      })().catch(error => {
        // A canvas that fails (a phone out of memory): not this time; the next look tries again.
        console.warn('cut-out failed', error)
        cast.cuts.delete(url)
        return null
      }))
    }
    return cast.cuts.get(url)
  }

  /** A cut-out from the thighs up → its object URL; the whole one when that fails (a phone out of memory), tried again next time. */
  function toThigh(src) {
    if (!cast.thighs.has(src)) {
      cast.thighs.set(src, (async () => {
        const frame = cast.frames.get(src)
        const h = Math.round(frame.h * TO_THIGH)
        const bitmap = await createImageBitmap(await fetch(src).then(res => res.blob()))
        const out = Object.assign(document.createElement('canvas'), { width: frame.w, height: h })
        out.getContext('2d').drawImage(bitmap, 0, 0)
        bitmap.close()
        const png = await new Promise(resolve => out.toBlob(resolve, 'image/png'))
        if (!png) throw new Error('no picture')
        const cut = URL.createObjectURL(png)
        cast.frames.set(cut, { ...frame, h })
        return cut
      })().catch(error => {
        console.warn('framing failed', error)
        cast.thighs.delete(src)
        return src
      }))
    }
    return cast.thighs.get(src)
  }

  /** Someone's cut-out as it stands on the stage, by their 取景 (shared/cutout.js endsAtThigh). */
  async function stood(cardId, entry, src, style) {
    const { head } = cast.frames.get(src)
    const whole = memberOf(cardId, entry)?.whole
    const usual = whole === undefined && head < HALF_FROM ? await spriteFor(cardId, entry, style) : null
    return endsAtThigh(head, { whole, usual: usual ? cast.frames.get(usual.src).head : 0 }) ? toThigh(src) : src
  }

  /** Why someone's drawn or uploaded 立绘 is not used (cut out in cutPicture first), '' when it is or there is none. */
  function spriteTrouble(cardId, entryId) {
    const sprite = entryId ? cast.lists.get(cardId)?.[entryId] : null
    const why = sprite ? cast.why.get(`/api/sprites/${cardId}/${sprite.file}`) : ''
    return why ? WHY_UNUSABLE[why] ?? WHY_UNUSABLE.load : ''
  }

  /** The 立绘 that would show for someone, the whole figure: { src, kind } or null. */
  async function spriteFor(cardId, entry, style = styleNow(cardId, entry?.id)) {
    const list = await spritesOf(cardId)
    for (const source of spriteSources(cardId, entry, list, style)) {
      const src = await cutPicture(source.url, { figure: source.kind === 'avatar' })
      if (src) return { src, kind: source.kind }
    }
    return null
  }

  /** Who is in what of their 衣柜 at the line on screen (web/shared/vn.js wornOn). */
  function wornNow(cardId) {
    const roster = state.roster.get(cardId) ?? []
    if (!roster.some(entry => entry.wardrobe?.length)) return new Map()
    const chat = getChat()
    const path = chat?.cardId === cardId ? chat.path : []
    const at = path.findIndex(node => node.id === state.node?.id)
    const here = at < 0 ? path : path.slice(0, at + 1)
    const seen = at < 0 ? null : state.steps.slice(0, state.index + 1).flatMap(step => step.effects?.wear ?? [])
    return wornOn(here, roster, name => state.names.find(item => item.name === name || item.keys?.includes(name) || item.marks?.includes(name))?.id, seen, at < 0 || state.index >= Math.min(state.changeAt, state.steps.length - 1))
  }

  /**
   * The pictures that may show someone with an expression in what they wear now, best first: the one shared/closet.js
   * pictureOf chooses, then what stands in for it when its background cannot be cut out (the nearest of the eight, the
   * same clothes, the usual ones with that face). Not their 立绘: spriteFor has it, with the 人设图 and the card's picture.
   */
  function picturesFor(cardId, entry, expression) {
    const has = picturesOf(spritesView(cardId), entry.id)
    const faces = new Set([expression, nearFace(expression, has.moods) ?? 'neutral', 'neutral'])
    const out = []
    for (const outfit of new Set([wornNow(cardId).get(entry.id) ?? '', ''])) {
      for (const face of faces) {
        const found = pictureChosen(has, { outfit, face })
        if (found && found.kind !== 'sprite' && !out.some(other => other.record === found.record)) out.push(found)
      }
    }
    return out
  }

  /**
   * Whether one of someone's own 表情 or 动作 shows as anything now, for stageAt's `shows`: in a picture of its own in what
   * they wear, or as the nearest of the eight (坏笑 → smile). A line marked with one that does not goes by its words.
   */
  function facesShown(cardId) {
    const worn = wornNow(cardId)
    const view = spritesView(cardId)
    return (name, face) => {
      const id = state.names.find(entry => entry.name === name)?.id
      const has = picturesOf(view, id)
      return nearFace(face, has.moods) !== null || pictureChosen(has, { outfit: worn.get(id) ?? '', face })?.key === face
    }
  }

  /** Someone's picture with an expression, in what they wear now (picturesFor), else their 立绘, as they stand on the stage. → object URL or null. */
  async function actorPicture(cardId, entry, expression) {
    await spritesOf(cardId)
    // 卡的画风: each picture in the style this one shows in, where it has one.
    const style = styleNow(cardId, entry.id)
    for (const choice of entry.id ? picturesFor(cardId, entry, expression) : []) {
      const record = inStyle(choice.record, style)
      const src = await cutPicture(`/api/sprites/${cardId}/${record.file}`)
      if (src) return withLive(cardId, await stood(cardId, entry, src, style), liveOf(choice.kind, record, inStyle(choice.base, style)))
    }
    const own = entry.id ? inStyle(cast.lists.get(cardId)?.[entry.id], style) : null
    const found = await spriteFor(cardId, entry, style)
    return found ? withLive(cardId, await stood(cardId, entry, found.src, style), found.kind === 'sprite' ? liveOf('sprite', own) : null) : null
  }

  /** A stage picture with the addresses of its 立绘微动 extra pictures noted (cast.lives), for setPicture. */
  function withLive(cardId, src, live) {
    cast.lives.set(src, liveUrls(cardId, live))
    return src
  }

  /**
   * Who may stand on the stage: someone in the cast, unless they turned out to have no picture. The player only when
   * chosen as one of the 常驻角色 (then they stand there too, and light up when the story has them speak), or with
   * 你说话时也上台, when they step on as they speak, like anyone else.
   */
  function isActor(name) {
    const entry = state.names.find(item => item.name === name)
    if (!entry || cast.none.has(`${state.cardId}:${name}`)) return false
    const choice = stageOf(state.cardId)
    return !entry.player || Boolean(choice.player) || (choice.fixed ?? []).includes(name)
  }

  // name → { box, src, tracks, since }: the ones standing there now; tracks and since keep their breath going
  // through a change of picture (立绘微动).
  const onStage = new Map()
  const mouths = mouthPlayer()
  const breathing = createSpriteLive({
    paused: () => !state.on || root.classList.contains('picturing'),
    setting: () => prefs.live,
    parts: () => prefs.liveParts,
    // Another way of showing them (switched off, the battery low, too slow): each fades into the new one.
    changed: () => {
      for (const actor of onStage.values()) actor.src = ''
      if (state.on) drawStage()
    },
  })
  new MutationObserver(() => breathing.wake()).observe(root, { attributes: true, attributeFilter: ['class'] })
  /** The whole-picture breath (CSS, pictures without extra pictures) as deep as the player set 呼吸, or none. */
  function breathClass() {
    const deep = liveStrengths(prefs.liveParts).breath
    root.classList.toggle('vn-breath-off', deep === 0)
    root.classList.toggle('vn-breath-soft', deep > 0 && deep < 0.75)
    root.classList.toggle('vn-breath-deep', deep > 1.3)
  }
  breathClass()
  /** One or more of the player's 立绘微动 parts changed: saved, and the stage shows it at once. */
  function setLiveParts(change) {
    prefs.liveParts = cleanLiveParts({ ...cleanLiveParts(prefs.liveParts), ...change })
    remember(PREFS_KEY, prefs)
    breathClass()
    breathing.wake()
  }

  /**
   * 微动细节, under the 立绘微动 switch: each motion on or off and how strong (10–200%), the head following the
   * mouse and the blink on or off, and back to how it was made.
   */
  function livePartsRows() {
    const parts = cleanLiveParts(prefs.liveParts)
    // 看向鼠标 turns the head: nothing to do while 转头 is off.
    const lookTick = el('input', { type: 'checkbox', class: 'switch', checked: parts.look, disabled: parts.off.includes('head'), 'aria-label': t`看向鼠标` })
    const level = (key, label, hint) => {
      const on = !parts.off.includes(key)
      const tick = el('input', { type: 'checkbox', class: 'switch', checked: on, 'aria-label': label })
      const slider = el('input', { type: 'range', min: 10, max: 200, step: 10, value: Math.round(parts[key] * 100), disabled: !on, 'aria-label': t`${label}强弱` })
      const shown = el('span', { class: 'vn-live-level', text: `${slider.value}%` })
      tick.addEventListener('change', () => {
        slider.disabled = !tick.checked
        if (key === 'head') lookTick.disabled = !tick.checked
        const off = cleanLiveParts(prefs.liveParts).off.filter(item => item !== key)
        setLiveParts({ off: tick.checked ? off : [...off, key] })
      })
      slider.addEventListener('input', () => {
        shown.textContent = `${slider.value}%`
        setLiveParts({ [key]: Number(slider.value) / 100 })
      })
      return el('div', { class: 'vn-live-row' }, [el('span', { class: 'vn-live-name' }, [label, el('small', { text: hint })]), tick, slider, shown])
    }
    const flag = (key, label, hint, given = null) => {
      const tick = given ?? el('input', { type: 'checkbox', class: 'switch', checked: parts[key], 'aria-label': label })
      tick.addEventListener('change', () => setLiveParts({ [key]: tick.checked }))
      return el('div', { class: 'vn-live-row' }, [el('span', { class: 'vn-live-name' }, [label, el('small', { text: hint })]), tick])
    }
    const box = el('details', { class: 'vn-live-parts' }, [
      el('summary', { text: t`微动细节：每一样单独开关、调强弱` }),
      level('breath', t`呼吸`, t`胸口撑开、双肩起伏；没有附加图的立绘整张轻轻起伏也按这一项`),
      level('head', t`转头`, t`自己隔一会儿换个方向看、歪一点头，长发跟着慢半拍`),
      flag('look', t`看向鼠标`, t`电脑上鼠标在动时把头转过来看，停下几秒后又自己看；关掉就只自己看`, lookTick),
      flag('blink', t`眨眼`, t`要有闭眼图（在「微动」里做）`),
      level('sway', t`发丝衣带摆动`, t`遮罩标出的长发、衣带、袖子随风轻摆`),
      level('depth', t`立体感`, t`跟着鼠标或手机的倾斜，近的部分多动一点`),
      level('lean', t`重心晃动`, t`整个人极慢地左右晃一点`),
      el('div', { class: 'row' }, [act(t`恢复默认`, () => {
        setLiveParts({ ...LIVE_PARTS })
        box.replaceWith(livePartsRows())
      })]),
    ])
    box.open = livePartsOpen
    box.addEventListener('toggle', () => {
      livePartsOpen = box.open
    })
    return box
  }

  /**
   * The stage for the line on screen (web/shared/stage.js): who stands where,
   * the speaker lit and the rest dimmed, each with their expression; with
   * `effects`, the line's shake, flash or hop plays (once, as the line arrives).
   */
  async function drawStage() {
    const token = ++cast.token
    const cardId = state.cardId
    const step = state.steps[state.index]
    const choice = stageOf(cardId)
    if (!cardId || step?.type !== 'line' || choice.off) return clearStage()
    const narrow = matchMedia(zoomedQuery(NARROW)).matches
    const layout = stageAt(state.steps, state.index, { names: state.names, max: narrow ? 2 : 3, isActor, shows: facesShown(cardId), labels: faceLabels.get(state.key), auto: !choice.manual, fixed: choice.fixed ?? [] })
    const player = state.names.find(entry => entry.player)
    const [members, playerSrc] = await Promise.all([
      Promise.all(layout.members.map(async member => {
        const entry = state.names.find(item => item.name === member.name)
        return { ...member, entry, src: entry ? await actorPicture(cardId, entry, member.expression) : null }
      })),
      // Never on the stage, but 撞色's figure for the player when there is a picture of them.
      player ? actorPicture(cardId, player, 'neutral').catch(() => null) : null,
    ])
    if (token !== cast.token || !state.on) return
    for (const member of members) if (member.src) cast.pictures.set(`${cardId}:${member.name}`, member.src)
    if (player) cast.pictures.set(`${cardId}:${player.name}`, playerSrc)
    // No picture at all: off the stage (a 立绘 drawn later brings them back); the speaker may get one drawn (自动 / 先问).
    const missing = members.filter(member => !member.src)
    if (missing.length) {
      for (const member of missing) cast.none.set(`${cardId}:${member.name}`, true)
      const speaker = missing.find(member => member.name === step.speaker && step.kind === 'dialogue')
      if (speaker?.entry) missingSprite(cardId, speaker.entry)
      return drawStage()
    }
    if (layout.speaker && cast.missing) {
      cast.missing = null
      drawChip()
    }
    const places = SLOTS[members.length] ?? []
    for (const [name, actor] of onStage) {
      if (members.some(member => member.name === name)) continue
      onStage.delete(name)
      actor.box.classList.remove('show')
      setTimeout(() => takeOff(actor.box), 360)
    }
    members.forEach((member, i) => {
      let actor = onStage.get(member.name)
      if (!actor) {
        actor = { box: el('div', { class: 'vn-actor' }), src: '', tracks: breathing.tracks(), since: performance.now() }
        const name = member.name
        const entryId = member.entry.id
        actor.tracks.mouth = () => {
          if (prefs.mouth === false || !state.on || !state.reading || state.skipping || onStage.get(name) !== actor) return null
          if (state.readId !== `${state.key}#${state.index}`) return null
          // How wide it opens goes by the eight: for one of their own, the nearest of them.
          return mouths.pose(name, stageOf(cardId).mouthStyles?.[entryId], nearFace(actor.box.dataset.expression, moodsOf(cardId, entryId)) ?? '')
        }
        onStage.set(member.name, actor)
        actors.append(actor.box)
        // Laid out once where it starts, so it fades and rises in.
        void actor.box.offsetWidth
        actor.box.classList.add('show')
      }
      actor.box.style.setProperty('--x', `${places[i]}%`)
      actor.box.dataset.who = member.name
      actor.box.dataset.expression = member.expression
      actor.box.classList.toggle('speaking', member.name === layout.speaker)
      actor.box.classList.toggle('idle', Boolean(layout.speaker) && member.name !== layout.speaker)
      if (actor.src !== member.src) setPicture(actor, member.src)
    })
    actors.classList.toggle('narration', !layout.speaker)
    actors.dataset.count = String(members.length)
    clearFaces()
    const speaker = members.find(member => member.name === layout.speaker)
    showHead(speaker?.src)
    heroPicture()
    setHero(heroPicture)
    const pending = cast.pendingActor
    if (pending?.step === step) {
      cast.pendingActor = null
      playActor(layout.speaker, pending.actor)
    }
  }

  /**
   * 撞色's figure for the player (web/game-look.js heroNow: the skill banner, the roll, the win), worked out when asked:
   * the player's entry with a picture, else whoever of their side spoke last, never one of this round's foes. → URL or ''.
   */
  function heroPicture() {
    const cardId = state.cardId
    if (!state.on || !cardId) return ''
    const pictureOf = name => cast.pictures.get(`${cardId}:${name}`) || ''
    const before = cast.hero?.cardId === cardId ? cast.hero.name : null
    const name = heroOf(state.steps, state.index, { names: state.names, foes: deps.foeNames?.() ?? [], pictured: name => Boolean(pictureOf(name)), before })
    if (name) cast.hero = { cardId, name }
    return name ? pictureOf(name) : ''
  }

  /**
   * A fight's pictures with the mode off (it was never on since the page loaded, or it was left): the card's cast read,
   * so pictureFor finds the party's faces, and the player's figure worked out as heroPicture does, from the latest
   * reply's lines. With the mode on, what it shows already. → the player's figure: URL or ''.
   */
  async function fightFigures(chat) {
    const cardId = chat?.cardId
    if (state.on || !cardId) return heroNow()
    // Taken over as rendering would: switching the mode on later finds this card's cast here.
    if (state.cardId !== cardId) {
      if (state.cardId) closePop()
      state.cardId = cardId
    }
    await loadRoster(cardId)
    if (state.cardId !== cardId) return ''
    state.names = namesFor(chat, cardId)
    const node = latestReply(chat)
    const steps = node ? stepsOf(display(chat, node, true).shown, false).steps : []
    const speakers = steps.filter(step => step.type === 'line' && step.kind === 'dialogue').map(step => step.speaker)
    await loadPictures(speakers)
    const player = state.names.find(entry => entry.player)
    const key = player ? `${cardId}:${player.name}` : ''
    if (player && !cast.pictures.get(key)) {
      const src = await actorPicture(cardId, player, 'neutral').catch(() => null)
      if (src) cast.pictures.set(key, src)
    }
    const pictureOf = name => cast.pictures.get(`${cardId}:${name}`) || ''
    const before = cast.hero?.cardId === cardId ? cast.hero.name : null
    const name = heroOf(steps, steps.length - 1, { names: state.names, foes: deps.foeNames?.() ?? [], pictured: name => Boolean(pictureOf(name)), before })
    if (name) cast.hero = { cardId, name }
    return name ? pictureOf(name) : ''
  }

  /** A companion's picture, for a fight's party window: by their name or one the cast knows them by. → URL or ''. */
  /**
   * Pictures of `names` (a fight's party) kept as the stage keeps those who stood on it, so pictureFor finds one who has
   * not appeared in the story yet: in the party band they would be a letter instead of a figure.
   */
  async function loadPictures(names) {
    const cardId = state.cardId
    if (!cardId) return
    freshStyles(cardId)
    await Promise.all([...new Set(names)].map(async name => {
      const entry = (state.names ?? []).find(item => item.name === name || (item.keys ?? []).includes(name))
      if (!entry || entry.player || cast.pictures.get(`${cardId}:${entry.name}`)) return
      const src = await actorPicture(cardId, entry, 'neutral').catch(() => null)
      if (src && state.cardId === cardId) cast.pictures.set(`${cardId}:${entry.name}`, src)
    }))
  }

  /**
   * Someone of the cast met as a foe (楚子苓 in a fight): their picture, the visual novel on or not. '' for one not in
   * the cast, the player, or one without a picture.
   */
  async function castPicture(chat, name) {
    if (!chat?.cardId || !name) return ''
    await loadRoster(chat.cardId)
    const names = namesFor(chat, chat.cardId)
    const entry = names.find(item => item.name === name || (item.keys ?? []).includes(name))
    if (!entry || entry.player) return ''
    freshStyles(chat.cardId)
    const key = `${chat.cardId}:${entry.name}`
    if (!cast.pictures.get(key)) {
      const src = await actorPicture(chat.cardId, entry, 'neutral').catch(() => null)
      if (src) cast.pictures.set(key, src)
    }
    return cast.pictures.get(key) || ''
  }

  // Someone standing on a page of their own (the venue's 人物页), the visual novel on or not: its clock is not the stage's.
  let standing = null
  const livesNow = () => {
    if (!standing) standing = createSpriteLive({ setting: () => prefs.live, parts: () => prefs.liveParts })
    return standing
  }
  /** Whether pictures may move a little here at all: the player's 立绘微动 switch, and what their system asks for. */
  const livesOn = () => livesNow().mode() !== 'off'
  /**
   * Someone of the cast, moving a little as they do on the stage: a live canvas where their picture has what it takes,
   * else the picture breathing, else the picture. → { node, release } or null with no picture. `release`: when it goes.
   */
  async function castFigure(chat, name) {
    const src = await castPicture(chat, name)
    if (!src) return null
    const lives = livesNow()
    const urls = cast.lives.get(src) ?? null
    const way = pictureMode(lives.mode(), urls)
    if (way === 'gl') {
      const canvas = await lives.picture(src, urls, cast.frames.get(src), createTracks(), { framed: true })
      if (canvas) return { node: canvas, release: () => lives.release(canvas) }
    }
    return { node: el('img', { src, alt: '', class: way === 'off' ? '' : 'breathing' }), release: () => {} }
  }

  function pictureFor(name) {
    const cardId = state.cardId
    if (!cardId || !name) return ''
    const entry = (state.names ?? []).find(item => item.name === name || (item.keys ?? []).includes(name))
    return cast.pictures.get(`${cardId}:${entry?.name ?? name}`) || ''
  }

  /** The speaker's head in its frame; nobody speaking, none. */
  async function showHead(src) {
    if (face.dataset.src === (src ?? '')) return
    face.dataset.src = src ?? ''
    const crop = src ? await headIn(src) : null
    if (face.dataset.src !== (src ?? '')) return
    face.hidden = !crop
    box.classList.toggle('faced', Boolean(crop))
    if (!crop) return
    face.style.backgroundImage = `url("${src}")`
    face.style.backgroundSize = `${crop.size}% auto`
    face.style.backgroundPosition = `${crop.x}% ${crop.y}%`
  }

  /**
   * A new picture for someone on stage (another expression): the new one fades in over the old. With 立绘微动 it is a
   * live canvas when it has extra pictures (web/sprite-live.js), else an image breathing in CSS, in step with the
   * person's breath so far, so a new face or outfit never jumps.
   */
  function setPicture(actor, src) {
    actor.src = src
    const urls = cast.lives.get(src) ?? null
    const way = pictureMode(breathing.mode(), urls)
    const show = node => {
      if (actor.src !== src) return takeOff(node)
      for (const old of actor.box.querySelectorAll(':scope > .show')) {
        old.classList.remove('show')
        setTimeout(() => takeOff(old), 320)
      }
      void node.offsetWidth
      node.classList.add('show')
    }
    const asImage = () => {
      const image = el('img', { alt: '' })
      if (way !== 'off') {
        image.classList.add('breathing')
        image.style.animationDelay = `${-Math.round(performance.now() - actor.since)}ms`
      }
      image.onload = () => show(image)
      actor.box.append(image)
      image.src = src
    }
    if (way !== 'gl') return asImage()
    // Motion clocks follow the actor, but an expression fading out must stop speaking.
    const tracks = { ...actor.tracks, mouth: () => actor.src === src ? actor.tracks.mouth() : null }
    breathing.picture(src, urls, cast.frames.get(src), tracks).then(canvas => {
      // Ready after the person left the stage: not put in the gone box, its WebGL context given back at once.
      if (!actor.box.isConnected) return canvas && takeOff(canvas)
      if (!canvas) return asImage()
      actor.box.append(canvas)
      show(canvas)
    })
  }

  /** A picture or a person leaving the stage: a live canvas gives its WebGL context back at once. */
  function takeOff(node) {
    for (const canvas of node.matches('canvas') ? [node] : node.querySelectorAll('canvas.vn-live')) breathing.release(canvas)
    node.remove()
  }

  // The saved master switch never rewrites the individual choices. Older preferences omit the parts.
  function effectOn(key) {
    return prefs.effects !== false && prefs.effectParts?.[key] !== false
  }

  function paintWeather() {
    // Thunderstorms share the rain overlay, not the separate flash on a line of dialogue.
    root.dataset.weather = effectOn(sceneWeather === 'storm' ? 'rain' : sceneWeather) ? sceneWeather : ''
  }

  function paintMemory(step) {
    root.classList.toggle('memory', step?.type === 'line' && Boolean(step.memory) && effectOn('memory'))
  }

  function saveEffects() {
    remember(PREFS_KEY, prefs)
    // Refresh only the layers, without advancing the story, restarting sounds or replaying a line.
    paintWeather()
    paintMemory(state.steps[state.index])
    if (!effectOn('flash')) flash.classList.remove('on')
    if (!effectOn('shake')) root.classList.remove('vn-shake')
    for (const actor of onStage.values()) {
      if (!effectOn('jump')) actor.box.classList.remove('jump')
      if (!effectOn('tremble')) actor.box.classList.remove('tremble')
    }
  }

  function effectRows(toggleRow) {
    const part = (key, label) => {
      const input = el('input', { type: 'checkbox', class: 'switch', checked: prefs.effectParts?.[key] !== false, 'data-effect': key })
      input.addEventListener('change', () => {
        prefs.effectParts = { ...prefs.effectParts, [key]: input.checked }
        saveEffects()
      })
      return el('label', { class: 'vn-pop-switch' }, [label, input])
    }
    const group = (name, rows) => el('fieldset', { disabled: prefs.effects === false }, [el('legend', { text: name }), ...rows])
    const box = el('details', { class: 'vn-effects' }, [
      el('summary', { text: t`演出细节：画面、立绘和天气` }),
      group(t`画面与立绘`, [
        part('flash', t`画面闪白`), part('shake', t`震屏`), part('jump', t`立绘跳动`),
        part('tremble', t`立绘发抖`), part('memory', t`回忆滤镜`),
      ]),
      group(t`天气特效`, [
        part('rain', t`雨幕（含雷雨）`), part('snow', t`飘雪`), part('fog', t`雾气`), part('cloudy', t`阴天滤镜`),
      ]),
    ])
    box.open = effectsOpen
    box.addEventListener('toggle', () => { effectsOpen = box.open })
    const master = toggleRow(t`演出效果`, t`画面、立绘和天气的总开关。关掉后保留各项选择，不影响天气文字、环境音或立绘微动。`, prefs.effects !== false, on => {
      prefs.effects = on
      for (const group of box.querySelectorAll('fieldset')) group.disabled = !on
      saveEffects()
    })
    return [master, box]
  }

  /** Once, as a line arrives: the picture shakes or flashes, the speaker hops or trembles. */
  function replay(node, name) {
    node.classList.remove(name)
    void node.offsetWidth
    node.classList.add(name)
    node.addEventListener('animationend', () => node.classList.remove(name), { once: true })
  }

  /** 闪白 or 震屏: the whole picture. */
  function playScreen(screen) {
    if (!screen || !effectOn(screen) || reducedMotion()) return
    if (screen === 'shake') replay(root, 'vn-shake')
    if (screen === 'flash') replay(flash, 'on')
  }

  /** 跳一下 or 发抖: the one speaking, when they stand on the stage. */
  function playActor(name, actor) {
    const speaker = name && onStage.get(name)
    if (actor && speaker && effectOn(actor) && !reducedMotion()) replay(speaker.box, actor)
  }

  /** Nobody on stage (a card's panel, waiting for the first line, leaving the mode). */
  function clearStage(forgetMissing = true) {
    showHead('')
    cast.token++
    for (const actor of onStage.values()) {
      actor.box.classList.remove('show')
      setTimeout(() => takeOff(actor.box), 360)
    }
    onStage.clear()
    if (forgetMissing && cast.missing) {
      cast.missing = null
      drawChip()
    }
  }

  /** Someone speaking with no picture to cut out: draw a 立绘 (自动), offer to (先问), or nothing. */
  function missingSprite(cardId, entry) {
    const member = memberOf(cardId, entry)
    cast.missing = member?.looks ? { cardId, entry } : null
    const key = `sprite:${entry.id}`
    if (cast.missing && prefs.newSprite === 'auto' && !art.failed.has(key) && !art.tried.has(key) && !art.preparing.has(cardId)) {
      toldOnce('toldSprite', t`说话的角色没有能用的立绘时，会按名单里的长相画一张立绘。不想自动画，可以在「立绘」里改成「先问」或「不画」。`)
      art.tried.add(key)
      drawSprite(cardId, entry)
    }
    drawChip()
  }

  /**
   * A foe's picture, drawn behind the scenes for the next time it is met: a fight never waits for it. By itself only
   * as 立绘 are (没有立绘的角色说话时：自动) and only in this mode, or when asked for.
   */
  function drawFoe(cardId, name, done, asked = false) {
    const key = `foe:${name}`
    if (!asked && (prefs.newSprite !== 'auto' || art.failed.has(key))) return
    enqueue(cardId, { key, label: t`${name}的立绘`, url: `/api/cards/${cardId}/foes/draw`, body: { name }, done })
  }

  /** 画技能图 (技能特写): asked for in the rule window, drawn in the queue as a foe's is; `note` says what the skill does. */
  function drawSkill(cardId, name, note, done) {
    enqueue(cardId, { key: `skill:${name}`, label: t`${name}的技能图`, url: `/api/cards/${cardId}/skills/draw`, body: { name, note }, done })
  }

  /**
   * @param choice - { backend, model } for this one (做成视觉小说 picks it first), {} = as the settings say.
   * @param after - run once it is drawn (its 表情 wait for it: one drawn without it fails).
   */
  function drawSprite(cardId, entry, choice = {}, after = null, spot = null) {
    return enqueue(cardId, {
      spot,
      key: `sprite:${entry.id}`,
      label: t`${entry.name}的立绘`,
      url: `/api/cards/${cardId}/sprites/${entry.id}/draw`,
      body: choice,
      done: data => {
        takeSprites(cardId, data)
        after?.()
      },
    })
  }

  /** One 表情 (or 动作) of someone's 立绘, drawn from it (the queue takes them one at a time). */
  function drawFace(cardId, entry, face, choice = {}) {
    enqueue(cardId, {
      key: `face:${entry.id}:${face}`,
      label: t`${entry.name}·${faceName(cardId, entry.id, face)}`,
      url: `/api/cards/${cardId}/sprites/${entry.id}/expressions/${face}/draw`,
      body: choice,
      done: data => takeSprites(cardId, data),
    })
  }

  /** Someone's 立绘 in another outfit of their 衣柜, drawn from the usual one. */
  function drawOutfit(cardId, entry, outfit, choice = {}) {
    enqueue(cardId, {
      key: `outfit:${entry.id}:${outfit.id}`,
      label: t`${entry.name}·${outfit.name}`,
      url: `/api/cards/${cardId}/sprites/${entry.id}/outfits/${outfit.id}/draw`,
      body: choice,
      done: data => {
        takeSprites(cardId, data)
        // The server had the helper write its tags on the way: read, or the next save of the cast here would wipe them.
        if (!outfit.tags) loadRoster(cardId, true).then(() => deps.onRoster?.(cardId)).catch(() => {})
      },
    })
  }

  /**
   * 一键备齐 / 做成视觉小说, step by step:
   *   1. how to draw (deps.pickDraw: any 画图方式 set up, or set one up; for these pictures only);
   *   2. the 角色名册: with nobody in it with looks, the helper drafts it from the card and it is saved;
   *   3. a 立绘 for each cast member with looks and none drawn or uploaded;
   *   4. each one's missing 表情 and 衣柜 outfits, queued once their 立绘 is there (left out when the method picked
   *      cannot draw from a picture: they would come out as someone else);
   *   5. a background for each of `places` with none yet.
   * Asks before drawing, with the count: every picture costs a drawing.
   * @param options.places - place names to give a background (创作角色卡's plan, the place the story is at).
   * @returns how many were queued.
   */
  async function prepare(cardId, options = {}) {
    if (!cardId) return 0
    const own = !art.preparing.has(cardId)
    art.preparing.add(cardId)
    try {
      return await prepareSteps(cardId, options)
    } finally {
      if (own) art.preparing.delete(cardId)
    }
  }

  /**
   * @param options - { places: the plan's places (a scene each), faces: draw 表情 too, map: { prompt } for the world's
   *   map (a scene called 地图, under the status bar's 地图), creation: [{ label, option, prompt }] the 建角页's pictures,
   *   skipForms: leave the 形态 in the cast undrawn }
   */
  async function prepareSteps(cardId, { people = true, places = [], faces: wanted = true, skipForms = false, map = null, creation = [] }) {
    const picked = deps.pickDraw
      ? await deps.pickDraw({ title: people ? t`用什么画立绘、表情和场景` : t`用什么画场景`, action: t`下一步`, batch: true, note: t`还没配置画图接口的话，点左下角「设置画图方式…」。` })
      : { body: {}, label: '' }
    if (!picked) return 0
    const choice = picked.body ?? {}
    await loadRoster(cardId, true)
    // 一键画地点: nobody drawn (and no 名册 drafted).
    let roster = people ? (state.roster.get(cardId) ?? []).filter(member => !member.player && member.looks) : []
    if (people && !roster.length) {
      if (!confirm(t`这张卡的角色名册里还没有写了长相的角色。让辅助模型读卡，列出角色和长相，存进角色名册（之后可以在「配图 → 角色名册」里改）？` + t`长卡会分批起草，最多调用辅助模型 6 次。`)) return 0
      toast(t`辅助模型正在读卡列角色名册…`, 60000)
      const { roster: drafted, partial } = await api(`/api/cards/${cardId}/roster/draft`, { method: 'POST', body: {} })
      if (partial && !confirm(t`部分资料未读完或结果不完整，请核对名册。` + t`仍要把这次列出的角色存进名册吗？`)) return 0
      const before = state.roster.get(cardId) ?? []
      const hasPlayer = before.some(member => member.player)
      const fresh = drafted.filter(entry => !before.some(member => member.name === entry.name)).map(entry => ({ ...entry, player: entry.player && !hasPlayer }))
      await api(`/api/cards/${cardId}/media`, { method: 'PUT', body: { roster: [...before, ...fresh] } })
      await loadRoster(cardId, true)
      roster = (state.roster.get(cardId) ?? []).filter(member => !member.player && member.looks)
      toast(roster.length ? t`角色名册列好了：${roster.map(member => member.name).join(t`、`)}` : t`辅助模型没列出写了长相的角色，先在「配图 → 角色名册」里补上`, 6000)
      if (!roster.length) return 0
    }
    const [list, sceneList] = await Promise.all([spritesOf(cardId), scenesOf(cardId)])
    const faces = cast.faces.get(cardId) ?? {}
    const chat = getChat()
    const names = namesFor(chat, cardId, roster)
    const entryOf = member => names.find(item => item.id === member.id) ?? { name: member.name, id: member.id, keys: [] }
    // 形态 in the cast (a pet's stages, a hero's suits) are drawn once, without faces.
    const book = await api(`/api/cards/${cardId}/game`).catch(() => null)
    const formNames = new Set(Object.values((book?.book ?? book)?.forms ?? {}).flat().map(form => form.name))
    const missingFaces = member => (formNames.has(member.name) ? [] : EXPRESSIONS.filter(name => name !== 'neutral' && !faces[member.id]?.[name]))
    const sprites = roster.filter(member => !list[member.id] && !(skipForms && formNames.has(member.name)))
    const fromPicture = (await api('/api/media/draws-from-picture', { method: 'POST', body: choice }).catch(() => null))?.drawsFromPicture !== false
    // `faces: false` (创作角色卡's 备齐门面图, with 表情 not ticked): the 立绘 only.
    const withFaces = wanted && fromPicture
    const faceCount = withFaces ? roster.reduce((n, member) => n + missingFaces(member).length, 0) : 0
    // A place is its name, or { name, aliases } (一键画地点: renamed, the name it was listed under kept with it).
    const backgrounds = [...new Map(places.map(place => (typeof place === 'string' ? { name: place, aliases: [] } : { name: place?.name, aliases: place?.aliases ?? [] }))
      .map(place => ({ ...place, name: String(place.name ?? '').trim() }))
      .filter(place => place.name)
      .map(place => [normalizePlace(place.name), place])).values()]
      .filter(place => ![place.name, ...place.aliases].some(name => matchScene(name, sceneList)))
    // 建角页的图 already on the form are not drawn again.
    const had = creation.length ? (await api(`/api/cards/${cardId}/creation/pictures`).catch(() => null))?.pictures ?? {} : {}
    creation = creation.filter(item => !had[item.label]?.includes(item.option))
    const mapWanted = Boolean(map?.prompt) && !sceneList.some(scene => scene.file && /^(?:地图|世界地图|全图|大地图|map|world ?map)$/i.test(String(scene.name ?? '').trim()))
    // 衣柜 outfits not drawn yet, each after the person's own 立绘 (asked for with 表情: 差分 either way).
    const missingOutfits = member => (withFaces ? (member.wardrobe ?? []).filter(outfit => outfit.tags && !cast.outfits.get(cardId)?.[member.id]?.[outfit.id]) : [])
    const outfitCount = roster.reduce((n, member) => n + missingOutfits(member).length, 0)
    const total = sprites.length + faceCount + outfitCount + backgrounds.length + (mapWanted ? 1 : 0) + creation.length
    const noFaces = fromPicture || !wanted || !roster.length ? '' : t`选的画图方式不能照着立绘改表情（重画出来会像另一个人），表情先不画：可以换成能参考图片的画图方式，或者导入表情包。`
    if (!total) {
      toast(noFaces || (people ? t`立绘、表情和场景都已经齐了` : t`选的地点都已经有背景了`), noFaces ? 8000 : undefined)
      return 0
    }
    const counts = [sprites.length ? t`${sprites.length} 张立绘` : '', faceCount ? t`${faceCount} 个表情` : '', outfitCount ? t`${outfitCount} 套衣服` : '', backgrounds.length ? t`${backgrounds.length} 张场景` : '', mapWanted ? t`1 张地图` : '', creation.length ? t`${creation.length} 张建角页的图` : ''].filter(Boolean).join(t`、`)
    const how = picked.label ? t`用「${picked.label}」` : t`用设置里的画图方式`
    const plan = people ? t`${how}画 ${counts}：先画立绘，某个人的立绘画好了才画他的表情和别的衣服；一张一张来，进度显示在「立绘」窗口顶部，可以随时取消。用付费接口时每张都会计费。开始？` : t`${how}画 ${counts}：一张一张来，进度显示在窗口顶部，可以随时取消。用付费接口时每张都会计费。开始？`
    if (!confirm([plan, noFaces].filter(Boolean).join('\n\n'))) return 0
    const queueFaces = member => {
      if (withFaces) for (const name of missingFaces(member)) drawFace(cardId, entryOf(member), name, choice)
      for (const outfit of missingOutfits(member)) drawOutfit(cardId, entryOf(member), outfit, choice)
    }
    for (const member of roster) {
      if (list[member.id]) queueFaces(member)
      else drawSprite(cardId, entryOf(member), choice, () => queueFaces(member))
    }
    for (const place of backgrounds) drawPlace(cardId, place.name, place.aliases.length ? { ...choice, aliases: place.aliases } : choice)
    if (mapWanted) drawPlace(cardId, t`地图`, { ...choice, prompt: map.prompt })
    for (const item of creation) drawOption(cardId, item, choice)
    if (library?.open) renderLibrary()
    return total
  }

  // ─── 一键画人物 / 一键画地点 / 一键备齐 ─────────────────────────────────
  const placeHere = cardId => (scenes.current?.cardId === cardId && scenes.current.place ? scenes.current.place : '')
  /** 一键画人物: the 名册's people, their 表情 and 衣柜 (no backgrounds). */
  const preparePeople = cardId => prepare(cardId, { places: [] })
  /** 一键画地点: the places picked from the list, a background each. */
  async function preparePlaces(cardId) {
    const places = await pickPlaces(cardId, { title: t`一键画地点`, people: false })
    return places?.length ? prepare(cardId, { people: false, places }) : 0
  }
  /** 一键备齐: both, the places picked first (none is fine: people only). */
  async function prepareAll(cardId) {
    const places = await pickPlaces(cardId, { title: t`一键备齐：先选要画的地点`, people: true })
    return places ? prepare(cardId, { places }) : 0
  }

  const SOURCE_WORDS = { here: t`现在在这`, book: t`世界书`, card: t`卡`, chat: t`对话`, mine: t`自己加的` }
  /**
   * The places of the card's story to give a background each (POST /scenes/draft: the worldbook's <place> entries,
   * then the helper's from the card, its lore and this chat; the ones with a picture left out), ticked and renamed
   * here. Where the story is now comes first, ticked. → the places picked ({ name, aliases: [the name it was listed
   * under, when renamed] }), or null when closed.
   * @param people - 一键备齐: none picked goes on (people only).
   */
  function pickPlaces(cardId, { title, people = false }) {
    return new Promise(resolve => {
      const box = el('dialog', { class: 'dialog vn-place-pick', 'aria-label': title })
      const list = el('div', { class: 'vn-place-list' }, [el('p', { class: 'hint' }, [el('span', { class: 'vn-library-spin', 'aria-hidden': 'true' }), ' ', t`辅助模型正在读卡、世界书和最近的对话，列出地点…`])])
      const note = el('p', { class: 'hint small' })
      const go = el('button', { type: 'button', class: 'btn primary' })
      const rows = []
      let answered = false
      let listing = true
      const finish = value => {
        if (answered) return
        answered = true
        resolve(value)
        box.close()
      }
      // Each one ticked: its name as typed, and the one it was listed under when renamed.
      const picked = () => [...new Map(rows.filter(row => row.tick.checked).map(row => ({ name: row.name.value.trim(), listed: row.listed })).filter(place => place.name)
        .map(place => [normalizePlace(place.name), { name: place.name, aliases: place.listed && normalizePlace(place.listed) !== normalizePlace(place.name) ? [place.listed] : [] }])).values()]
      const sync = () => {
        const n = picked().length
        go.textContent = people ? (n ? t`下一步（${n} 个地点）` : t`下一步（只画人物）`) : t`画选中的 ${n} 张`
        go.disabled = !people && !n
      }
      const addRow = ({ name, note: words = '', source }, ticked = false) => {
        const tick = el('input', { type: 'checkbox', checked: ticked, 'aria-label': t`画「${name}」` })
        const input = el('input', { type: 'text', class: 'vn-place-name', value: name, maxlength: '40', 'aria-label': t`地点名` })
        tick.addEventListener('change', sync)
        input.addEventListener('input', sync)
        rows.push({ tick, name: input, listed: source === 'mine' ? '' : name })
        list.append(el('label', { class: 'vn-place-row' }, [tick, el('span', { class: 'vn-place-main' }, [input, words ? el('small', { class: 'muted', text: words }) : null]), el('span', { class: 'vn-progress-kind', text: SOURCE_WORDS[source] ?? '' })]))
        sync()
      }
      const adding = el('input', { type: 'text', maxlength: '40', placeholder: t`再加一个地点，比如「后山竹林」`, 'aria-label': t`再加一个地点` })
      const add = () => {
        const name = adding.value.trim()
        if (!name) return
        // Under 「正在读卡」 while the list is still to come.
        if (!rows.length && !listing) list.replaceChildren()
        addRow({ name, source: 'mine' }, true)
        adding.value = ''
      }
      adding.addEventListener('keydown', event => {
        if (event.key !== 'Enter') return
        event.preventDefault()
        add()
      })
      const all = on => () => {
        for (const row of rows) row.tick.checked = on
        sync()
      }
      go.addEventListener('click', () => finish(picked()))
      box.addEventListener('close', () => {
        box.remove()
        finish(null)
      })
      box.append(
        el('h2', { text: title }),
        el('p', { class: 'hint', text: people ? t`勾上要画背景的地点（可以改名字）；一个都不勾就只画人物。下一步选画图方式、报数量，确认了才画。` : t`勾上要画背景的地点（可以改名字）。下一步选画图方式、报数量，确认了才画；已经有背景的地点不列出。` }),
        el('div', { class: 'row vn-place-tools' }, [act(t`全选`, all(true)), act(t`全不选`, all(false))]),
        list,
        note,
        el('div', { class: 'row vn-place-add' }, [adding, act(t`添加`, add)]),
        el('div', { class: 'row end' }, [el('button', { type: 'button', class: 'btn ghost', text: t`取消`, onclick: () => finish(null) }), go]),
      )
      document.body.append(box)
      sync()
      box.showModal()
      const here = placeHere(cardId)
      api(`/api/cards/${cardId}/scenes/draft`, { method: 'POST', body: { chatId: getChat()?.cardId === cardId ? getChat().id : '' } })
        .catch(error => ({ places: [], had: 0, error: error.message }))
        .then(view => {
          if (answered) return
          listing = false
          // Added by hand while the list was being made: they stay, last, and are not listed a second time.
          const mine = [...list.querySelectorAll('.vn-place-row')]
          const typed = new Set(rows.map(row => normalizePlace(row.name.value)))
          list.replaceChildren()
          const pictured = here ? matchScene(here, (scenes.lists.get(cardId) ?? []).filter(scene => scene.file)) : null
          const offered = view.places.filter(item => normalizePlace(item.name) !== normalizePlace(here) && !typed.has(normalizePlace(item.name)))
          if (here && !pictured && !typed.has(normalizePlace(here))) addRow({ name: here, source: 'here' }, true)
          for (const item of offered) addRow(item)
          list.append(...mine)
          if (!rows.length) list.append(el('p', { class: 'hint', text: t`没有列出要画的地点：可以在下面自己加。` }))
          note.replaceChildren(...[
            view.had ? el('span', { text: t`已经有背景的 ${view.had} 个地点没列出。` }) : null,
            view.error ? el('span', { class: 'bad', text: t`辅助模型没列成（${view.error}），下面只有世界书里写好的和自己加的。` }) : null,
          ].filter(Boolean))
        })
    })
  }

  // ─── 画图进度: what is drawn, waits, was drawn and failed, for a card ──────

  // Kinds of picture by their key, for the list.
  const KIND_WORDS = { scene: t`背景`, 'scene-again': t`背景`, turn: t`背景`, sprite: t`立绘`, face: t`表情`, dressed: t`表情`, outfit: t`衣服`, creation: t`建角页`, foe: t`敌人`, skill: t`技能图`, live: t`微动` }
  const kindOf = (key, cardId) => {
    const [kind, entryId, ...rest] = String(key).split(':')
    // `face:<who>:<key>` and `dressed:<who>:<outfit>:<key>`: one of their own may be a 动作.
    if ((kind === 'face' || kind === 'dressed') && moodsOf(cardId, entryId).find(mood => mood.id === rest.at(-1))?.kind === 'pose') return t`动作`
    return KIND_WORDS[kind] ?? ''
  }
  let progress = null

  /** The list, live while it is open (a second at a time); a book's CG (deps.bookPictures) in it too. */
  function openProgress(cardId = getChat()?.cardId) {
    if (!cardId) return
    if (progress?.box.open) return progress.render()
    const box = el('dialog', { class: 'dialog vn-progress-dialog', 'aria-label': t`画图进度` })
    const body = el('div', { class: 'vn-progress' })
    let shown = ''
    const tag = (text, chapter) => el('span', { class: 'vn-progress-kind', text: [text, chapter != null ? t`第 ${chapter + 1} 章` : ''].filter(Boolean).join(' · ') })
    const row = (cls, children) => el('li', { class: `vn-progress-row ${cls}`.trim() }, children.filter(Boolean))
    const section = (title, rows) => (rows.length ? [el('h3', { text: title }), el('ol', { class: 'vn-progress-list' }, rows)] : [])
    const spin = () => el('span', { class: 'vn-library-spin', 'aria-hidden': 'true' })
    function render() {
      const job = art.jobs.get(cardId)
      const waiting = ranked(cardId)
      const done = art.done.get(cardId) ?? []
      const book = deps.bookPictures?.(cardId) ?? []
      const seconds = job ? Math.round((Date.now() - job.started) / 1000) : 0
      // Built again only when something changed (the seconds are written in place), so the buttons stay clickable.
      const now = JSON.stringify([job?.key, job?.step, waiting.map(item => [item.key, item.spot?.chapter ?? null]), done.map(item => [item.key, item.ok, item.at]), book.map(item => [item.chapter, item.state, item.message ?? ''])])
      const clock = body.querySelector('.vn-progress-clock')
      if (now === shown) {
        if (clock) clock.textContent = t`${seconds} 秒`
        return
      }
      shown = now
      const of = state => book.filter(item => item.state === state)
      const failed = done.filter(item => !item.ok)
      const drawn = done.filter(item => item.ok)
      const waitingCount = waiting.length + of('waiting').length
      const nothing = !job && !waiting.length && !done.length && !book.length
      const drop = item => {
        const queue = art.queue.get(cardId) ?? []
        const at = queue.indexOf(item)
        if (at >= 0) queue.splice(at, 1)
        drawChip()
        render()
      }
      const first = item => {
        item.spot = null
        const queue = art.queue.get(cardId) ?? []
        queue.splice(queue.indexOf(item), 1)
        queue.unshift(item)
        render()
      }
      body.replaceChildren(...[
        nothing ? el('p', { class: 'hint', text: t`现在没有在画的图。读小说时，目录里每一章的「画图」能提前画那一章要用的背景、立绘和 CG。` }) : null,
        ...section(t`正在画`, [
          job ? row('busy', [spin(), tag(kindOf(job.key, cardId), job.spot?.chapter), el('b', { text: job.label }), job.step ? el('span', { class: 'hint', text: job.step }) : null, el('span', { class: 'hint vn-progress-clock', text: t`${seconds} 秒` }), act(t`取消`, () => job.controller.abort())]) : null,
          ...of('drawing').map(item => row('busy', [spin(), tag('CG', item.chapter), el('b', { text: item.title }), item.cancel ? act(t`取消`, item.cancel) : null])),
        ].filter(Boolean)),
        ...section(t`排着（${waitingCount}）`, [
          ...waiting.map((item, i) => row('', [
            el('span', { class: 'vn-progress-n', text: String(i + 1) }),
            tag(kindOf(item.key, cardId), item.spot?.chapter),
            el('b', { text: item.label }),
            i ? act(t`先画`, () => first(item), { title: t`排到最前面` }) : null,
            act('×', () => drop(item), { title: t`不画这张`, 'aria-label': t`不画这张` }),
          ])),
          ...of('waiting').map(item => row('', [tag('CG', item.chapter), el('b', { text: item.title }), item.remove ? act('×', item.remove, { title: t`不画这张`, 'aria-label': t`不画这张` }) : null])),
        ]),
        ...section(t`没画成`, [
          ...failed.map(item => row('bad', [
            tag(kindOf(item.key, cardId), item.job?.spot?.chapter),
            el('b', { text: item.label }),
            el('span', { class: 'hint', text: item.message }),
            act(t`重试`, () => {
              art.done.set(cardId, (art.done.get(cardId) ?? []).filter(other => other !== item))
              drawAgain(cardId, { ...item.job, spot: null })
              render()
            }),
          ])),
          ...of('failed').map(item => row('bad', [tag('CG', item.chapter), el('b', { text: item.title }), el('span', { class: 'hint', text: item.message ?? '' }), item.retry ? act(t`重试`, item.retry) : null])),
        ]),
        ...section(t`画好了`, [
          ...of('done').map(item => row('ok', [tag('CG', item.chapter), el('b', { text: item.title })])),
          ...drawn.map(item => row('ok', [tag(kindOf(item.key, cardId), item.job?.spot?.chapter), el('b', { text: item.label }), el('span', { class: 'hint', text: new Date(item.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })])),
        ]),
        el('div', { class: 'row end' }, [
          waiting.length ? act(t`排着的都不画了`, () => dropQueue(cardId)) : null,
          el('span', { class: 'grow' }),
          el('button', { type: 'button', class: 'btn primary', text: t`关闭`, onclick: () => box.close() }),
        ].filter(Boolean)),
      ].filter(Boolean))
    }
    const timer = setInterval(render, 1000)
    box.addEventListener('close', () => {
      clearInterval(timer)
      box.remove()
      progress = null
    })
    box.append(el('h2', { text: t`画图进度` }), body)
    document.body.append(box)
    progress = { box, render }
    render()
    box.showModal()
  }

  /**
   * A book's chapter's pictures (读小说): a background for each of its places with none, a 立绘 for each speaker in the
   * 角色名册 with looks and none. Queued in the order they come in the chapter; `urgent` (提前画, asked for) before the
   * rest, else from where the book is read on.
   * @param need - /api/novel-vn/:id/needs/:n: { chapter, lines, places: [{ place, n }], speakers: [{ name, n }] }.
   * @param options - { scenes, sprites: which kinds (自动画 follows 场景 / 立绘's own setting), urgent, dry: count only,
   *   from: the paragraph to start at }
   * @returns the pictures ({ kind, label }) queued, or (dry) that would be.
   */
  async function chapterArt(cardId, need, { scenes: wantScenes = true, sprites: wantSprites = true, urgent = false, dry = false, from = 0 } = {}) {
    if (!need?.marked) return []
    const [sceneList, list] = await Promise.all([scenesOf(cardId), spritesOf(cardId)])
    await loadRoster(cardId)
    const roster = (state.roster.get(cardId) ?? []).filter(member => !member.player && member.looks)
    const chat = getChat()
    const names = namesFor(chat, cardId, roster)
    const spot = n => (urgent ? null : { chapter: need.chapter, frac: need.lines ? Math.min(1, n / need.lines) : 0 })
    const out = []
    // By where each first comes in the chapter.
    const wanted = [
      ...(wantScenes ? need.places.map(where => ({ kind: 'scene', n: where.n, place: where.place })) : []),
      ...(wantSprites ? need.speakers.map(who => ({ kind: 'sprite', n: who.n, name: who.name })) : []),
    ].filter(item => item.n >= from).sort((a, b) => a.n - b.n)
    for (const item of wanted) {
      if (item.kind === 'scene') {
        if (!urgent && (!scenes.own.has(cardId) || scenes.own.get(cardId)?.scope === 'all')) continue
        if (matchScene(item.place, sceneList) || out.some(other => other.label === item.place)) continue
        if (!urgent && art.failed.has(`scene:${item.place}`)) continue
        if (dry || drawPlace(cardId, item.place, {}, spot(item.n), !urgent)) out.push({ kind: 'scene', label: item.place })
        continue
      }
      const entry = names.find(other => other.name === item.name || other.keys?.includes(item.name))
      const member = entry && roster.find(other => other.id === entry.id)
      if (!member || list[member.id] || out.some(other => other.id === member.id)) continue
      if (!urgent && art.failed.has(`sprite:${member.id}`)) continue
      if (dry || drawSprite(cardId, entry, {}, null, spot(item.n))) out.push({ kind: 'sprite', label: member.name, id: member.id })
    }
    if (!dry && out.length) drawChip()
    return out
  }

    // A 建角页 option's picture: its side, small enough for many to sit in the page's own code.
  const OPTION_SIDE = 192

  // ─── The library (场景 / 立绘) ───────────────────────────────────────
  let library = null
  let libraryTab = 'scenes'

  function openLibrary(tab = libraryTab) {
    setAuto(false)
    libraryTab = tab
    // The 角色名册 may have changed since (another window, another device): read it again.
    loadRoster(getChat()?.cardId, true)
    if (!library) {
      library = el('dialog', { class: 'dialog vn-library' })
      document.body.append(library)
    }
    renderLibrary()
    if (!library.open) library.showModal()
  }

  async function sceneCall(cardId, url, method, body) {
    const view = await api(url, { method, body })
    scenes.lists.set(cardId, view.scenes)
    const chat = getChat()
    if (chat?.cardId === cardId && state.on) drawScene(chat, null)
    renderLibrary()
    return view
  }

  /** A picture file from the player. */
  const pickPicture = () => new Promise(resolve => {
    const input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' })
    input.addEventListener('change', () => resolve(input.files[0] ?? null))
    input.click()
  })

  const act = (label, fn, extra = {}) => {
    const b = el('button', { type: 'button', class: `btn small${extra.danger ? ' danger' : ''}${extra.primary ? ' primary' : ''}`, text: label, disabled: extra.disabled, title: extra.title })
    b.addEventListener('click', guard(fn))
    return b
  }

  /** A picture in the library that opens full size (web/media.js's image viewer); `cutout` shows it on a checkerboard. */
  const zoomable = (img, caption, cutout = true) => {
    if (!deps.viewPicture) return img
    img.classList.add('zoomable')
    img.title = t`点击放大`
    img.addEventListener('click', () => deps.viewPicture(img.src, caption, '', { cutout }))
    return img
  }

  /** 到了新地点 / 没有立绘的角色说话时: 自动画, 先问, 不画. */
  function artMode(key, label, after = renderLibrary, choices = NEW_ART) {
    const seg = el('div', { class: 'seg' }, Object.entries(choices).map(([value, text]) => {
      const b = el('button', { type: 'button', 'aria-pressed': String(prefs[key] === value), text })
      b.addEventListener('click', () => {
        prefs[key] = value
        remember(PREFS_KEY, prefs)
        after()
        drawChip()
      })
      return b
    }))
    return el('div', { class: 'row vn-library-mode' }, [el('span', { class: 'muted small', text: label }), seg])
  }

  // Each drawing of the library numbered: one overtaken while it read what it shows is dropped (the newer one wins).
  let libraryRenders = 0
  async function renderLibrary() {
    const chat = getChat()
    const cardId = chat?.cardId
    if (!library || !cardId) return
    const ticket = ++libraryRenders
    const tabs = el('div', { class: 'seg vn-library-tabs' }, [['scenes', t`场景`], ['sprites', t`立绘`], ['cgs', 'CG']].map(([value, text]) => {
      const b = el('button', { type: 'button', 'aria-pressed': String(libraryTab === value), text })
      b.addEventListener('click', () => {
        libraryTab = value
        renderLibrary()
      })
      return b
    }))
    // 抽图历史 (server/draw-history.mjs): each place's old pictures, under it (a server without them: none).
    const kept = (await api(`/api/cards/${cardId}/history`).catch(() => null))?.slots ?? {}
    const body = libraryTab === 'sprites' ? await spriteTab(chat, cardId, kept) : libraryTab === 'cgs' ? await cgTab(chat, cardId) : await sceneTab(chat, cardId, kept)
    if (!library || ticket !== libraryRenders) return
    drawLibraryStatus()
    // Drawn again in place (a picture finished, a button pressed): the list stays where it was scrolled to.
    const view = `${cardId}:${libraryTab}`
    const scrolled = library.dataset.view === view ? scrollOf(library) : null
    const held = library.contains(document.activeElement) ? document.activeElement.dataset.keep : ''
    library.replaceChildren(
      el('form', { method: 'dialog', class: 'dialog-x' }, [el('button', { class: 'btn small', text: t`关闭` })]),
      el('div', { class: 'vn-library-top' }, [el('h2', { text: libraryTab === 'sprites' ? t`立绘` : libraryTab === 'cgs' ? t`卡的 CG` : t`场景` }), tabs]),
      libraryStatus,
      ...body,
    )
    library.dataset.view = view
    if (held) library.querySelector(`[data-keep="${CSS.escape(held)}"]`)?.focus({ preventScroll: true })
    if (scrolled) scrollBack(library, scrolled)
    else library.scrollTop = 0
    flashDrawn(library)
  }

  // ─── The library drawn again: where it was scrolled to, and the picture just finished ──────
  // Each thing a picture is drawn for carries the keys of the jobs that draw it (data-art, one per line).
  const artKeys = (...keys) => keys.filter(Boolean).join('\n')
  const keysOf = node => String(node.dataset.art ?? '').split('\n')
  /** Where the library and its lists are scrolled to: each list by the first thing in sight (its offset from the top). */
  function scrollOf(box) {
    const edge = box.getBoundingClientRect().top
    const lists = [...box.querySelectorAll('.vn-library-grid')].map(list => {
      const whole = list.scrollHeight <= list.clientHeight
      // A list that is whole goes by with the window (立绘): what is in sight is told by the window's edge.
      const top = whole ? Math.max(edge, list.getBoundingClientRect().top) : list.getBoundingClientRect().top
      const first = [...list.querySelectorAll(':scope > [data-art]')].find(node => node.getBoundingClientRect().bottom > top + 1)
      return { top: list.scrollTop, anchor: first ? keysOf(first)[0] : '', offset: first ? first.getBoundingClientRect().top - (whole ? edge : top) : 0, whole }
    })
    return { top: box.scrollTop, lists }
  }
  function scrollBack(box, kept) {
    box.scrollTop = kept.top
    const lists = [...box.querySelectorAll('.vn-library-grid')]
    lists.forEach((list, i) => {
      const was = kept.lists[i]
      if (!was) return
      const anchor = was.anchor && [...list.querySelectorAll(':scope > [data-art]')].find(node => keysOf(node)[0] === was.anchor)
      if (was.whole) {
        // Not from its top: there the words above it stay where they were.
        if (anchor && kept.top) box.scrollTop += anchor.getBoundingClientRect().top - box.getBoundingClientRect().top - was.offset
        return
      }
      list.scrollTop = anchor ? list.scrollTop + anchor.getBoundingClientRect().top - list.getBoundingClientRect().top - was.offset : was.top
    })
  }
  // Jobs finished since the library was last drawn: what they drew lights up once it is drawn again.
  const justDrawn = new Set()
  function flashDrawn(box) {
    if (!justDrawn.size) return
    for (const node of box.querySelectorAll('[data-art]')) {
      if (!keysOf(node).some(key => justDrawn.has(key))) continue
      node.classList.remove('vn-just-drawn')
      node.classList.add('vn-just-drawn')
      const off = event => {
        if (event.target !== node) return
        node.classList.remove('vn-just-drawn')
        node.removeEventListener('animationend', off)
      }
      node.addEventListener('animationend', off)
    }
    justDrawn.clear()
  }

  /** A place's old pictures: one taken back takes its place (`taken` gets the server's view), × deletes one. */
  function oldRow(cardId, items, title, taken) {
    return el('div', { class: 'vn-old' }, [historyStrip(el, items, {
      title,
      onPick: guard(async item => taken(await api(`/api/cards/${cardId}/history/${item.file}/use`, { method: 'POST' }))),
      onRemove: guard(async item => {
        await api(`/api/cards/${cardId}/history/${item.file}`, { method: 'DELETE' })
        renderLibrary()
      }),
    })])
  }

  /** A 立绘 or expression taken back: the lists, the stage and the library follow. */
  function spriteTaken(cardId, view) {
    takeSprites(cardId, view)
    cast.none.clear()
    if (getChat()?.cardId === cardId && state.on) drawStage()
    renderLibrary()
  }

  // ─── 多选 in 场景 and 立绘: the ones ticked, drawn again or deleted together ───
  // One per page, cleared on another card and after each batch.
  const picks = { scenes: { on: false, cardId: null, ids: new Set() }, sprites: { on: false, cardId: null, ids: new Set() } }

  /** A page's 多选 for this card, where `ids` can be ticked: ticks gone meanwhile (deleted elsewhere) are dropped. */
  function pickFor(kind, cardId, ids) {
    const pick = picks[kind]
    if (pick.cardId !== cardId) {
      pick.cardId = cardId
      endPick(pick)
    }
    if (!ids.length) pick.on = false
    for (const id of pick.ids) if (!ids.includes(id)) pick.ids.delete(id)
    return pick
  }

  function endPick(pick) {
    pick.on = false
    pick.ids.clear()
  }

  /** 多选 / 完成, at the top of a page. */
  const pickButton = (pick, title) => act(pick.on ? t`完成` : t`多选`, () => {
    const on = !pick.on
    endPick(pick)
    pick.on = on
    renderLibrary()
  }, { title, primary: pick.on })

  /**
   * 多选 over a grid: `tick(item, id, name)` makes an item tickable (a click anywhere on it); `bar()` is the row above it,
   * the count (`count(n)`) and the actions ({ label, title, danger, can(id), run(ids) }: each gets the ticked ones it can
   * act on). Ticking shows again in place, without drawing the window anew (the grid keeps its scroll).
   */
  function picker(pick, ids, count, actions) {
    const ticks = new Map()
    let bar = null
    const sync = () => {
      for (const [id, { item, box }] of ticks) {
        item.classList.toggle('picked', pick.ids.has(id))
        box.checked = pick.ids.has(id)
      }
      const picked = [...pick.ids]
      const next = el('div', { class: 'vn-bulk' }, [
        el('span', { class: 'vn-bulk-count', text: count(picked.length) }),
        act(t`全选`, () => {
          for (const id of ids) pick.ids.add(id)
          sync()
        }),
        act(t`全不选`, () => {
          pick.ids.clear()
          sync()
        }, { disabled: !picked.length }),
        el('span', { class: 'vn-bulk-gap' }),
        ...actions.map(action => {
          const usable = picked.filter(id => action.can?.(id) ?? true)
          return act(action.label, () => action.run(usable), { disabled: !usable.length, danger: action.danger, title: action.title })
        }),
      ])
      bar?.replaceWith(next)
      bar = next
    }
    return {
      tick(item, id, name) {
        const box = el('input', { type: 'checkbox', class: 'vn-pick', 'aria-label': t`选中「${name}」` })
        item.prepend(box)
        item.addEventListener('click', () => {
          if (pick.ids.has(id)) pick.ids.delete(id)
          else pick.ids.add(id)
          sync()
        })
        ticks.set(id, { item, box })
        return item
      },
      bar() {
        sync()
        return bar
      },
    }
  }

  // ─── 自选背景: one picture of the player's choosing behind the story (server/scenes.mjs) ──────
  const OWN_SCOPES = { all: t`所有场景`, missing: t`还没有背景的场景` }
  const OWN_POSITIONS = { start: t`左边（上边）`, center: t`中间`, end: t`右边（下边）` }

  /** 自选背景 set, changed (`body`: { gallery } or { image }, and/or { scope }) or taken off (null). */
  async function ownCall(cardId, body) {
    const view = await api(`/api/cards/${cardId}/backdrop`, body ? { method: 'PUT', body } : { method: 'DELETE' })
    scenes.lists.set(cardId, view.scenes)
    scenes.own.set(cardId, view.own ?? null)
    const chat = getChat()
    if (chat?.cardId === cardId && state.on) drawScene(chat, null)
    renderLibrary()
    return view
  }

  /** The 场景 page's 自选背景: pick one from 图库 or upload one, say where it is used, change it or take it off. */
  function ownBox(cardId) {
    const own = scenes.own.get(cardId) ?? null
    const told = body => ownCall(cardId, { scope: own?.scope ?? 'all', ...body }).then(view => {
      if (!own) toast(view.own?.scope === 'missing' ? t`自选背景用上了：还没有背景的场景用这张。` : t`自选背景用上了：所有场景都用这张。可以在这里改成只用在还没有背景的场景。`, 6000)
    })
    const fromGallery = act(own ? t`从图库换一张` : t`从图库选`, async () => {
      if (!deps.pickPicture) return
      const chosen = await deps.pickPicture({ cardId, words: { title: t`选一张背景`, hint: t`从画过、传过的图里选一张当背景（每轮的配图、背景、立绘、卡的 CG 都可以），也可以上传本地图片。点一张选中，再点「用这张」。` } })
      if (chosen) await told(chosen)
    }, { title: t`图库里有所有卡和对话画过、传过的图` })
    const upload = act(own ? t`上传一张换掉` : t`上传一张`, async () => {
      const file = await pickPicture()
      if (file) await told({ image: await shrink(file) })
    })
    if (!own) {
      return el('div', { class: 'vn-own' }, [
        el('div', { class: 'vn-own-text' }, [
          el('b', { text: t`自选背景` }),
          el('span', { class: 'muted small', text: t`自己挑一张图当背景：从图库里选，或者上传一张。选好后可以定它用在所有场景，还是只用在还没有背景的场景。` }),
          el('div', { class: 'row' }, [fromGallery, upload]),
        ]),
      ])
    }
    const seg = el('div', { class: 'seg', role: 'group', 'aria-label': t`自选背景用在` }, Object.entries(OWN_SCOPES).map(([value, text]) => {
      const b = el('button', { type: 'button', 'aria-pressed': String(own.scope === value), text })
      b.addEventListener('click', guard(async () => {
        if (own.scope !== value) await ownCall(cardId, { scope: value })
      }))
      return b
    }))
    const where = el('div', { class: 'seg', role: 'group', 'aria-label': t`自选背景显示哪一段` }, Object.entries(OWN_POSITIONS).map(([value, text]) => {
      const b = el('button', { type: 'button', 'aria-pressed': String(own.position === value), text })
      b.addEventListener('click', guard(async () => {
        if (own.position !== value) await ownCall(cardId, { position: value })
      }))
      return b
    }))
    return el('div', { class: 'vn-own on' }, [
      zoomable(el('img', { class: 'vn-own-thumb', src: `/api/scenes/${cardId}/${own.file}`, alt: t`自选背景` }), t`自选背景`, false),
      el('div', { class: 'vn-own-text' }, [
        el('b', { text: t`自选背景` }),
        el('div', { class: 'row vn-library-mode' }, [el('span', { class: 'muted small', text: t`用在：` }), seg]),
        el('div', { class: 'row vn-library-mode', title: t`图和屏幕的形状不一样时只显示得下一段（比如横图放在竖着的手机上）：选显示左边、中间还是右边；竖图放在横屏上就是上边、中间、下边` }, [el('span', { class: 'muted small', text: t`放不下时显示：` }), where]),
        el('span', { class: 'muted small', text: own.scope === 'all'
          ? t`每个地点都用这张，下面各个场景自己的图先不显示，到了新地点也不再自动画。`
          : t`已经有图的场景照旧用自己的图，还没有图的地点用这张；到了新地点画不画，照下面「到了新地点」的设置。` }),
        el('div', { class: 'row' }, [
          fromGallery,
          upload,
          act(t`取消自选`, async () => {
            await ownCall(cardId, null)
            toast(t`自选背景取消了，各个场景用回自己的背景。`)
          }, { title: t`不再用这张图，各个场景用回自己的背景，没有背景的地点照「到了新地点」的设置` }),
        ]),
      ]),
    ])
  }

  async function sceneTab(chat, cardId, kept = {}) {
    const retry = !scenes.own.has(cardId)
    const list = await scenesOf(cardId)
    if (!scenes.own.has(cardId)) return [
      el('p', { class: 'muted', text: t`没能读取场景和自选背景，请重试。` }),
      el('button', { type: 'button', class: 'btn small', text: t`重新读取`, onclick: renderLibrary }),
    ]
    if (retry && getChat()?.id === chat.id && state.on) drawScene(chat, state.streaming ? live()?.text : null)
    const pick = pickFor('scenes', cardId, list.map(scene => scene.id))
    const picked = ids => list.filter(scene => ids.includes(scene.id))
    const ticking = pick.on ? picker(pick, list.map(scene => scene.id), n => t`已选 ${n} 张`, [
      {
        label: t`重画`,
        title: t`按原来的提示词把选中的场景都重画一遍，旧图留在每张下面`,
        run: ids => {
          // Queued one after another, each as its own 重画 would (one card draws one picture at a time).
          for (const scene of picked(ids)) drawPlace(cardId, scene.name, { sceneId: scene.id })
          toast(t`${ids.length} 张排上了，一张一张画`)
          endPick(pick)
          renderLibrary()
        },
      },
      {
        label: t`删除`,
        danger: true,
        run: async ids => {
          if (!confirm(t`删除选中的 ${ids.length} 个场景？它们的旧图也一起删掉。`)) return
          let view = null
          try {
            for (const scene of picked(ids)) view = await api(`/api/cards/${cardId}/scenes/${scene.id}`, { method: 'DELETE' })
          } finally {
            endPick(pick)
            // Whatever went before a failure is gone: the server's list says so.
            if (!view) view = await api(`/api/cards/${cardId}/scenes`).catch(() => null)
            if (view) scenes.lists.set(cardId, view.scenes)
            if (getChat()?.cardId === cardId && state.on) drawScene(getChat(), null)
            renderLibrary()
          }
          toast(t`删掉了 ${ids.length} 个场景`)
        },
      },
    ]) : null
    const place = scenes.current?.cardId === cardId ? scenes.current.place : ''
    const ownShown = scenes.current?.cardId === cardId && scenes.current.own
    const shown = scenes.current?.cardId === cardId && !ownShown ? scenes.current.scene : null
    const matched = place ? matchScene(place, list, scenes.current.when) : null
    const head = el('div', { class: 'vn-library-head' }, [
      el('p', {
        text: place
          ? ownShown ? t`现在在「${place}」，用的是自选背景。` : shown ? t`现在在「${place}」，用的是「${shown.name}」。` : t`现在在「${place}」，还没有背景。`
          : t`回复里还没出现地点（时间框、回复开头写日期时间和地点的一行、或者变量里的「当前地点」都算）。`,
      }),
      ownBox(cardId),
      el('div', { class: 'row' }, [
        act(t`一键画地点`, () => preparePlaces(cardId), { title: t`辅助模型从卡、世界书和最近的对话列出地点，勾选后给每个画一张背景` }),
        act(t`画这一轮的场景`, () => drawTurn(cardId), { title: t`辅助模型读最新一轮回复，画出当时的地点（不带人物），作为这个对话这里的背景` }),
        place && !matched ? act(t`给这里画一张`, () => drawPlace(cardId, place)) : null,
        place && matched && matched.name !== place ? act(t`这不是这里，另画一张`, () => drawPlace(cardId, place)) : null,
        act(t`上传一张`, async () => {
          const file = await pickPicture()
          if (!file) return
          const name = place || prompt(t`这张图是哪个地点？`, '')?.trim()
          if (!name) return
          await sceneCall(cardId, `/api/cards/${cardId}/scenes`, 'POST', { name, image: await shrink(file) })
        }),
        list.length ? pickButton(pick, t`勾选几个场景，一起重画或删除`) : null,
      ]),
      artMode('newScene', t`到了新地点：`),
      artMode('sceneShape', t`背景画成：`, renderLibrary, SCENE_SHAPES),
    ])
    // 自选背景 used in every scene: the scenes' own pictures are out of sight for now, and say so.
    const covered = scenes.own.get(cardId)?.scope === 'all'
    const coveredNote = covered && list.length ? el('p', { class: 'vn-own-covered muted small', text: t`现在所有场景都用自选背景，下面这些场景自己的图暂时不显示。在这里重画、换图照样会存下来，改成「还没有背景的场景」或取消自选后就用得上。` }) : null
    const grid = el('div', { class: `vn-library-grid${ticking ? ' picking' : ''}${covered ? ' covered' : ''}` }, list.length ? list.map(scene => {
      const image = scene.file ? el('img', { src: `/api/scenes/${cardId}/${scene.file}`, alt: '', loading: 'lazy' }) : null
      // An upright one shown whole: cut to the wide box it looked like a wide picture.
      image?.addEventListener('load', () => image.classList.toggle('tall', image.naturalHeight > image.naturalWidth))
      // 多选: a click anywhere on it ticks it; its own buttons wait until 完成.
      if (ticking) {
        return ticking.tick(el('figure', { class: `vn-library-item${scene === shown ? ' current' : ''}`, 'data-art': artKeys(`scene:${scene.id}`) }, [
          image ?? el('div', { class: 'vn-library-empty', text: t`没有图` }),
          el('figcaption', {}, [el('b', { text: scene.name }), scene.aliases.length ? el('span', { class: 'muted small', text: scene.aliases.join(t`、`) }) : null]),
        ]), scene.id, scene.name)
      }
      const thumb = image ? zoomable(image, scene.name, false) : el('div', { class: 'vn-library-empty', text: t`没有图` })
      const tools = [
        place && scene !== shown && !covered ? act(t`用在这里`, async () => {
          // A scene chosen here wins over a pinned turn's picture.
          const all = pins()
          delete all[chat.id]
          remember(PINS_KEY, all)
          await sceneCall(cardId, `/api/cards/${cardId}/scenes/${scene.id}`, 'PUT', { aliases: [...scene.aliases, place] })
        }) : null,
        act(t`重画`, () => drawPlace(cardId, scene.name, { sceneId: scene.id })),
        act(t`换提示词重画`, () => drawPlace(cardId, scene.name, { sceneId: scene.id, rewrite: true })),
        act(t`上传替换`, async () => {
          const file = await pickPicture()
          if (file) await sceneCall(cardId, `/api/cards/${cardId}/scenes/${scene.id}/image`, 'PUT', { image: await shrink(file) })
        }),
        act(t`改名和别名`, async () => {
          const name = prompt(t`场景名字`, scene.name)?.trim()
          if (!name) return
          const aliases = prompt(t`别名（也算这个场景的地点），用逗号分开`, scene.aliases.join(t`，`))
          if (aliases === null) return
          await sceneCall(cardId, `/api/cards/${cardId}/scenes/${scene.id}`, 'PUT', { name, aliases: aliases.split(/[,，、]/).map(a => a.trim()).filter(Boolean) })
        }),
        act(t`删除`, async () => {
          if (confirm(t`删除场景「${scene.name}」？`)) await sceneCall(cardId, `/api/cards/${cardId}/scenes/${scene.id}`, 'DELETE')
        }, { danger: true }),
      ]
      return el('figure', { class: `vn-library-item${scene === shown ? ' current' : ''}`, 'data-art': artKeys(`scene:${scene.id}`, `scene:${scene.name}`, `scene-again:${scene.id}`) }, [
        thumb,
        el('figcaption', {}, [el('b', { text: scene.name }), scene.aliases.length ? el('span', { class: 'muted small', text: scene.aliases.join(t`、`) }) : null]),
        el('div', { class: 'row' }, tools),
        oldRow(cardId, keptItems(cardId, kept[`scene:${scene.id}`]), t`旧图`, view => {
          scenes.lists.set(cardId, view.scenes)
          if (getChat()?.cardId === cardId && state.on) drawScene(getChat(), null)
          renderLibrary()
        }),
      ])
    }) : [el('p', { class: 'muted small', text: t`还没有场景。到了新地点会画一张，也可以在上面上传。` })])
    return [head, ticking?.bar(), coveredNote, grid].filter(Boolean)
  }

  /** 卡的 CG: the card's groups, each a row of pictures; the server's view comes back from each change. */
  async function cgCall(cardId, url, method, body) {
    const view = await api(url, { method, body })
    cardCgs.lists.set(cardId, view.groups)
    if (view.groups) cast.art.set(cardId, view.artStyles ?? null)
    renderLibrary()
    return view
  }

  /** Picture files from the player, several at once. */
  const pickPictures = () => new Promise(resolve => {
    // 动态 CG (plans/29): short videos too, looped where the group is shown.
    const input = el('input', { type: 'file', multiple: true, accept: 'image/png,image/jpeg,image/webp,video/mp4,video/webm' })
    input.addEventListener('change', () => resolve([...input.files]))
    input.click()
  })

  /** A video as it is (no shrinking): a data URL. */
  const asDataUrl = file => {
    if (file.size > 100 * 1024 * 1024) return Promise.reject(new Error(t`视频太大（最多 100MB），先压一下再加`))
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(file)
    })
  }

  /** Pictures added to a group one at a time, in the order picked (by file name). */
  async function addCgPictures(cardId, groupId, files, style = '') {
    const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    for (const file of sorted) await cgCall(cardId, `/api/cards/${cardId}/cgs/${groupId}/pictures`, 'POST', { image: /^video\/(mp4|webm)$/.test(file.type) ? await asDataUrl(file) : await shrink(file), ...(style ? { style } : {}) })
    toast(t`加了 ${sorted.length} 张`)
  }

  async function cgTab(chat, cardId) {
    const list = await cgsOf(cardId)
    const offered = formatOn(chat) || list.some(group => group.pictures?.length)
    const head = el('div', { class: 'vn-library-head' }, [
      el('p', { text: t`卡自带的 CG，一组是一幕，可以有好几张。视觉小说里，模型写到某一组的那一幕时，会在前面标上【CG|组名】（标记本身不显示），这组图就全屏一张张放，点一下看下一张，放完回到故事。` }),
      el('p', { class: 'muted small', text: offered
        ? t`模型只看得到组名和说明：名字写清是谁、哪一幕（比如「林青禾-雨夜告白」），说明写什么时候用。`
        : t`还没有带图的组。导入角色卡时选带图包的压缩包，CG 会自动放进来；也可以在这里一组组建。` }),
      el('div', { class: 'row' }, [
        act(t`新建一组`, async () => {
          const name = prompt(t`这组 CG 叫什么（谁、哪一幕）？`, '')?.trim()
          if (!name) return
          const note = prompt(t`什么时候放这组（可以不写）`, '')
          if (note === null) return
          const view = await cgCall(cardId, `/api/cards/${cardId}/cgs`, 'POST', { name, note })
          const files = await pickPictures()
          if (files.length) await addCgPictures(cardId, view.group.id, files)
        }),
      ]),
    ])
    // 卡的画风 (plans/37): a card with a few lists each group's pictures by style; one a style has none of shows the default's.
    const artSet = cast.art.get(cardId)
    const styled = hasStyles(artSet)
    const stripOf = (group, pictures) => el('div', { class: 'vn-cg-strip' }, pictures.map((picture, i) => el('div', { class: 'vn-cg-cell' }, [
      /\.(mp4|webm)$/.test(picture.file)
        ? el('video', { class: 'vn-cg-video', src: cgSrc(cardId, picture), muted: true, loop: true, autoplay: true, playsinline: true, preload: 'metadata', title: t`${group.name} ${i + 1}（视频）` })
        : zoomable(el('img', { src: cgSrc(cardId, picture), alt: '', loading: 'lazy' }), `${group.name} ${i + 1}`, false),
      act('×', async () => {
        if (confirm(t`从「${group.name}」里删掉第 ${i + 1} 张？`)) await cgCall(cardId, `/api/cards/${cardId}/cgs/${group.id}/pictures/${picture.file}`, 'DELETE')
      }, { title: t`删掉这张`, danger: true }),
    ])))
    const styleRows = group => (artSet?.styles ?? []).slice(1).map(style => {
      const pictures = group.styles?.[style.id] ?? []
      return el('div', { class: 'vn-cg-style' }, [
        el('div', { class: 'row vn-cg-style-head' }, [
          el('span', { class: 'vn-style-tag', text: style.name }),
          el('span', { class: 'muted small', text: pictures.length ? t`${pictures.length} 张` : t`没有，这种画风下放${baseName}的` }),
          act(t`加图`, async () => {
            const files = await pickPictures()
            if (files.length) await addCgPictures(cardId, group.id, files, style.id)
          }, { title: t`加到「${style.name}」这一组`, disabled: !group.pictures.length }),
        ]),
        pictures.length ? stripOf(group, pictures) : null,
      ])
    })
    const baseName = styled ? styleName(artSet, baseStyle(artSet)) : ''
    const items = list.map(group => {
      const strip = stripOf(group, group.pictures)
      const tools = [
        act(t`加图`, async () => {
          const files = await pickPictures()
          if (files.length) await addCgPictures(cardId, group.id, files)
        }),
        group.pictures.length ? act(t`放一遍`, () => {
          library.close()
          showCardCg(cardId, group.name)
        }, { disabled: !state.on || state.cardId !== cardId }) : null,
        act(t`改名和说明`, async () => {
          const name = prompt(t`组名`, group.name)?.trim()
          if (!name) return
          const note = prompt(t`什么时候放这组（可以不写）`, group.note ?? '')
          if (note === null) return
          const aliases = prompt(t`别名（模型这样写也算这一组），用逗号分开`, (group.aliases ?? []).join(t`，`))
          if (aliases === null) return
          await cgCall(cardId, `/api/cards/${cardId}/cgs/${group.id}`, 'PUT', { name, note, aliases: aliases.split(/[,，、]/).map(a => a.trim()).filter(Boolean) })
        }),
        // 假动态 (game-look.js cgMotion): how the pictures move while shown.
        el('label', { class: 'vn-cg-motion', title: t`放这组时画面怎么动：推镜是缓慢推近加轻微起伏；高潮是同样的，最后一张落下时震屏、闪白` }, [
          el('span', { text: t`动态` }),
          (() => {
            const pick = el('select', { onchange: guard(() => cgCall(cardId, `/api/cards/${cardId}/cgs/${group.id}`, 'PUT', { motion: pick.value })) },
              [['', t`静止`], ['calm', t`推镜`], ['climax', t`高潮`]].map(([value, label]) => el('option', { value, text: label, selected: (group.motion ?? '') === value })))
            return pick
          })(),
        ]),
        act(t`删除`, async () => {
          if (confirm(t`删除「${group.name}」这组 CG（${group.pictures.length} 张）？`)) await cgCall(cardId, `/api/cards/${cardId}/cgs/${group.id}`, 'DELETE')
        }, { danger: true }),
      ]
      return el('section', { class: 'vn-cg-group' }, [
        el('div', { class: 'vn-cg-group-head' }, [
          el('b', { text: group.name }),
          el('span', { class: 'muted small', text: [t`${group.pictures.length} 张`, group.note, group.aliases?.length ? t`也叫 ${group.aliases.join(t`、`)}` : ''].filter(Boolean).join(' · ') }),
        ]),
        ...(cgWhenText(group) ? [el('p', { class: 'muted small vn-cg-when', text: cgWhenText(group) })] : []),
        styled ? el('span', { class: 'vn-style-tag', text: t`${baseName}（默认）` }) : null,
        group.pictures.length ? strip : el('p', { class: 'muted small', text: t`还没有图` }),
        el('div', { class: 'row' }, tools),
        ...(styled ? styleRows(group) : []),
      ])
    })
    return [head, items.length ? el('div', { class: 'vn-cg-groups' }, items) : el('p', { class: 'muted small', text: t`这张卡还没有 CG。` })]
  }

  async function spriteTab(chat, cardId, kept = {}) {
    const roster = state.roster.get(cardId) ?? []
    const list = await spritesOf(cardId)
    const members = [...roster.filter(member => !member.player), ...roster.filter(member => member.player)]
    // Without a 名册 there is no one to tick.
    const pick = pickFor('sprites', cardId, roster.some(member => !member.player) ? members.map(member => member.id) : [])
    const toggleRow = (text, hint, on, onChange) => {
      const input = el('input', { type: 'checkbox', class: 'switch', checked: on })
      input.addEventListener('change', () => onChange(input.checked))
      return el('label', { class: 'vn-pop-switch' }, [el('span', {}, [text, el('small', { text: hint })]), input])
    }
    const head = el('div', { class: 'vn-library-head' }, [
      el('p', { text: t`场景里说话的人站在台上（电脑最多三个，手机两个），说话的亮、其余的暗下去，换地点时退场。名单里白底的人设图会自动抠出来用；背景不是纯色的（或者没有人设图），可以按名单里的长相画一张立绘。` }),
      el('p', { class: 'muted small', text: formatOn(chat)
        ? t`表情：按模型在每句对白前标的【名字|表情】换；没标的按引号前后的叙述换（笑了笑→微笑、红了脸→害羞……），认不出就保持上一个。下面每个人可以画一套表情，在立绘上只改脸。`
        : t`表情：每句按引号前后的叙述换（笑了笑→微笑、红了脸→害羞、皱眉→生气……），认不出就保持上一个。下面每个人可以画一套表情，在立绘上只改脸。` }),
      el('p', { class: 'muted small', text: formatOn(chat)
        ? t`不够用的话，点表情最后的「＋」给这个人加自己的表情或动作，比如坏笑、抱臂。有图以后，模型写对白时就能用它。`
        : t`不够用的话，点表情最后的「＋」给这个人加自己的表情或动作，比如坏笑、抱臂。要模型写对白时用上它，得打开下面的「对白标注」。` }),
      artMode('newSprite', t`没有立绘的角色说话时：`),
      el('div', { class: 'row' }, [
        act(t`一键画人物`, () => preparePeople(cardId), { title: t`名单里还没有立绘的人画立绘，再给每个人画齐表情和衣柜里的衣服` }),
        act(t`一键备齐`, () => prepareAll(cardId), { title: t`人物和地点都画：先列出地点让你勾选，再画人物的立绘、表情、衣服和勾上的地点的背景` }),
        roster.some(member => !member.player) ? pickButton(pick, t`勾选几个人，一起重画或删除立绘`) : null,
      ]),
      // Speakers are told apart by the 名册's names and aliases: one the story calls otherwise has no 立绘.
      deps.openMedia ? el('div', { class: 'vn-library-tip' }, [
        el('span', { class: 'muted small', text: t`有角色的立绘显示不出来，或者故事里给角色起了外号、别名：打开角色名册，点「从对话里补充」，按最近的对话更新名册。` }),
        act(t`打开角色名册`, () => {
          library.close()
          deps.openMedia('roster')
        }),
      ]) : null,
      toggleRow(t`对白标注`, builtinPreset(chat)
        ? t`让模型给每句对白标上说话人和表情，再加上震屏、闪白这类效果，比按叙述猜准。只加在每轮的消息里，开关不影响缓存。`
        : t`让模型给每句对白标上说话人和表情，比按叙述猜准。这个对话用的是导入的预设，默认不开：两套输出格式可能冲突，打开后看几轮再决定。只加在每轮的消息里，开关不影响缓存。`, formatOn(chat), on => {
        setFormat(cardId, on)
        renderLibrary()
      }),
      el('div', { class: 'row vn-library-mode' }, [
        el('span', { class: 'muted small', text: t`回复里的界面：`, title: t`预设或卡在正文中间画的界面（手机、小剧场、面板）：读到那里单独弹一页、和正文后面的一起收进「状态」，或者不显示。没选过时跟着预设走：内置预设照常显示，导入的预设收进「状态」。建角这类要填的页照常弹出，正文后面的状态栏一直在「状态」里。` }),
        el('div', { class: 'seg' }, Object.entries(PANEL_MODES).map(([value, text]) => {
          const b = el('button', { type: 'button', 'aria-pressed': String(panelMode(chat) === value), text })
          b.addEventListener('click', () => {
            prefs.panels = value
            remember(PREFS_KEY, prefs)
            renderLibrary()
            const chat = getChat()
            if (chat) render(chat)
          })
          return b
        })),
      ]),
      ...effectRows(toggleRow),
      toggleRow(t`立绘微动`, t`立绘轻轻呼吸；卡给立绘带了深度图、闭眼图时还会眨眼、发丝衣带轻摆、跟着鼠标或手机的倾斜有一点立体感。系统开了减弱动态效果时不动，电量低时只留呼吸`, prefs.live !== false, on => {
        prefs.live = on
        remember(PREFS_KEY, prefs)
        breathing.recheck()
      }),
      livePartsRows(),
      // Only a card that came with 口型图 has mouths to move.
      Object.values(list).some(record => [record, ...Object.values(stylesOf(record))].some(one => one?.live?.mouth)) ? toggleRow(t`说话时动嘴`, t`逐句朗读时，带口型图的立绘跟着语音张嘴闭嘴。立绘微动要开着；浏览器自带的语音不支持`, prefs.mouth !== false, on => {
        prefs.mouth = on
        remember(PREFS_KEY, prefs)
        breathing.wake()
      }) : null,
      toggleRow(t`用辅助模型判断表情`, t`每轮写完后，辅助模型逐句标一次表情，比看叙述准；每轮多一次小请求，发给主模型的内容不变`, Boolean(prefs.faceHelper), on => {
        prefs.faceHelper = on
        remember(PREFS_KEY, prefs)
        if (on) labelFaces()
      }),
    ])
    if (!roster.some(member => !member.player)) {
      return [head, el('div', { class: 'vn-library-head' }, [
        el('p', { text: t`这张卡还没有角色名册。在「配图与朗读 → 角色名册」里列出角色和长相（可以让辅助模型从卡里列），每个角色就能有立绘；没有名册时，卡的头像是白底的也能直接用。` }),
        deps.openMedia ? el('div', { class: 'row' }, [act(t`打开角色名册`, () => {
          library.close()
          deps.openMedia('roster')
        })]) : null,
      ])]
    }
    const names = namesFor(chat, cardId, roster)
    const entryOf = member => names.find(item => item.id === member.id) ?? { name: member.name, id: member.id, keys: [] }
    const picked = ids => members.filter(member => ids.includes(member.id))
    // 卡的画风 (plans/37): of a card with a few, each one shows (and uploads go to) the style they are shown in at the
    // newest message; the switch under them gives them one of their own there.
    const artSet = cast.art.get(cardId)
    const styled = hasStyles(artSet)
    const shown = styled ? stylesOn(chat.path ?? [], artSet) : null
    const baseName = styled ? styleName(artSet, baseStyle(artSet)) : ''
    // The style someone's pictures are put in and taken from here: '' the card's own.
    const slotOf = id => {
      const style = styled ? styleFor(shown, id) : ''
      return style && style !== baseStyle(artSet) ? style : ''
    }
    const spriteIn = id => (slotOf(id) ? stylesOf(list[id])[slotOf(id)] : list[id]) ?? null
    const styleQuery = slot => (slot ? `?style=${encodeURIComponent(slot)}` : '')
    const ticking = pick.on ? picker(pick, members.map(member => member.id), n => t`已选 ${n} 个`, [
      {
        label: t`重画`,
        title: [t`按名册里现在的长相把选中的人的立绘都画一遍（还没有的就画一张），旧立绘留在每人下面；没写长相的跳过`, styled ? t`正显示别的画风的也跳过：应用只画默认画风（${baseName}）` : ''].filter(Boolean).join(t`；`),
        // In another of the card's styles nobody is drawn here, as under each one: the picture redrawn would be one not on show.
        can: id => Boolean(members.find(member => member.id === id)?.looks) && !slotOf(id),
        run: ids => {
          for (const member of picked(ids)) drawSprite(cardId, entryOf(member))
          const other = [...pick.ids].filter(slotOf).length
          const skipped = pick.ids.size - ids.length - other
          toast([skipped ? t`${ids.length} 张排上了，一张一张画；${skipped} 个没写长相，跳过了` : t`${ids.length} 张排上了，一张一张画`, other ? t`${other} 个正显示别的画风，跳过了` : ''].filter(Boolean).join(t`；`), skipped || other ? 6000 : undefined)
          endPick(pick)
          renderLibrary()
        },
      },
      {
        label: t`删除`,
        danger: true,
        title: t`删除选中的人画的或上传的立绘；人设图和表情不受影响`,
        can: id => Boolean(spriteIn(id)),
        run: async ids => {
          // Each in the style on show, as 删除 under each one: another style's goes alone, the card's own takes its other styles along.
          const asked = [
            t`删除选中的 ${ids.length} 张立绘？（人设图不受影响）`,
            ids.some(slotOf) ? t`正显示别的画风的，只删那种画风的这张，${baseName}的留着。` : '',
            styled && ids.some(id => !slotOf(id) && Object.keys(stylesOf(list[id])).length) ? t`正显示${baseName}的，别的画风的这张也一起删。` : '',
          ].filter(Boolean).join('\n\n')
          if (!confirm(asked)) return
          try {
            for (const member of picked(ids)) takeSprites(cardId, await api(`/api/cards/${cardId}/sprites/${member.id}${styleQuery(slotOf(member.id))}`, { method: 'DELETE' }))
          } finally {
            endPick(pick)
            cast.none.clear()
            if (getChat()?.cardId === cardId && state.on) drawStage()
            renderLibrary()
          }
          toast(t`删掉了 ${ids.length} 张立绘`)
        },
      },
    ]) : null
    const setStyle = guard(async (member, style) => {
      await api(`/api/chats/${chat.id}/art-style`, { method: 'PUT', body: { people: { [member.id]: style === shown.base ? '' : style } } })
      await deps.onArtStyle?.(chat.id)
    })
    const styleSwitch = member => {
      const now = styleFor(shown, member.id)
      return el('div', { class: 'vn-style-switch', role: 'group', 'aria-label': t`${member.name}的画风` }, [
        el('span', { class: 'muted small', text: t`画风` }),
        ...artSet.styles.map(style => el('button', { type: 'button', class: 'vn-style-option', 'aria-pressed': String(style.id === now), title: style.note || '', onclick: () => style.id !== now && setStyle(member, style.id) }, [style.name])),
        el('span', { class: 'muted small', text: shown.people[member.id] ? t`单独换的` : t`跟着整张卡` }),
      ])
    }
    // 取景: how much of someone stands on the stage, and is drawn from now on; kept in the 名册, so it goes with the card.
    const FRAMINGS = [[undefined, t`自动`], [true, t`全身`], [false, t`半身`]]
    const setFraming = guard(async (ids, whole) => {
      const { roster: changed } = await api(`/api/cards/${cardId}/framing`, { method: 'PUT', body: { ids, whole: whole ?? null } })
      // Kept by name for the fights and the venue's pages: worked out again.
      for (const key of [...cast.pictures.keys()]) if (key.startsWith(`${cardId}:`)) cast.pictures.delete(key)
      takeRoster(cardId, changed, state.self.get(cardId) ?? '')
      deps.onRoster?.(cardId, changed)
    })
    const framingButtons = (who, now, choose) => FRAMINGS.map(([whole, label]) => el('button', { type: 'button', class: 'vn-style-option', 'aria-pressed': String(now(whole)), 'data-keep': `framing:${who}:${whole}`, onclick: () => now(whole) || choose(whole) }, [label]))
    const framingSwitch = member => el('div', { class: 'vn-style-switch', role: 'group', 'aria-label': t`${member.name}在台上的取景` }, [
      el('span', { class: 'muted small', text: t`取景` }),
      ...framingButtons(member.id, whole => member.whole === whole, whole => setFraming([member.id], whole)),
    ])
    const framingAll = el('div', { class: 'row vn-library-mode vn-framing-all', role: 'group', 'aria-label': t`所有人的台上取景` }, [
      el('span', { class: 'muted small', text: t`所有人的台上取景：` }),
      ...framingButtons('', whole => members.every(member => member.whole === whole), whole => setFraming(members.map(member => member.id), whole)),
      el('p', { class: 'muted small', text: t`自动：半身图照原样，全身图多半只留大腿以上，和别人站得一样大。全身：从头到脚都显示，以后重画、画新衣服也画全身。半身：只留大腿以上。这个窗口里总是显示整张图；选好的跟着卡走。` }),
    ])
    const mouthSwitch = member => {
      const style = stageOf(cardId).mouthStyles?.[member.id] ?? 'natural'
      const row = el('div', { class: 'vn-style-switch', role: 'group', 'aria-label': t`${member.name}的口型幅度` }, [
        el('span', { class: 'muted small', text: t`口型幅度` }),
      ])
      for (const [key, label] of [['subtle', t`收敛`], ['natural', t`自然`], ['expressive', t`舒展`]]) {
        const button = el('button', { type: 'button', class: 'vn-style-option', 'aria-pressed': String(key === style) }, [label])
        button.addEventListener('click', () => {
          if (state.cardId !== cardId) return
          setStage({ mouthStyles: { ...stageOf(cardId).mouthStyles, [member.id]: key } })
          for (const item of row.querySelectorAll('button')) item.setAttribute('aria-pressed', String(item === button))
        })
        row.append(button)
      }
      return row
    }
    const grid = el('div', { class: `vn-library-grid sprites${ticking ? ' picking' : ''}` }, members.map(member => {
      const entry = entryOf(member)
      const thumb = el('div', { class: 'vn-library-sprite' }, [el('span', { class: 'muted small', text: '…' })])
      const kindLabel = el('span', { class: 'muted small' })
      const style = styled ? styleFor(shown, member.id) : ''
      const slot = slotOf(member.id)
      const own = list[member.id]
      const drawn = spriteIn(member.id)
      const drawnLabel = slot ? t`${styleName(artSet, slot)}的立绘` : { upload: t`上传的立绘`, ref: t`从人设图抠出的立绘` }[drawn?.source] ?? t`画的立绘`
      // A 立绘 there that cannot be cut out says why (the picture shown is then the 人设图, or none).
      const troubleLine = el('span', { class: 'muted small', hidden: true })
      // Known at once for a 立绘 there (corrected below if it cannot be cut out): not blank while its picture loads.
      if (drawn) kindLabel.textContent = drawnLabel
      spriteFor(cardId, entry, style).then(found => {
        kindLabel.textContent = found ? slot && !drawn && found.kind === 'sprite' ? t`没有${styleName(artSet, slot)}的，用${baseName}的` : { sprite: drawnLabel, ref: t`人设图抠出`, avatar: t`头像抠出` }[found.kind] : ''
        // In 多选 a click ticks it instead of opening it.
        const img = found ? el('img', { src: found.src, alt: '' }) : null
        thumb.replaceChildren(img ? ticking ? img : zoomable(img, t`${entry.name} · ${kindLabel.textContent}`) : el('span', { class: 'muted small', text: t`没有能用的图` }))
        const trouble = found?.kind === 'sprite' ? '' : spriteTrouble(cardId, member.id)
        troubleLine.textContent = trouble ? t`${drawnLabel}用不了：${trouble}` : ''
        troubleLine.hidden = !trouble
      })
      // Drawn from the looks the 名册 had then (scenes.mjs keeps them): they have changed since.
      const changed = drawn?.source === 'drawn' && typeof drawn.looks === 'string' && (drawn.looks !== (member.looks ?? '') || drawn.outfit !== (member.outfit ?? ''))
      const caption = el('figcaption', {}, [el('b', { text: member.player ? t`${entry.name}（玩家）` : entry.name }), kindLabel, troubleLine, changed ? el('span', { class: 'muted small', text: t`名册里的长相改过了，重画会按现在的画` }) : null])
      // 多选: a click anywhere on it ticks it; its own buttons and 表情 wait until 完成.
      if (ticking) return ticking.tick(el('figure', { class: 'vn-library-item', 'data-art': artKeys(`sprite:${member.id}`) }, [thumb, caption]), member.id, entry.name)
      const busy = art.jobs.get(cardId)?.key === `sprite:${member.id}`
      // In another of the card's styles: uploaded or taken away, never drawn here (drawing is the card's own style).
      const others = styled && !slot ? Object.keys(stylesOf(own)).length : 0
      const tools = [
        slot ? null : act(drawn ? t`重画` : t`画立绘`, () => drawSprite(cardId, entry), { disabled: !member.looks || busy, title: member.looks ? '' : t`先在「配图与朗读 → 角色名册」里写长相` }),
        act(t`上传`, async () => {
          const file = await pickPicture()
          if (!file) return
          takeSprites(cardId, await api(`/api/cards/${cardId}/sprites/${member.id}`, { method: 'PUT', body: { image: await asPng(file), ...(slot ? { style: slot } : {}) } }))
          cast.none.clear()
          renderLibrary()
        }, { disabled: Boolean(slot && !own), title: slot ? own ? t`上传${styleName(artSet, slot)}的立绘` : t`先要有${baseName}的立绘` : '' }),
        // 从人设图抠出: the 人设图 in place of a 立绘 drawn or uploaded (without one, it is already what shows).
        !slot && member.ref && drawn && drawn.source !== 'ref' ? act(t`从人设图抠出`, () => fromRef(cardId, member), {
          title: t`把名册里的人设图去掉纯色背景，当${member.name}的立绘；现在这张留在「旧立绘」里，可以换回来`,
        }) : null,
        !slot && drawn ? liveMade().button({ cardId, entryId: member.id, kind: 'sprite', key: '', name: entry.name }) : null,
        drawn ? act(t`删除`, async () => {
          const asked = slot ? t`删除${member.name}${styleName(artSet, slot)}的立绘？（${baseName}的留着）` : others ? t`删除${member.name}的立绘？别的画风的这张也一起删。（人设图不受影响）` : t`删除${member.name}的立绘？（人设图不受影响）`
          if (!confirm(asked)) return
          takeSprites(cardId, await api(`/api/cards/${cardId}/sprites/${member.id}${styleQuery(slot)}`, { method: 'DELETE' }))
          renderLibrary()
        }, { danger: true }) : null,
      ]
      return el('figure', { class: 'vn-library-item', 'data-art': artKeys(`sprite:${member.id}`, `live:${member.id}:sprite:-`) }, [
        thumb,
        caption,
        styled ? styleSwitch(member) : null,
        framingSwitch(member),
        !ticking && (drawn ?? own)?.live?.mouth ? mouthSwitch(member) : null,
        el('div', { class: 'row' }, tools),
        slot ? null : oldRow(cardId, keptItems(cardId, kept[`sprite:${member.id}`]), t`旧立绘`, view => spriteTaken(cardId, view)),
        // The player too (名册's 主角): their faces show when they stand on the stage (常驻角色, 你说话时也上台).
        pack?.cardId === cardId && pack.memberId === member.id ? packView(cardId, entry, member) : faceRow(cardId, entry, member, Boolean(drawn || member.ref), kept, slot),
        outfitRow(cardId, entry, member, Boolean(drawn || member.ref || member.looks), kept, slot),
      ])
    }))
    return [head, framingAll, ticking?.bar(), grid].filter(Boolean)
  }

  /** 从人设图抠出: when its background can be cut out (as the stage would), the 人设图 becomes the 立绘. */
  const fromRef = guard(async (cardId, member) => {
    if (!(await cutPicture(`/api/cards/${cardId}/roster/${member.id}/ref`))) {
      return toast(t`${member.name}的人设图背景不是纯色，抠不出来：换一张白底的人设图，或者画一张立绘`, 6000)
    }
    takeSprites(cardId, await api(`/api/cards/${cardId}/sprites/${member.id}`, { method: 'PUT', body: { fromRef: true } }))
    cast.none.clear()
    renderLibrary()
  })

  /**
   * × on a 表情 or outfit: deleted at once, as ever, but asked first where the card's own picture takes the same one in
   * its other styles along (卡的画风). → whether to go on.
   */
  const mayDrop = (cardId, picture, slot, who, what) => slot || !hasStyles(cast.art.get(cardId)) || !Object.keys(stylesOf(picture)).length || confirm(t`删除${who}的「${what}」？别的画风的这张也一起删。`)

  /**
   * Someone's expressions: each drawn from their 立绘 (or uploaded), and 画一套 for the ones missing. After the app's
   * seven, the 表情 and 动作 of their own (plans/85), ＋ for another; those are drawn only when asked for by themselves.
   */
  function faceRow(cardId, entry, member, canDraw, kept = {}, slot = '') {
    // 卡的画风: in another of the card's styles, that style's faces (uploaded, not drawn); one it has not shows the card's own.
    const all = { ...cast.faces.get(cardId)?.[member.id], ...cast.closets.get(cardId)?.own?.[member.id] }
    const faces = slot ? Object.fromEntries(Object.entries(all).map(([name, face]) => [name, stylesOf(face)[slot]]).filter(([, face]) => face)) : all
    const stylePart = slot ? `?style=${encodeURIComponent(slot)}` : ''
    const names = EXPRESSIONS.filter(name => name !== 'neutral')
    const moods = moodsOf(cardId, member.id)
    const queued = name => art.jobs.get(cardId)?.key === `face:${member.id}:${name}` || (art.queue.get(cardId) ?? []).some(job => job.key === `face:${member.id}:${name}`)
    const cells = [...names, ...moods.map(mood => mood.id)].map(name => {
      const mood = moods.find(item => item.id === name)
      const label = faceName(cardId, member.id, name)
      const face = faces[name]
      const picture = el('div', { class: 'vn-face-pic' }, [el('span', { class: 'muted small', text: queued(name) ? '…' : '—' })])
      const showing = face ?? (slot ? all[name] : null)
      if (showing) cutPicture(`/api/sprites/${cardId}/${showing.file}`).then(src => {
        if (!src) return
        const image = el('img', { src, alt: '' })
        // A 动作 is told by the whole figure.
        if (mood?.kind !== 'pose') showHead(image, src)
        picture.replaceChildren(zoomable(image, t`${entry.name} · ${label}`))
      })
      const tools = el('div', { class: 'vn-face-tools' }, [
        slot ? null : act(face ? t`重画` : t`画`, () => drawFace(cardId, entry, name), { disabled: !canDraw || queued(name), title: canDraw ? '' : t`先画或上传立绘（或在名单里放人设图）` }),
        act(t`传`, async () => {
          const file = await pickPicture()
          if (!file) return
          takeSprites(cardId, await api(`/api/cards/${cardId}/sprites/${member.id}/expressions/${name}`, { method: 'PUT', body: { image: await asPng(file), ...(slot ? { style: slot } : {}) } }))
          renderLibrary()
        }, { title: mood?.kind === 'pose' ? t`上传这个动作` : t`上传这个表情`, disabled: Boolean(slot && !all[name]) }),
        face && !slot ? liveMade().button({ cardId, entryId: member.id, kind: 'face', key: name, name: entry.name, label }, { small: true }) : null,
        mood ? act(t`改`, () => moodForm(cardId, entry, member, { mood }), { title: t`改「${label}」的名字和样子，或者整个删掉` }) : null,
        face ? act('×', async () => {
          if (!mayDrop(cardId, face, slot, entry.name, label)) return
          takeSprites(cardId, await api(`/api/cards/${cardId}/sprites/${member.id}/expressions/${name}${stylePart}`, { method: 'DELETE' }))
          renderLibrary()
        }, { title: mood ? t`只删这张图，「${label}」还留着` : t`删除这个表情`, danger: true }) : null,
      ])
      const pose = mood?.kind === 'pose'
      return el('div', { class: `vn-face${pose ? ' pose' : ''}`, 'data-art': artKeys(`face:${member.id}:${name}`, `live:${member.id}:face:${name}`) }, [
        picture,
        el('span', { class: 'small' }, [label, pose ? el('span', { class: 'muted vn-face-kind', text: t`动作` }) : null]),
        tools,
      ])
    })
    // In another of the card's styles there is nothing to draw, only pictures to put beside the card's own.
    if (!slot) cells.push(el('button', { type: 'button', class: 'vn-face-add', disabled: moods.length >= MOODS_MAX, title: moods.length >= MOODS_MAX ? t`自己加的最多 ${MOODS_MAX} 个` : t`给${entry.name}加自己的表情或动作`, onclick: guard(() => moodForm(cardId, entry, member, { canDraw })) }, [el('b', { 'aria-hidden': 'true', text: '+' }), el('span', { text: t`加一个` })]))
    const missing = names.filter(name => !faces[name] && !queued(name))
    const unmade = slot ? [] : moods.map(mood => mood.id).filter(id => !faces[id] && !queued(id))
    return el('div', { class: 'vn-faces' }, [
      el('div', { class: 'row vn-faces-head' }, [
        el('span', { class: 'muted small', text: [t`表情 ${names.length - names.filter(name => !faces[name]).length}/${names.length}`, moods.length ? t`自己加的 ${moods.filter(mood => faces[mood.id]).length}/${moods.length}` : ''].filter(Boolean).join(' · ') }),
        slot ? null : el('span', { class: 'row' }, [
          act(t`导入表情包`, () => importPack(cardId, entry, member), { title: t`SillyTavern 的表情包：一个 zip，或者一组按情绪命名的图片（joy.png、anger.png……）` }),
          act(t`画一套表情`, () => {
            for (const name of missing) drawFace(cardId, entry, name)
            renderLibrary()
          }, { disabled: !canDraw || !missing.length, title: t`用现在的画图方式，在立绘上只改表情，缺的 ${missing.length} 个一个一个画` }),
          unmade.length ? act(t`画自己加的 ${unmade.length} 个`, () => {
            for (const id of unmade) drawFace(cardId, entry, id)
            renderLibrary()
          }, { disabled: !canDraw, title: canDraw ? t`用现在的画图方式，一个一个画：表情只改脸，动作连姿势一起改` : t`先画或上传立绘（或在名单里放人设图）` }) : null,
        ]),
      ]),
      el('div', { class: 'vn-face-grid' }, cells),
      // Each expression's old pictures, named, in one row.
      oldRow(cardId, [...names, ...moods.map(mood => mood.id)].flatMap(name => keptItems(cardId, kept[`face:${member.id}:${name}`], faceName(cardId, member.id, name))), t`旧表情`, view => spriteTaken(cardId, view)),
    ])
  }

  /**
   * 自己加的表情和动作 (plans/85): one added to someone, or one of theirs changed. What it looks like is said in the
   * player's own words and the helper writes the tags it is drawn by, which they can change; with neither, it is drawn
   * by its name (the server writes the tags then). The picture comes after: drawn, or the player's own.
   * @param options - { mood: the one to change; none: a new one, `canDraw`: there is a 立绘 or 人设图 to draw it from }.
   */
  function moodForm(cardId, entry, member, { mood = null, canDraw = false } = {}) {
    const title = mood ? t`改「${mood.name}」` : t`给${entry.name}加表情或动作`
    const box = el('dialog', { class: 'dialog vn-mood-form', 'aria-label': title })
    const name = el('input', { type: 'text', value: mood?.name ?? '', maxlength: String(MOOD_NAME_MAX), placeholder: t`比如：坏笑、抱臂、拔剑`, 'aria-label': t`名字` })
    const words = el('textarea', { rows: 2, maxlength: '1000', placeholder: t`比如：嘴角歪着笑，眯起一只眼` })
    const tags = el('textarea', { rows: 2, maxlength: String(MOOD_TAGS_MAX), spellcheck: 'false', placeholder: 'smirk, one eye closed', text: mood?.tags ?? '' })
    let kind = mood?.kind ?? 'face'
    let picture = ''
    // The words the tags stand for: changed since, the tags are written again as it is saved.
    let written = ''
    // Whether the tags came from these words: else they may tell only a change of them, and the helper is sent both.
    let made = false
    let busy = ''
    tags.addEventListener('input', () => {
      written = words.value.trim()
      made = false
    })
    const seg = el('div', { class: 'seg', role: 'group', 'aria-label': t`表情还是动作` }, [['face', t`表情`, t`只改脸，姿势不动`], ['pose', t`动作`, t`姿势一起改`]].map(([value, text, hint]) => {
      const b = el('button', { type: 'button', text, title: hint, 'aria-pressed': String(kind === value) })
      b.addEventListener('click', () => {
        kind = value
        for (const other of seg.children) other.setAttribute('aria-pressed', String(other === b))
        about.textContent = kindHint()
      })
      return b
    }))
    const kindHint = () => (kind === 'pose' ? t`动作：连姿势一起改，比如抱臂、拔剑。` : t`表情：只改脸，姿势和衣服不动，比如坏笑、翻白眼。`)
    const about = el('p', { class: 'hint', text: kindHint() })
    const writeButton = act(t`写成英文 tag`, () => writeTags())
    const tagBox = el('details', { open: Boolean(mood?.tags) }, [el('summary', { text: t`英文 tag（画图时用的，可以自己改）` }), tags])
    async function writeTags() {
      const text = words.value.trim()
      const called = cleanMoodName(name.value)
      if (!text && !called) throw new Error(t`先写上名字，或者写几句想画成什么样`)
      setBusy(t`辅助模型在写 tag…`)
      const now = made ? '' : tags.value.trim()
      try {
        const answer = await api(`/api/cards/${cardId}/closet/words`, { method: 'POST', body: { entry: member.id, kind, name: called, text, ...(now ? { tags: now } : {}) } })
        tags.value = answer.tags
        written = text
        made = true
        tagBox.open = true
      } catch (error) {
        // 取消 while it was written: nobody waits for it any more.
        if (!box.open) return
        tagBox.open = true
        throw new Error(t`没写成英文 tag：${error.message}。也可以自己写在「英文 tag」里`)
      } finally {
        setBusy('')
      }
    }
    // 也加给: those of the cast who have none of this name and room for one.
    const others = mood ? [] : (state.roster.get(cardId) ?? []).filter(other => other.id !== member.id && moodsOf(cardId, other.id).length < MOODS_MAX)
      .map(other => ({ id: other.id, tick: el('input', { type: 'checkbox' }), name: other.name }))
    const picked = el('div', { class: 'row' })
    const buttons = el('div', { class: 'row end' })
    function setPicked(image) {
      picture = image
      picked.replaceChildren(...(picture
        ? [el('img', { class: 'vn-mood-picture', src: picture, alt: '' }), act(t`不用这张`, () => setPicked(''))]
        : [
            act(t`直接传一张图`, async () => {
              const file = await pickPicture()
              if (file) setPicked(await asPng(file))
            }, { title: t`同一个人、背景是纯色的图` }),
            el('span', { class: 'hint', text: t`有现成的图就不用画` }),
          ]))
      drawButtons()
    }
    function drawButtons() {
      const off = Boolean(busy)
      const drawable = !mood && !picture
      buttons.replaceChildren(...[
        mood ? act(t`删除`, remove, { danger: true, disabled: off, title: t`连同它的图一起删，每套衣服的也删` }) : null,
        el('span', { class: 'muted small grow', role: 'status', text: busy }),
        el('button', { type: 'button', class: 'btn', text: t`取消`, onclick: () => box.close() }),
        el('button', { type: 'button', class: `btn${drawable && canDraw ? '' : ' primary'}`, text: mood ? t`保存` : drawable && canDraw ? t`只加上` : t`加上`, disabled: off, onclick: guard(() => save(false)) }),
        drawable && canDraw ? el('button', { type: 'button', class: 'btn primary', text: t`加上并画一张`, disabled: off, title: t`用现在的画图方式画，用付费接口时会计费`, onclick: guard(() => save(true)) }) : null,
      ].filter(Boolean))
    }
    function setBusy(text) {
      busy = text
      writeButton.disabled = Boolean(text)
      drawButtons()
    }
    async function save(draw) {
      const called = cleanMoodName(name.value)
      if (!called) {
        name.focus()
        throw new Error(t`先起个名字`)
      }
      if (words.value.trim() && words.value.trim() !== written) await writeTags()
      // 取消 (or Esc) while the helper wrote: nothing is added, and nothing drawn.
      if (!box.open) return
      setBusy(t`正在保存…`)
      try {
        const body = { name: called, kind, tags: tags.value.trim() }
        if (mood) spriteTaken(cardId, await api(`/api/cards/${cardId}/closet/${member.id}/moods/${mood.id}`, { method: 'PUT', body }))
        else {
          const view = await api(`/api/cards/${cardId}/closet/${member.id}/moods`, { method: 'POST', body: { ...body, ...(picture ? { image: picture } : {}), to: others.filter(other => other.tick.checked).map(other => other.id) } })
          spriteTaken(cardId, view)
          if (draw && box.open) drawFace(cardId, entry, view.moodId)
        }
      } finally {
        setBusy('')
      }
      box.close()
      if (draw) renderLibrary()
    }
    async function remove() {
      if (!confirm(t`删除${entry.name}的「${mood.name}」？它的图（每套衣服的也算）一起删。`)) return
      spriteTaken(cardId, await api(`/api/cards/${cardId}/closet/${member.id}/moods/${mood.id}`, { method: 'DELETE' }))
      box.close()
    }
    setPicked('')
    box.addEventListener('close', () => box.remove())
    box.append(
      el('h2', { text: title }),
      el('label', {}, [t`名字`, name]),
      el('div', { class: 'row' }, [seg]),
      about,
      el('label', {}, [t`画成什么样（中文就行；不写就按名字画）`, words]),
      el('div', { class: 'row' }, [writeButton]),
      tagBox,
      ...(mood
        ? [el('p', { class: 'hint', text: t`改了样子以后，要重画图才会变。` })]
        : [
            picked,
            others.length ? el('details', { class: 'vn-mood-to' }, [el('summary', { text: t`也加给别人` }), el('div', { class: 'vn-mood-others' }, others.map(other => el('label', {}, [other.tick, el('span', { text: other.name })])))]) : '',
            el('p', { class: 'hint', text: t`有图以后，故事里才会用到。` }),
          ]),
      buttons,
    )
    document.body.append(box)
    box.showModal()
    if (!mood) name.focus()
  }

  /**
   * Someone's other clothes (衣柜): a 立绘 of each, drawn from the usual one or uploaded, and the way to the 换装间, which
   * is there for someone with only the usual clothes too.
   */
  function outfitRow(cardId, entry, member, canDraw, kept = {}, slot = '') {
    const closet = act(t`换装间`, () => openCloset({ cardId, entryId: member.id }), { title: t`看${entry.name}穿每一套的样子，加新的一套，换上` })
    if (!member.wardrobe?.length) return el('div', { class: 'row vn-faces-none' }, [el('span', { class: 'muted small', text: t`衣服：只有平时这一套` }), closet])
    // 卡的画风: in another of the card's styles, that style's outfits (uploaded, not drawn); one it has not shows the card's own.
    const all = cast.outfits.get(cardId)?.[member.id] ?? {}
    const drawn = slot ? Object.fromEntries(Object.entries(all).map(([id, picture]) => [id, stylesOf(picture)[slot]]).filter(([, picture]) => picture)) : all
    const queued = id => art.jobs.get(cardId)?.key === `outfit:${member.id}:${id}` || (art.queue.get(cardId) ?? []).some(job => job.key === `outfit:${member.id}:${id}`)
    const at = outfit => `/api/cards/${cardId}/sprites/${member.id}/outfits/${outfit.id}`
    const cells = member.wardrobe.map(outfit => {
      const has = drawn[outfit.id]
      const picture = el('div', { class: 'vn-face-pic' }, [el('span', { class: 'muted small', text: queued(outfit.id) ? '…' : '—' })])
      const showing = has ?? (slot ? all[outfit.id] : null)
      if (showing) cutPicture(`/api/sprites/${cardId}/${showing.file}`).then(src => src && picture.replaceChildren(zoomable(el('img', { src, alt: '' }), t`${entry.name} · ${outfit.name}`)))
      const faces = Object.keys(cast.closets.get(cardId)?.dressed?.[member.id]?.[outfit.id] ?? {}).length
      return el('div', { class: 'vn-face', 'data-art': artKeys(`outfit:${member.id}:${outfit.id}`, `live:${member.id}:outfit:${outfit.id}`) }, [picture, el('span', { class: 'small' }, [outfit.name, faces ? el('span', { class: 'muted vn-face-kind', text: t`表情 ${faces}` }) : null]), el('div', { class: 'vn-face-tools' }, [
        // With no tags yet the server has the helper write them from the name first.
        slot ? null : act(has ? t`重画` : t`画`, () => drawOutfit(cardId, entry, outfit), { disabled: !canDraw || queued(outfit.id), title: !canDraw ? t`先画或上传立绘（或在名单里放人设图）` : outfit.tags ? t`在平时的立绘上只换衣服` : t`还没写这套的样子：辅助模型先按名字写好再画` }),
        act(t`传`, async () => {
          const file = await pickPicture()
          if (!file) return
          takeSprites(cardId, await api(at(outfit), { method: 'PUT', body: { image: await asPng(file), ...(slot ? { style: slot } : {}) } }))
          renderLibrary()
        }, { title: t`上传这一套的立绘`, disabled: Boolean(slot && !all[outfit.id]) }),
        has && !slot ? liveMade().button({ cardId, entryId: member.id, kind: 'outfit', key: outfit.id, name: entry.name, label: outfit.name }, { small: true }) : null,
        has ? act('×', async () => {
          if (!mayDrop(cardId, has, slot, entry.name, outfit.name)) return
          takeSprites(cardId, await api(`${at(outfit)}${slot ? `?style=${encodeURIComponent(slot)}` : ''}`, { method: 'DELETE' }))
          renderLibrary()
        }, { title: t`删除这一套的立绘`, danger: true }) : null,
      ])])
    })
    const missing = slot ? [] : member.wardrobe.filter(outfit => !drawn[outfit.id] && !queued(outfit.id))
    return el('div', { class: 'vn-faces' }, [
      el('div', { class: 'row vn-faces-head' }, [
        el('span', { class: 'muted small', text: t`衣柜 ${member.wardrobe.filter(outfit => drawn[outfit.id]).length}/${member.wardrobe.length}` }),
        el('span', { class: 'row' }, [
          closet,
          slot ? null : act(t`画齐衣柜`, () => {
            for (const outfit of missing) drawOutfit(cardId, entry, outfit)
            renderLibrary()
          }, { disabled: !canDraw || !missing.length, title: t`在平时的立绘上只换衣服，缺的 ${missing.length} 套一套一套画` }),
        ]),
      ]),
      el('div', { class: 'vn-face-grid' }, cells),
      // Each outfit's old pictures, and those of its own faces after it.
      oldRow(cardId, member.wardrobe.flatMap(outfit => [
        ...keptItems(cardId, kept[`outfit:${member.id}:${outfit.id}`], outfit.name),
        ...[...EXPRESSIONS, ...moodsOf(cardId, member.id).map(mood => mood.id)].flatMap(face => keptItems(cardId, kept[`dressed:${member.id}:${outfit.id}:${face}`], t`${outfit.name}·${faceName(cardId, member.id, face)}`)),
      ]), t`旧衣服`, view => spriteTaken(cardId, view)),
    ])
  }

  // ─── 导入表情包: a SillyTavern expression pack, read in the page ──────────
  // The pack being looked at before 导入: { cardId, memberId, packs, choice, load, replace, urls, busy, own, shown }.
  // own: pictures that fit none of the eight, by path → { on, name }: ticked, kept as a 表情 of the person's own (plans/85);
  // shown: how many of those are on show (a pack may have hundreds).
  let pack = null

  /** Files from the player: pictures, or a zip of them. */
  const pickFiles = () => new Promise(resolve => {
    const input = el('input', { type: 'file', multiple: true, accept: '.zip,application/zip,application/x-zip-compressed,image/png,image/jpeg,image/webp,image/gif' })
    input.addEventListener('change', () => resolve([...input.files]))
    input.click()
  })
  const inflateRaw = async data => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())
  const PICTURE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }

  /** Reads the pack the player picks and shows it against the expressions; nothing is kept until 导入. */
  async function importPack(cardId, entry, member) {
    const files = await pickFiles()
    if (!files.length) return
    // Each picture's path in the pack → its bytes, read when shown or taken.
    const load = new Map()
    for (const file of files) {
      if (/\.zip$/i.test(file.name)) {
        // The zip reader loads when a pack is first read.
        const { zipData, zipEntries } = await import('/shared/zip.js')
        const bytes = new Uint8Array(await file.arrayBuffer())
        let entries
        try {
          entries = zipEntries(bytes)
        } catch {
          throw new Error(t`读不出「${file.name}」：不是 zip 文件，或者是分卷、zip64 的`)
        }
        for (const item of entries) {
          const type = PICTURE_TYPES[item.name.split('.').pop().toLowerCase()]
          if (type) load.set(item.name, async () => new Blob([await zipData(bytes, item, inflateRaw)], { type }))
        }
      } else if (PACK_PICTURE.test(file.name)) load.set(file.name, async () => file)
    }
    const known = packFaces([...load.keys()])
    // The folders with nothing by a name of the eight (坏笑.png, 抱臂.png) after them: all of it may still be kept as the person's own.
    const inKnown = new Set(known.flatMap(item => [...Object.values(item.faces), ...item.unused]))
    const packs = [...known, ...unknownPacks([...load.keys()].filter(file => !inKnown.has(file)))]
    if (!packs.length) return toast(t`里面没有图片：要 PNG、JPG、WebP 或 GIF`, 7000)
    // A pack of several people: the folder named after this one, else the fullest.
    const keys = new Set([entry.name, ...(entry.keys ?? [])].map(normalizePlace).filter(Boolean))
    const choice = Math.max(0, (known.length ? known : packs).findIndex(item => keys.has(normalizePlace(item.folder.split('/').pop()))))
    closePack()
    pack = { cardId, memberId: member.id, packs, choice, load, replace: true, urls: new Map(), busy: '', own: new Map(), shown: PACK_OWN_SHOWN }
    renderLibrary()
  }

  const PACK_OWN_SHOWN = 24
  /** The pictures of a pack with no name of the eight, by folder as packFaces gives them, the fullest folder first. */
  function unknownPacks(files) {
    const folders = new Map()
    for (const file of files) {
      if (/(^|\/)(__MACOSX|\.)/.test(file)) continue
      const folder = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : ''
      folders.set(folder, [...(folders.get(folder) ?? []), file])
    }
    return [...folders].map(([folder, unused]) => ({ folder, faces: {}, unused })).sort((a, b) => b.unused.length - a.unused.length)
  }

  /** What a pack's picture would be called as a 表情 of someone's own: its file's name without their own in front (沈念念_坏笑.png → 坏笑). */
  function packOwnName(entry, path) {
    const words = path.split('/').pop().replace(PACK_PICTURE, '').split(/[-_.\s]+/).filter(Boolean)
    const keys = new Set([entry.name, ...(entry.keys ?? [])].map(normalizePlace).filter(Boolean))
    if (words.length > 1 && keys.has(normalizePlace(words[0]))) words.shift()
    return cleanMoodName(words.join(' '))
  }

  function closePack() {
    for (const url of pack?.urls.values() ?? []) url.then(src => src && URL.revokeObjectURL(src))
    pack = null
  }

  /** A picture of the pack to show: its object URL (made once), or null when it cannot be read. */
  function packUrl(path) {
    if (!pack.urls.has(path)) pack.urls.set(path, pack.load.get(path)().then(blob => URL.createObjectURL(blob)).catch(() => null))
    return pack.urls.get(path)
  }

  /** The pack against someone's expressions: which picture each takes, 导入 to keep them. */
  function packView(cardId, entry, member) {
    const current = pack.packs[pack.choice]
    const cells = EXPRESSIONS.map(name => {
      const path = current.faces[name]
      const picture = el('div', { class: 'vn-face-pic' }, [el('span', { class: 'muted small', text: path ? '…' : '—' })])
      if (path) packUrl(path).then(src => src && picture.replaceChildren(el('img', { src, alt: '' })))
      const off = !path || (name === 'neutral' && !pack.replace)
      return el('div', { class: `vn-face${off ? ' off' : ''}` }, [
        picture,
        el('span', { class: 'small', text: name === 'neutral' ? t`立绘` : FACE_LABEL[name] }),
        el('span', { class: 'muted small vn-pack-file', text: path ? path.split('/').pop() : t`包里没有`, title: path ?? '' }),
      ])
    })
    const taken = Object.keys(current.faces).filter(name => name !== 'neutral' || pack.replace)
    const ownPicked = () => current.unused.filter(path => pack.own.get(path)?.on)
    const go = act('', () => takePack(cardId, entry, member))
    go.classList.add('primary')
    pack.go = go
    // Said in place as one is ticked: the list drawn again would lose where it was scrolled to and the name being typed.
    const count = () => {
      const n = taken.length + ownPicked().length
      Object.assign(go, { textContent: pack.busy || t`导入 ${n} 张`, disabled: Boolean(pack.busy) || !n })
    }
    count()
    const folders = pack.packs.length > 1
      ? el('select', { 'aria-label': t`用包里哪个文件夹`, onchange: event => {
        pack.choice = Number(event.target.value)
        renderLibrary()
      } }, pack.packs.map((item, i) => el('option', { value: String(i), selected: i === pack.choice, text: Object.keys(item.faces).length ? t`${item.folder || t`最外层`}（${Object.keys(item.faces).length} 个表情）` : t`${item.folder || t`最外层`}（${item.unused.length} 张图）` })))
      : null
    const replace = el('input', { type: 'checkbox', checked: pack.replace })
    replace.addEventListener('change', () => {
      pack.replace = replace.checked
      renderLibrary()
    })
    // What fits none of the eight: ticked, kept as this one's own 表情 under the name written there.
    const ownCells = current.unused.slice(0, pack.shown).map(path => {
      const kept = pack.own.get(path) ?? { on: false, name: packOwnName(entry, path) }
      pack.own.set(path, kept)
      const file = path.split('/').pop()
      const picture = el('span', { class: 'vn-face-pic' }, [el('span', { class: 'muted small', text: '…' })])
      packUrl(path).then(src => picture.replaceChildren(src ? el('img', { src, alt: '' }) : el('span', { class: 'muted small', text: '—' })))
      const tick = el('input', { type: 'checkbox', checked: kept.on, 'aria-label': t`留下「${file}」` })
      const name = el('input', { type: 'text', value: kept.name, maxlength: String(MOOD_NAME_MAX), 'aria-label': t`「${file}」叫什么`, title: path })
      const cell = el('div', { class: `vn-face vn-pack-own${kept.on ? '' : ' off'}` }, [el('label', { title: path }, [picture, tick]), name])
      const set = on => {
        kept.on = tick.checked = on
        cell.classList.toggle('off', !on)
        count()
      }
      tick.addEventListener('change', () => set(tick.checked))
      name.addEventListener('input', () => {
        kept.name = name.value
        if (!kept.on) set(true)
      })
      return cell
    })
    const hidden = current.unused.length - ownCells.length
    const matched = Object.keys(current.faces).length > 0
    return el('div', { class: 'vn-faces vn-pack' }, [
      el('div', { class: 'row vn-faces-head' }, [el('b', { class: 'small', text: t`从表情包导入` }), folders]),
      matched ? el('div', { class: 'vn-face-grid' }, cells) : null,
      !matched
        ? null
        : current.faces.neutral
          ? el('label', { class: 'vn-pack-replace small' }, [replace, el('span', { text: t`包里的 neutral 当立绘（换掉现在的；表情和立绘出自同一套，换表情时才不跳）` })])
          : el('p', { class: 'muted small', text: t`包里没有 neutral：平静时还用现在的立绘。` }),
      ownCells.length ? el('p', { class: 'muted small', text: matched ? t`没对上的 ${current.unused.length} 张：勾上的存成${entry.name}自己的表情，名字可以改。` : t`图片没有按情绪命名，对不上自带的表情：勾上的存成${entry.name}自己的表情，名字可以改。` }) : null,
      ownCells.length ? el('div', { class: 'vn-face-grid' }, ownCells) : null,
      hidden ? act(t`再看 ${Math.min(hidden, PACK_OWN_SHOWN)} 张`, () => {
        pack.shown += PACK_OWN_SHOWN
        renderLibrary()
      }) : null,
      el('div', { class: 'row' }, [go, act(t`取消`, () => {
        closePack()
        renderLibrary()
      })]),
    ])
  }

  /**
   * The ticked pictures that fit none of the eight, as they are to be kept: [[the mood already of that name's id or '',
   * path, name]]. Refused before anything is taken when one has no name, or one another has, or they are too many.
   */
  function ownJobs(cardId, member, current) {
    const moods = moodsOf(cardId, member.id)
    const jobs = current.unused.filter(path => pack.own.get(path)?.on).map(path => {
      const name = cleanMoodName(pack.own.get(path).name)
      if (!name) throw new Error(t`「${path.split('/').pop()}」还没起名字`)
      if (Object.entries(FACE_LABEL).some(([key, label]) => name === label || name === key)) throw new Error(t`「${name}」是自带的表情，换个名字`)
      return [moodNamed(moods, name)?.id ?? '', path, name]
    })
    const names = jobs.map(([, , name]) => name.replace(/\s+/g, '').toLowerCase())
    const twice = jobs.find((_, i) => names.indexOf(names[i]) !== i)
    if (twice) throw new Error(t`有两张都叫「${twice[2]}」，改一个`)
    if (moods.length + jobs.filter(([id]) => !id).length > MOODS_MAX) throw new Error(t`自己加的表情和动作最多 ${MOODS_MAX} 个，少勾几张`)
    return jobs
  }

  /** 导入: the pack's pictures become this one's 立绘 and expressions, one at a time, then those ticked their own. */
  async function takePack(cardId, entry, member) {
    const mine = pack
    const current = mine.packs[mine.choice]
    const own = ownJobs(cardId, member, current)
    const jobs = [...Object.entries(current.faces).filter(([name]) => name !== 'neutral' || mine.replace), ...own]
    try {
      for (const [i, [name, path, called]] of jobs.entries()) {
        mine.busy = t`导入中 ${i + 1}/${jobs.length}`
        if (mine.go) Object.assign(mine.go, { textContent: mine.busy, disabled: true })
        const image = await asPng(await mine.load.get(path)())
        if (called && !name) {
          takeSprites(cardId, await api(`/api/cards/${cardId}/closet/${member.id}/moods`, { method: 'POST', body: { name: called, kind: 'face', image } }))
          continue
        }
        const url = name === 'neutral' ? `/api/cards/${cardId}/sprites/${member.id}` : `/api/cards/${cardId}/sprites/${member.id}/expressions/${name}`
        takeSprites(cardId, await api(url, { method: 'PUT', body: { image } }))
      }
    } finally {
      mine.busy = ''
    }
    if (pack === mine) closePack()
    cast.none.clear()
    renderLibrary()
    toast(t`${entry.name}：导入了 ${jobs.length} 张`)
  }

  // ─── 用辅助模型判断表情: one small request per finished reply ──────────
  // reply key → expression (or null) per step.
  const faceLabels = new Map()
  const labelling = new Set()

  /**
   * The 表情 and 动作 of their own the helper may give the speakers: { speaker: [{ id, name }] }, those with a picture in
   * what each wears now (another would show their plain picture, worse than one of the eight).
   */
  async function moodsShown(cardId, speakers) {
    await spritesOf(cardId)
    const out = {}
    // The chat left for another card's meanwhile: its names are not these.
    for (const entry of state.cardId === cardId ? state.names : []) {
      if (!speakers.has(entry.name) || !entry.moods?.length) continue
      const has = picturesOf(spritesView(cardId), entry.id)
      const outfit = wornNow(cardId).get(entry.id) ?? ''
      const shown = entry.moods.filter(mood => pictureChosen(has, { outfit, face: mood.id })?.key === mood.id)
      if (shown.length) out[entry.name] = shown.map(({ id, name }) => ({ id, name }))
    }
    return out
  }

  /** The latest reply's lines labelled by the helper (when switched on), once; the stage redraws with them. */
  async function labelFaces() {
    const key = state.key
    const choice = stageOf(state.cardId)
    if (!prefs.faceHelper || choice.off || !state.on || state.streaming || !state.node || !key || faceLabels.has(key) || labelling.has(key)) return
    const stands = name => isActor(name) && (!choice.manual || (choice.fixed ?? []).includes(name))
    // Lines the model marked (【名字|表情】) already say.
    // (one of their own that shows as nothing in these clothes does not: stageAt passes it over too).
    const shows = facesShown(state.cardId)
    const says = step => step.expression && (!MOOD_ID.test(step.expression) || shows(step.speaker, step.expression))
    const lines = state.steps.map(step => (step.type === 'line' && step.kind === 'dialogue' && step.speaker && !says(step) && stands(step.speaker) ? { speaker: step.speaker, text: step.plain } : null))
    if (!lines.some(Boolean)) return
    labelling.add(key)
    try {
      const moods = await moodsShown(state.cardId, new Set(lines.filter(Boolean).map(line => line.speaker)))
      const { labels } = await api('/api/vn/expressions', { method: 'POST', body: { lines, auto: true, ...(Object.keys(moods).length ? { moods } : {}) } })
      // One person's own given to another's line says nothing: that line goes by the narration, as an unlabelled one.
      const theirs = (label, i) => !MOOD_ID.test(label ?? '') || moods[lines[i]?.speaker]?.some(mood => mood.id === label)
      faceLabels.set(key, Array.isArray(labels) ? labels.map((label, i) => (theirs(label, i) ? label : null)) : [])
      if (faceLabels.size > 40) faceLabels.delete(faceLabels.keys().next().value)
      if (state.key === key) drawStage()
    } catch (error) {
      toldOnce('toldFaceHelper', t`辅助模型没能标表情（${error.message}），这一轮按叙述判断。`)
      faceLabels.set(key, [])
    } finally {
      labelling.delete(key)
    }
  }

  // ─── Backlog ───────────────────────────────────────────────────────
  /** One line as the text box shows it (its quotes and 【】 coloured), the speaker's name before it. */
  function logRow(step, extra = {}) {
    const speaker = step.speaker
    const row = el('div', { class: ['vn-log-line', `vn-log-${step.kind}`, extra.class].filter(Boolean).join(' '), html: renderStory(step.text) })
    markSpeech(row)
    const name = speaker ? el('b', { 'data-who': whoIs(speaker), style: `--who: ${hueOf(speaker)}`, text: t`${shownName(speaker)}：` }) : null
    if (name) (row.querySelector('p') ?? row).prepend(name)
    return row
  }

  /** The story in rounds: a turn and the reply to it. The opening is a round with no turn. */
  function roundsOf(chat) {
    const rounds = []
    let turn = 0
    for (const node of chat?.path ?? []) {
      // A book's chapters read before come without their text: they are in its 目录.
      if (node.away) turn += node.role === 'user' ? 1 : 0
      else if (node.role === 'user') rounds.push({ turn: ++turn, user: node, reply: null })
      else if (node.role === 'assistant' && rounds.at(-1) && !rounds.at(-1).reply) rounds.at(-1).reply = node
      else if (node.role === 'assistant') rounds.push({ turn, user: null, reply: node })
    }
    return rounds
  }

  const roundName = round => (round.turn ? t`第 ${round.turn} 轮` : t`开场`)

  /** A round in the 回看's list: its number and, when the player wrote it, what they did. */
  function roundLabel(round) {
    const action = round.user && !round.user.auto ? wordsOrPictures(round.user).trim() : ''
    return action ? `${roundName(round)} · ${action.length > LOG_ACTION ? `${action.slice(0, LOG_ACTION)}…` : action}` : roundName(round)
  }

  /** Whether a turn's words are one of the choices of the reply before it: a roll or a fight only comes from one. */
  function fromChoices(chat, user, before) {
    if (user.check || user.battle) return true
    return Boolean(before) && (display(chat, before, true).choices ?? []).includes(user.text.trim())
  }

  /** What the player did, marked as picked or written. */
  function actionRow(chat, user, before, userName) {
    const picked = fromChoices(chat, user, before)
    return el('div', { class: `vn-log-action ${picked ? 'picked' : 'written'}` }, [
      el('span', { class: 'vn-log-action-tag', text: picked ? t`${userName} · 选项` : t`${userName} · 自己写` }),
      deps.pictureRow(chat, user),
      el('span', { class: 'vn-log-action-text', text: user.text }),
    ])
  }

  /**
   * A round as the 回看 shows it: what the player did and what came of it, the story, what it changed.
   * `now`: the reply on screen, as far as it has been read, each line a way back to it.
   */
  function roundRows(chat, round, now, userName) {
    const rows = turnRows(chat, round, userName)
    let place = null
    const placeRow = step => {
      if (step.where?.place && step.where.place !== place) rows.push(el('p', { class: 'vn-log-scene', text: (place = step.where.place) }))
    }
    if (now) {
      state.steps.slice(0, Math.max(state.seen, state.index) + 1).forEach((step, i) => {
        if (step.type !== 'line') return
        placeRow(step)
        const row = logRow(step, { class: `vn-log-current${i === state.index ? ' here' : ''}` })
        row.addEventListener('click', () => {
          closeLog()
          state.index = i
          showStep(false)
        })
        rows.push(row)
      })
    } else if (round.reply) {
      for (const step of storyLines(chat, round.reply)) {
        placeRow(step)
        rows.push(logRow(step))
      }
    }
    // Not what the reply on screen changed before it has come to that.
    const notes = round.reply && (!now || state.reached === state.key) ? changesOf(chat, round.reply) : []
    if (notes.length) rows.push(noteChips(el, notes))
    return rows
  }

  /** The rounds as 回看 and 全文 count them: the one being written last, each `now` when it is the reply on screen. */
  function readingRounds(chat) {
    const rounds = roundsOf(chat)
    const job = live()
    if (state.streaming) rounds.push({ turn: (rounds.at(-1)?.turn ?? 0) + 1, user: { text: job?.echo ?? '', auto: !job?.echo }, reply: null, live: true })
    const latestId = state.node?.id ?? latestReply(chat)?.id
    return rounds.map((round, i) => ({ ...round, before: rounds[i - 1]?.reply ?? null, name: roundName(round), label: roundLabel(round), now: Boolean(round.live) || (!state.streaming && round.reply?.id === latestId) }))
  }

  /** What the player did in a round and what came of it, over its story. */
  function turnRows(chat, round, userName) {
    const rows = []
    if (round.user && !round.user.auto) rows.push(actionRow(chat, round.user, round.before, userName))
    const results = round.live ? [live()?.outcome].filter(Boolean) : deps.turnResults?.(round.user) ?? []
    for (const { tier, text } of results) rows.push(el('p', { class: `vn-log-result ${tier}`, text }))
    return rows
  }

  /**
   * 全文 of a round: what the player did (`head`), and the reply as the transcript draws it (app.js replyPage, `draw`)
   * with what it changed under it; one still being written as its words so far (`html`). `sign` changes with what it shows.
   */
  function pageOf(round) {
    const chat = getChat()
    const head = () => turnRows(chat, round, shownName(chat?.names?.user || '你')) // i18n-ignore: the default player name
    if (round.live) return { head, html: () => deps.liveStory(chat, live()?.text ?? ''), sign: 'live' }
    const node = round.reply
    if (!node) return { head, draw: () => null, sign: '' }
    return {
      head,
      nodeId: node.id,
      sign: JSON.stringify([node.id, node.raw ?? node.text, isGenerating(), node.media?.images?.length ?? 0, round.now]),
      draw: () => {
        const article = deps.replyPage(chat, node)
        const notes = changesOf(chat, node)
        const told = article.querySelector(':scope > .game-changes')
        const chips = notes.length ? noteChips(el, notes) : null
        if (chips && told) told.replaceWith(chips)
        else if (chips) article.querySelector(':scope > .msg-body')?.after(chips)
        return article
      },
    }
  }

  /** A round's ⋯ in the 回看, when plugins or the card put something in its messages' menu. */
  function ownMenu(round) {
    const nodes = [round.reply, round.user].filter(node => node && !round.live && !node.auto)
    const entries = () => nodes.flatMap(node => deps.messageMenu?.(node) ?? [])
    if (!entries().length) return null
    const button = control('⋯', t`插件加的功能`, () => deps.openSheet(button, entries(), roundName(round)))
    button.classList.add('vn-log-own')
    return button
  }

  /** The story by rounds, with a way to any of them. The latest are drawn at once, the others as they come near. */
  function openLog() {
    setAuto(false)
    // The input box would cover its foot.
    compose(false)
    const chat = getChat()
    const userName = shownName(chat?.names?.user || '你') // i18n-ignore: the default player name
    const rounds = readingRounds(chat)
    const sections = rounds.map(round => el('section', { class: 'vn-log-round' }, [el('div', { class: 'vn-log-divider' }, [el('span', { text: roundName(round) }), ownMenu(round)])]))
    const fill = i => {
      const section = sections[i]
      if (!section || section.dataset.filled) return
      section.dataset.filled = 'yes'
      section.append(...roundRows(chat, rounds[i], rounds[i].now, userName))
    }
    const body = el('div', { class: 'vn-log-body' }, sections.length ? sections : [el('p', { class: 'vn-waiting', text: t`还没有内容` })])
    const jump = el('select', { class: 'vn-log-jump', 'aria-label': t`跳到某一轮` }, rounds.map((round, i) => el('option', { value: String(i), text: roundLabel(round) })))
    const goTo = i => {
      const at = Math.max(0, Math.min(i, sections.length - 1))
      fill(at)
      sections[at]?.scrollIntoView({ block: 'start' })
      jump.value = String(at)
    }
    jump.addEventListener('change', () => goTo(Number(jump.value)))
    // The list says which round is at the top of what is being read.
    let watching = 0
    body.addEventListener('scroll', () => {
      if (watching) return
      watching = requestAnimationFrame(() => {
        watching = 0
        const top = body.getBoundingClientRect().top + LOG_TOP
        const at = sections.findLastIndex(section => section.getBoundingClientRect().top <= top)
        jump.value = String(Math.max(0, at))
      })
    })
    const nav = el('span', { class: 'vn-log-nav' }, [
      control('‹', t`上一轮`, () => goTo(Number(jump.value) - 1)),
      jump,
      control('›', t`下一轮`, () => goTo(Number(jump.value) + 1)),
      control(t`最新`, t`回到最新一轮`, () => goTo(sections.length - 1)),
    ])
    logBox.replaceChildren(
      el('div', { class: 'vn-log-head' }, [page.tabs('log'), sections.length ? nav : null, control(t`关闭`, t`Esc`, () => closeLog())]),
      body,
    )
    logBox.hidden = false
    root.classList.add('reading-log')
    for (let i = Math.max(0, sections.length - LOG_REPLIES); i < sections.length; i++) fill(i)
    state.logWatch?.disconnect()
    state.logWatch = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) fill(sections.indexOf(entry.target))
    }, { root: body, rootMargin: LOG_AHEAD })
    for (const section of sections) state.logWatch.observe(section)
    const here = body.querySelector('.here')
    if (here) here.scrollIntoView({ block: 'center' })
    else body.scrollTop = body.scrollHeight
    jump.value = String(Math.max(0, sections.length - 1))
  }

  function closeLog() {
    logBox.hidden = true
    root.classList.remove('reading-log')
    state.logWatch?.disconnect()
  }

  // ─── Input ─────────────────────────────────────────────────────────
  root.addEventListener('click', event => {
    if (root.classList.contains('bare')) {
      root.classList.remove('bare')
      return
    }
    if (event.target.closest('button, a, input, select, textarea, details, iframe, .vn-log, .vn-panel, .vn-pop, .vn-menu, .vn-controls, .vn-end, .vn-corner, .vn-corner-right, .vn-box-grip, .vn-cg')) return
    if (String(getSelection?.() ?? '').trim()) return
    // A click beside the settings menu closes it, without reading on.
    if (!pop.hidden) return closePop()
    advance()
  })
  root.addEventListener('wheel', event => {
    if (event.deltaY < 0 && logBox.hidden && cgView.hidden && !(flowing() && lineBox.scrollTop > 0 && lineBox.contains(event.target)) && !event.target.closest('.vn-panel, .vn-pop, .vn-log')) openLog()
  }, { passive: true })
  // A finger up the text box opens 全文 (a phone has no button for it there); words that can still scroll scroll.
  let pull = null
  box.addEventListener('touchstart', event => {
    const at = event.touches[0]
    const more = [lineBox, box].some(one => one.scrollHeight - one.scrollTop - one.clientHeight > 2 && getComputedStyle(one).overflowY !== 'visible')
    pull = event.touches.length === 1 && !more && !event.target.closest('button') ? { x: at.clientX, y: at.clientY } : null
  }, { passive: true })
  box.addEventListener('touchend', event => {
    const [from, at] = [pull, event.changedTouches[0]]
    pull = null
    if (from && from.y - at.clientY > PULL && Math.abs(at.clientX - from.x) < from.y - at.clientY) page.open()
  }, { passive: true })
  lineBox.addEventListener('click', event => {
    const option = event.target.closest('.choice')
    if (!option) return
    event.stopPropagation()
    fill(option.dataset.choice)
    compose(true)
  })

  document.addEventListener('keydown', event => {
    if (!state.on || root.hidden) return
    const target = event.target
    // Ctrl held: 快进 for as long as it is.
    if (event.key === 'Control' && !event.repeat && menu.hidden && logBox.hidden && !page.isOpen() && cgView.hidden && !target?.closest?.('input, textarea, select, [contenteditable="true"]') && !document.querySelector('dialog[open], .pop-menu')) {
      state.holding = true
      setSkipping(true)
      return
    }
    if (event.key === 'Escape') {
      // A window over the mode closes by itself: what is under it stays.
      if (document.querySelector('dialog[open]')) return
      // The commands listed over the input box take it themselves (slash-list.js).
      if (target?.id === 'input' && document.querySelector('#slash-list:not([hidden])')) return
      if (page.isOpen()) return page.close()
      if (!pop.hidden) return closePop()
      if (!cgView.hidden) return leaveCg()
      if (!logBox.hidden) return closeLog()
      if (!menu.hidden && target?.id !== 'input') return hideMenu()
      if (stage.classList.contains('vn-full') && target?.id !== 'input') return setFull(false)
      if (root.classList.contains('bare')) return root.classList.remove('bare')
      if (stage.classList.contains('vn-compose') && target?.id === 'input') return compose(false)
      return
    }
    if (target?.closest?.('input, textarea, select, [contenteditable="true"]') || event.isComposing) return
    if (event.ctrlKey || event.metaKey || event.altKey) {
      // Ctrl+K: the backlog here, not the chat history behind.
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (page.isOpen()) page.close()
        if (logBox.hidden) openLog()
        else closeLog()
      }
      return
    }
    if (document.querySelector('dialog[open], .pop-menu')) return
    if ((event.key === ' ' || event.key === 'Enter') && target?.closest?.('button, a, summary, [role="button"]')) return
    const key = event.key
    // 全文: the keys scroll it, ←/→ go through the rounds; nothing reads on underneath.
    if (page.isOpen()) return page.key(event)
    // Over the pictures: ←/→ go through them, G is the gallery; nothing reads on underneath.
    if (!cgView.hidden) {
      if ((key === 'ArrowLeft' || key === 'ArrowRight') && state.cgStep) {
        event.preventDefault()
        state.cgStep(key === 'ArrowLeft' ? -1 : 1)
      } else if ((key === ' ' || key === 'Enter' || key === 'PageDown') && state.cgNext) {
        event.preventDefault()
        state.cgNext()
      } else if (key === 'g' || key === 'G') openGallery(state.cgAt)
      else if (state.cgZoom && (key === '+' || key === '=' || key === '-' || key === '_' || key === '0')) {
        // + − bigger and smaller, 0 whole again.
        event.preventDefault()
        if (key === '0') state.cgZoom.fit()
        else state.cgZoom.zoomBy(key === '+' || key === '=' ? 1.25 : 0.8)
      }
      return
    }
    if (key === 'g' || key === 'G') return openGallery()
    if (key === 'F5' || key === 'F9') {
      event.preventDefault()
      return key === 'F5' ? saves.quickSave() : saves.quickLoad()
    }
    if (key === ' ' || key === 'Enter' || key === 'ArrowRight' || key === 'PageDown') {
      event.preventDefault()
      if (!logBox.hidden || !cgView.hidden) return
      if (root.classList.contains('bare')) root.classList.remove('bare')
      advance()
    } else if (key === 'ArrowLeft' || key === 'PageUp') {
      event.preventDefault()
      back()
    } else if (!menu.hidden && /^[1-9]$/.test(key)) {
      // The menu's numbers pick a choice.
      const choice = currentChoices()[Number(key) - 1]
      const gate = deps.pendingGate()
      if (gate && !isGenerating()) {
        if (key === '1') (gate.kind === 'check' ? throwDie : intoFight)()
        else if (key === '2' && (gate.choice || gate.leavable)) leaveFight()
        else if (key === '3' && gate.choice) dropFight()
        else if (key === (gate.choice ? '4' : '2') && gate.quick) quickFight()
      } else if (choice && !isGenerating()) pick(choice)
    } else if (key === 'a' || key === 'A') setAuto(!state.auto)
    else if (key === 'h' || key === 'H') root.classList.toggle('bare')
    else if (key === 'l' || key === 'L') (logBox.hidden ? openLog() : closeLog())
    else if (key === 'r' || key === 'R') page.open()
    else if (key === 'o' || key === 'O') (menu.hidden ? showMenu() : hideMenu())
    else if ((key === 'i' || key === 'I') && deps.rulesRunning()) deps.openBag()
    else if ((key === 't' || key === 'T') && getChat()?.book) deps.openBook?.()
    else if (key === 'f' || key === 'F') toggleFullscreen()
  }, { capture: true })

  const letGo = () => {
    if (!state.holding) return
    state.holding = false
    setSkipping(false)
  }
  document.addEventListener('keyup', event => {
    if (event.key === 'Control') letGo()
  })
  window.addEventListener('blur', letGo)

  /** Leaving the mode: nothing keeps running. */
  function leave() {
    plotEnd.hidden = true
    setHero('')
    cancelTyping()
    setSkipping(false)
    drawWait(null)
    setAuto(false)
    compose(false)
    hideMenu()
    voice.hidden = true
    if (stage.classList.contains('vn-full')) setFull(false)
    closePanel()
    closePop()
    closeLog()
    page.close()
    closeCg()
    clearStage()
    if (state.reading) deps.stopReading?.()
    setReading(false)
    state.readId = null
    readAhead()
    deps.quietSound()
    root.classList.remove('bare', 'memory', 'picturing')
    stepPicture.dataset.src = ''
    stepPicture.replaceChildren()
    chapter.classList.remove('show')
    hud.clear()
    state.key = null
    state.place = undefined
    state.day = null
  }

  /**
   * What a finished turn does in this mode (read line by line here; 配图 as
   * switched here), or null when it is off. Called once per finished turn on
   * screen, so the turn's auto save is made here too.
   */
  function turnFlags(cardId) {
    if (!isOn(cardId)) return null
    saves.autoSave()
    return { read: false, image: Boolean(prefs.image) }
  }

  // ─── 视觉小说格式: the model marks who says each line and how they look ──
  // Asked for in each turn's message while this mode is on (server/prompt.mjs dialogueFormat),
  // so switching costs no cache. On by default with the built-in preset; an imported preset
  // has its own output format, which the two could fight over, so there it waits to be switched on.

  const builtinPreset = chat => !chat?.presetId || Boolean(builtinBase(chat.presetId))
  const formatSaved = cardId => recall(FORMAT_KEY, {})[cardId]

  /** Whether the chat's next turn asks for the format. */
  function formatOn(chat) {
    const saved = formatSaved(chat?.cardId)
    return typeof saved === 'boolean' ? saved : builtinPreset(chat)
  }

  function setFormat(cardId, on) {
    remember(FORMAT_KEY, { ...recall(FORMAT_KEY, {}), [cardId]: on })
    toast(on ? t`下一轮起，模型会给每句对白标上说话人和表情` : t`下一轮起不再要求标注，说话人和表情按叙述判断`)
  }

  /** For a turn about to be sent: ask for the format (true), only offer the card's CG ('cg'), or neither? (Said once, the first time either way.) */
  function marks(chat) {
    if (!chat) return false
    // Outside the visual novel the chat shows the card's CG under the line that marks them (app.js storyHtml):
    // only those are asked for. Not read yet (a chat's first turn), asked for all the same: the server offers the
    // card's groups itself, and a card without any is offered none.
    if (!isOn(chat.cardId)) {
      const known = shownCgs(chat.cardId)
      if (known === null) {
        cgsOf(chat.cardId)
        return 'cg'
      }
      return known.some(group => !heldGroup(group)) ? 'cg' : false
    }
    const on = formatOn(chat)
    if (!on && shownCgs(chat.cardId)?.length) return 'cg'
    if (typeof formatSaved(chat.cardId) !== 'boolean') {
      if (on) toldOnce('toldFormat', t`视觉小说里，模型会给每句对白标上说话人和表情（【名字|表情】，标记本身不显示），认人、换表情更准。不想要可以在「立绘」里关掉「对白标注」。`)
      else toldOnce('toldFormatPreset', t`用导入的预设时，不要求模型标说话人和表情，免得和预设自己的格式冲突。想要更准的认人和表情，可以在「立绘」里打开「对白标注」。`)
    }
    return on
  }

  /** 做成视觉小说 (创作角色卡): this card in the mode, the 立绘 window open, and 一键备齐 with the plan's places. */
  async function makeReady(cardId, places = []) {
    // From the start: the stage shows the opening as soon as the mode is on, and its speaker has no 立绘 yet.
    art.preparing.add(cardId)
    try {
      if (!isOn(cardId)) setOn(cardId, true)
      await offerPreset(getChat())
      openLibrary('sprites')
      return await prepare(cardId, { places })
    } finally {
      art.preparing.delete(cardId)
    }
  }

  /** A reply's picture started, finished or failed: the corner says so, its seconds ticking while one is in the works. */
  let pictureClock = 0
  function picturesChanged() {
    drawChip()
    if (state.on) drawCg(getChat())
    state.cgRefresh?.()
    const busy = (deps.pictureWork?.(getChat()?.id)?.jobs.length ?? 0) > 0
    if (busy && !pictureClock) pictureClock = setInterval(picturesChanged, 1000)
    else if (!busy && pictureClock) pictureClock = clearInterval(pictureClock) ?? 0
  }

  // The turn's operations changed under the line at the end of a reply.
  const refreshEnd = () => {
    if (!state.on) return
    drawHud(getChat())
    if (state.phase === 'ended') showEnd()
  }
  const openCompose = () => {
    if (state.on) compose(true)
  }
  /** The phone's back key: what is being read over the picture closes first. */
  const closeTop = () => {
    if (!state.on) return false
    if (page.isOpen()) page.close()
    else if (!logBox.hidden) closeLog()
    else return false
    return true
  }
  drawBox()
  placeSide()
  placeHud()

  // 创作角色卡's 备齐门面图: the same pictures 做成视觉小说 gets ready, without entering the mode.
  const prepareArt = (cardId, places = [], { faces = true, skipForms = false, map = null, creation = [] } = {}) => prepare(cardId, { places, faces, skipForms, map, creation })
  /** The board's button: `state` is null for a chat without one, else { waiting, title }. */
  function showSim(state) {
    simQuick.hidden = !state
    simQuick.classList.toggle('waiting', Boolean(state?.waiting))
    if (state) simQuick.title = state.title
  }

  /** What a plugin reads of the visual novel (CicaTavern.vn.state, plans/56): on or not, the place, who stands there, the line. */
  function stateOf(chat) {
    const on = Boolean(chat) && isOn(chat.cardId) && state.on && state.chatId === chat.id
    const now = scenes.current
    return {
      on,
      scene: on && now?.cardId === chat.cardId && now.place ? { place: String(now.place), drawn: Boolean(now.scene) } : null,
      // A 表情 or 动作 of their own by its name (its id means nothing outside the card).
      sprites: on ? [...onStage.entries()].map(([name, actor]) => {
        const face = actor.box.dataset.expression ?? ''
        return { name, expression: MOOD_ID.test(face) ? faceName(state.cardId, state.names.find(entry => entry.name === name)?.id, face) : face }
      }) : [],
      line: on ? Math.max(0, state.index) : 0,
      lines: on ? state.steps.length : 0,
    }
  }

  return { openCloset, stateOf, openArtProgress: openProgress, showSim, closeCompose: () => compose(false), chapterArt, artAuto: cardId => ({ scenes: prefs.newScene === 'auto' && scenes.own.get(cardId)?.scope !== 'all', sprites: prefs.newSprite === 'auto' }), enter: cardId => setOn(cardId, true), exit: cardId => setOn(cardId, false), artIdle: cardId => !art.jobs.has(cardId) && !art.queue.get(cardId)?.length, cgsOf, cgsShown, artStyleChanged, cgSrc, render, streamed, isOn, turnFlags, marks, makeReady, prepareArt, picturesChanged, refreshEnd, compose: openCompose, drawFoe, drawSkill, pictureFor, loadPictures, fightFigures, castPicture, castFigure, livesOn, cgsChanged, wearChanged, closeTop, keepOut: article => frames.keepOut(article) }
}
