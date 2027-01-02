import { encodeAnswer } from './chat-view.mjs'
import { LOCAL_LIBS, STATIC } from './static-files.mjs'
import { sendStaticCode } from './static-code.mjs'
// Local HTTP API + static web UI. Loopback is open. LAN mode (settings or
// --listen lan) also accepts this machine's own addresses, still rejecting any
// other Host so a DNS-rebinding page cannot drive the API. A phone must present
// the access token. Mutating requests must carry X-Agent-Tavern (a custom
// header forces a CORS preflight we never approve).
import { emitTurn } from './turn-events.mjs'
import { replyActivity, replyReceipts } from './reply-activity.mjs'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import YAML from 'yaml'
import { fileURLToPath } from 'node:url'
import { asNextVersion, backfillEntryPositions, cardSummary, directCard, greetingsOf, importOwnCard, normalizeCard, parseCardFile, previousVersion, rawOfPicture, rulebookOf, sillyTavernCard, simbookOf, unwrapWorkspace, writeCardPng, cardRaw, keepCardSource } from './cards.mjs'
import { scriptsOf, notePluginWrite, onPluginWriters, useWorkshopPlugins, useWorkshopRegex, workshopWriter, chatSummary, chatView as viewOfChat, selectNode, activePath, bodyDue, rebuildPrompt, importSillyTavern, booksForCard, presetFor, playerOf, chatPicks } from './chats.mjs'
import { onSchemaProblem } from './schema.mjs'
import { cardScriptsFor, onCardScriptProblem } from './card-scripts.mjs'
import { dropInjections, injectionsOf } from './injections.mjs'
import { unpackedFileRefs, unpackedFileWords } from './file-refs.mjs'
import { compareVersions } from './update/release.mjs'
import { syncRoutes } from './routes/sync.mjs'
import { changeRoutes } from './routes/changes.mjs'
import { PLAYER, createChanges, keyParts } from './changes.mjs'
import { createLibraryWrites } from './library-writes.mjs'
import { createSync } from './sync/index.mjs'
import { TAVERN_EVENTS } from '../web/shared/th-api.js'
import { bookNames, chatBooks, parseUpdates, withChatChanges } from './frames.mjs'
import { exportPreset, importOwnPreset, normalizePreset, presetDetail } from './presets.mjs'
import { presetScriptsOf, withPresetScripts } from './preset-scripts.mjs'
import { VN_ID } from './basic.mjs'
import { DIRECT_CARD } from '../web/shared/basic.js'
import { assetIndexOf } from '../web/shared/frame-assets.js'
import { createArtStyles } from './art-styles.mjs'
import { librariesUsed } from '../web/shared/frame-libraries.js'
import { worldNeed } from '../web/shared/frame-world.js'
import { reachHost } from '../web/shared/host-window.js'
import { appVersion, featuresOf } from './edition.mjs'
import { createProxy, proxyOverride } from './proxy.mjs'
import { createEngine, DISPLAY_BATCH } from './engine.mjs'
import { waitsForRest } from './reply-end.mjs'
import { createRulebooks } from './game.mjs'
import { createSimbooks } from './sim.mjs'
import { createMusic } from './music.mjs'
import { historyOf } from './memory-write.mjs'
import { APIS, resolveRef, addApi, draftProvider, exportProviders, fetchText, importProviders, isPlanRef, isProviderRef, leavesKey, listRemoteModelDetails, lockArchive, mergeDshProviders, normalizeProvider, openArchive, providersFromDsh, providerChoices, providerError, publicProvider, refLabel } from './providers.mjs'
import { initTemplates, templateSyntaxError } from './template.mjs'
import { canonicalModel } from './models.mjs'
import { createLedger } from './usage.mjs'
import { cleanCardMedia, createMedia, drawChoiceOf } from './media.mjs'
import { crcOf, zipParts } from './update/zip.mjs'
import { createCodexDrawing } from './codex-drawing.mjs'
import { createPhoneDrawing } from './phone-drawing.mjs'
import { createChatgptLogin, OPENAI } from './chatgpt/login.mjs'
import { createChatgptPlan } from './chatgpt/plan.mjs'
import { currentOrigin, runWithOrigin } from './origin.mjs'
import { createAppearance } from './appearance.mjs'
import { createAvatars } from './avatars.mjs'
import { createPalettes } from './palettes.mjs'
import { createThemes } from './themes.mjs'
import { createThemeLink } from './theme-link.mjs'
import { themeGuide } from './theme-guide.mjs'
import { createLooks } from './looks.mjs'
import { createPlugins, pluginsNow, pluginsOf } from './plugins.mjs'
import { pluginRunnable } from '../web/shared/plugin-state.js'
import { fileKind } from '../web/shared/file-kind.js'
import { createGenrePacks, genreRoutes } from './genre-packs.mjs'
import { createRegex, withAttachedScripts } from './regex.mjs'
import { createPickLists } from './personas.mjs'
import { createBlockWords } from './blockwords.mjs'
import { createScenes } from './scenes.mjs'
import { createCardCgs } from './card-cgs.mjs'
import { createCardImages } from './card-images.mjs'
import { createCardFiles } from './card-files.mjs'
import { createAvatarThumbs } from './avatar-thumb.mjs'
import { createDrawHistory } from './draw-history.mjs'
import { createSaves } from './saves.mjs'
import { KEYED as VOICE_KEYED } from './voice/index.mjs'
import { IMAGE_URL_PROVIDER } from '../web/shared/draw.js'
import { createPromptLibrary } from './prompts.mjs'
import { createGallery } from './gallery.mjs'
import { createStorage } from './storage.mjs'
import { createStickers } from './stickers.mjs'
import { MAX_PACK, PACK_MANIFEST, cleanParts, createCardPacks } from './card-pack.mjs'
import { BACKUP_MANIFEST, backupName, createBackup } from './backup.mjs'
import { cleanPassphrase } from './sealed.mjs'
import { recoverChatRestores } from './chat-restore.mjs'
import { charxFiles, createBundles, moodPictures, openZip, readCharx, surveyBundle, zipKind } from './card-bundle.mjs'
import { createLookPictures } from './look-pictures.mjs'
import { createForge } from './forge/index.mjs'
import { createNovelVn, isBookChat } from './novel-vn.mjs'
import { createGuide } from './guide.mjs'
import { createPlotDraft } from './plot-draft.mjs'
import { createTools } from './tools/index.mjs'
import { qrSvg } from './qr.mjs'
import { lostPaths, setStatePath } from './state.mjs'
import { forSillyTavern } from './forge/st-export.mjs'
import { greetingList } from '../web/shared/card-edit.js'
import { SHARED_STATES_HEADER, patchVars, shareStates } from '../web/shared/vars.js'
import { contentOf, stScripts, withoutMarks, writerOf } from '../web/shared/regex.js'

// Regex as the page sends it to be saved: without any workshop mark (regex.mjs puts back, by id, those its scripts had).
const pageScripts = list => (Array.isArray(list) ? withoutMarks(list) : list)
import { chatPackage, savePackagePicture } from './transfer.mjs'
import { forAnyWork, forStoriesOnly } from './story-session.mjs'
import { createStore, defaultDataRoot, httpError, newId, PRIVACY_NOTICE, readJsonFile, writeJson } from './store.mjs'
import { contextInfo, estimateTokens } from './context.mjs'
import { createTag } from '../web/shared/i18n.js'
import { promptRules } from '../web/shared/blockwords.js'
import { canTidy, memorySelection } from './plugin-memory-model.mjs'
import { addVersion, chatInfo, chatMessages, modelList, modelPlaces, pluginModels, refusal, versionsOf, versionToShow, withPluginModel, writeEntry } from './plugin-api.mjs'
import { readOf, readTurns } from './plugin-reads.mjs'
import { MACRO_POLICY, macroPolicyOf, usesNewMacros } from './macros.mjs'
import { createVoiceCounter, decideVoice, forgetVoice, VOICE_LIMITS, voiceGrantOf, voiceGrants } from './plugin-voice.mjs'
import { abilityWords, wordsOf } from '../web/shared/abilities.js'
import { currentLanguage, localize, msg, pageIn, pageMsg, requestLanguage, withLanguage } from './i18n.mjs'
// An ability as the player reads it (web/shared/abilities.js).
const abilityName = code => wordsOf(code, abilityWords({ t: pageMsg })).short
import { openContent } from './update/content/client.mjs'
import { tuned } from './update/content/tune.mjs'
import { createUpdater } from './update/index.mjs'
import { createWorkshop, defaultAdult, defaultSources } from './workshop/index.mjs'
import { createLocal } from './workshop/local.mjs'
import { createAuthorKey } from './workshop/author.mjs'
import { BACKEND, createBackend, usableBackend } from './workshop/backend.mjs'
import { createPublisher, toCicapack, withPackRegex } from './workshop/publish.mjs'
import { createProposals } from './workshop/proposals.mjs'
import { createFileUpdates } from './workshop/file-updates.mjs'
import { isDiskFile } from './workshop/zip-source.mjs'
import { MOD_MANIFEST, MOD_PARTS, cleanMod, modAsCard } from './workshop/mods.mjs'
import { diffCard, emptyMod } from './workshop/make-mod.mjs'
import { zipData, zipEntries } from '../web/shared/zip.js'
import { inflateRawSync } from 'node:zlib'
import { ABYSS_OPEN, runsCode, scriptSigns } from './workshop/format.mjs'
import { deviceTrust } from './workshop/device-trust.mjs'
import { workshopCommunityRoutes, workshopCatalogRoutes } from './routes/workshop.mjs'
import { isFrameUiEntry } from './workshop/scan.mjs'
import { checkCard } from './forge/check.mjs'
import { helpersOf } from './forge/check-session.mjs'
import { stStyles } from '../web/shared/personas.js'
import { cardPrint } from './workshop/format.mjs'
import { createShortcut, fixedFor } from './update/install.mjs'
import { AT_DEPTH, depthOf, isDynamic, isInitvar, normalizeBook, standaloneBook, worldFile } from './worldbook.mjs'
import { worldbookRoutes } from './routes/worldbooks.mjs'
import { backgroundRoutes } from './routes/background.mjs'
import { createExtensions } from './extensions.mjs'
import { extensionRoutes } from './routes/extensions.mjs'
import { createAddons } from './addons.mjs'
import { addonRoutes } from './routes/addons.mjs'
import { appearanceRoutes } from './routes/appearance.mjs'
import { presetRoutes } from './routes/presets.mjs'
import { forgeRoutes } from './routes/forge.mjs'
import { novelRoutes } from './routes/novels.mjs'
import { cardPlayRoutes } from './routes/card-play.mjs'
import { cardHelpRoutes } from './routes/card-help.mjs'
import { cardPictureRoutes } from './routes/card-pictures.mjs'
import { cardRoutes } from './routes/cards.mjs'
import { chatRoutes } from './routes/chats.mjs'
import { createFiles, NOT_HERE } from './routes/files.mjs'
import { createDrawing } from './routes/drawing.mjs'
import { createExtensionWorks } from './workshop/extension-works.mjs'
import { readPackage } from './extension-format.mjs'
import { accessCookie, hostAllowed, isLoopback, lanAddresses, loginPage, signedIn, tokensEqual } from './access.mjs'
import { createDiagnostics } from './diagnostics.mjs'
import { createFrameStorage, frameStorageName } from './frame-storage.mjs'
import { createPluginData } from './plugin-data.mjs'
import { createTurnKeep } from './turn-keep.mjs'
import { createTransport } from './transport.mjs'
import { createBackground } from './background.mjs'
import { COMPACT_MS, createPageAsks } from './page-request.mjs'
import { decideTransport, grantOf, grantsNow, transportGrants } from './transport-grants.mjs'
import { avatarKind, createAvatarCache } from './workshop/avatars.mjs'
import { bindRoster, nativeViews } from './native-assets.mjs'
import { assetDownloads } from './asset-downloads.mjs'
import { createAssetCache } from './asset-cache.mjs'
import { relayRequest } from './relay.mjs'
import { onSlowPattern } from './regex-guard.mjs'
import { span, trace, traced, traceReport } from './perf.mjs'

const WEB_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web')
// The Windows launcher (launcher/): in a package, or built at a checkout's root.
const LAUNCHER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'CicaTavern.exe')
const hasLauncher = () => process.platform === 'win32' && existsSync(LAUNCHER)
// The Claude subscription backend is in this machine's own install only; public
// trees (CicaTavern, the phone app) do not have the folder.
const subscriptionBackend = existsSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'subscription', 'index.mjs'))
  ? await import('./subscription/index.mjs')
  : null
// /api/personas and /api/styles: the kind of list (web/shared/personas.js KINDS).
const KIND_OF = { personas: 'persona', styles: 'style' }

// Fetched by a phone without the access cookie (the icon is read before anyone logs in).
// /script.js too: a card's frame (no cookie of its own) imports it, and it holds nothing of the player's.
const OPEN_FILES = new Set([...LOCAL_LIBS, '/icon.png', '/favicon.ico', '/apple-touch-icon.png', '/icon-192.png', '/icon-512.png', '/manifest.webmanifest', '/script.js'])
// On every answer: no page shows this app's own in a frame. A card's frame keeps the origin of the address it is on
// (render.js htmlFrame), so one that went to an address here would run that page as this app, with the player's keys and
// chats in its reach. Not 'self': around that frame is this app's page, which would let it through.
const NO_FRAMES = "frame-ancestors 'none'"
const MAX_BODY = 40 * 1024 * 1024
// How long /api/boot/restart waits for the device sync to stop before the process goes anyway.
const RESTART_STOP_MS = 3000
// 导出文本 handed over for the Android app to fetch (POST /api/text-exports): token → { type, text, at }.
const textExports = new Map()
const TEXT_EXPORT_KEPT_MS = 10 * 60 * 1000
// application/octet-stream: a SillyTavern chat (.jsonl), whose name Android's Downloads would otherwise end in .txt.
const TEXT_EXPORT_TYPES = new Set(['text/plain', 'text/markdown', 'application/octet-stream'])
// A card, worldbook or preset file comes base64, a third bigger than itself. A big MVU card's picture is 36 MB (it
// carries the card twice, as V2 "chara" and V3 "ccv3", as SillyTavern writes it): these take a file up to about 110 MB.
// A card's CG comes the same way: a video CG (动态 CG) is up to 100 MB (card-cgs.mjs), about 134 MB as base64.
const MAX_UPLOAD = 150 * 1024 * 1024
const UPLOADS = /^\/api\/(?:extensions(?:\/inspect)?|workshop\/publish\/extension|cards\/(?:import|inspect)|worldbooks\/import|presets\/import|presets\/[\w-]+\/helper-scripts|cards\/[\w-]+\/cgs\/[\w-]+\/pictures)$/

/** `<provider>/<model>` stays as it is; subscription aliases become catalog ids. */
const modelRef = ref => (isProviderRef(ref) ? ref : canonicalModel(ref))
const VERSION = appVersion()

// What an agent sends to the theme lent to it (theme-link.mjs): one picture, or a change in words.
const THEME_BODY = 8 * 1024 * 1024

/** @param max - the most it reads; past it (said up front or arriving) the request is refused, the rest never kept. */
async function readBytes(req, max) {
  if (Number(req.headers['content-length']) > max) throw httpError(413, msg`文件太大`)
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > max) throw httpError(413, msg`文件太大`)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function readBody(req, max = MAX_BODY) {
  const text = (await readBytes(req, max)).toString('utf8')
  if (!text) return {}
  let body
  try {
    body = JSON.parse(text)
  } catch {
    throw httpError(400, msg`请求体不是 JSON`)
  }
  // The operations log (错误日志) says which fields a change sent (and the short values of settings), not the content.
  if (body && typeof body === 'object' && !Array.isArray(body)) req.loggedBody = body
  return body
}

// Requests that change nothing worth retracing, or come too often to read (a card frame's own
// writes, previews, checks, read-aloud): left out of the operations log. Turns are logged by streamTurn.
const UNLOGGED = /^\/api\/(diagnostics|manual\/|presence|theme-link\/|theme-agent|tts|frame-fetch|ejs\/check|mvu\/parse|vn\/expressions|cards\/inspect|providers\/models|media\/(voices\/|transcribe|novelai\/check|comfy\/models|draws-from-picture)|chats\/[\w-]+\/(turn|regenerate|continue|preview|display-render|frame-vars|stop)$)/
// Settings whose short values are worth seeing (which model, which proxy mode), not only that they changed.
const VALUES_SHOWN = /^\/api\/(settings|media\/settings|update\/settings)$/

/** The fields a change sent, as the operations log shows them: names, and the short plain values of settings. */
function sentFields(pathname, body) {
  const names = body ? Object.keys(body) : []
  if (!names.length) return ''
  const shown = name => {
    const value = body?.[name]
    const plain = typeof value === 'boolean' || typeof value === 'number' || (typeof value === 'string' && value.length <= 60 && !/\n/.test(value))
    if (/key|token|secret|pass|auth|cookie/i.test(name)) return name
    return VALUES_SHOWN.test(pathname) && plain ? `${name}=${value}` : name
  }
  return `[${names.slice(0, 20).map(shown).join(', ')}${names.length > 20 ? ', …' : ''}]`
}

/** The request's address, or null when its target is none at all (`//[`, `http://a:b`): never a throw. */
function requestUrl(req) {
  try {
    return new URL(req.url, 'http://localhost')
  } catch {
    return null
  }
}

/**
 * A file whose name is its own (cached for good), whole or the piece a Range asks for: a video (动态 CG) is played
 * from pieces, and Safari will not play one without them.
 */
/**
 * A file sent in the piece asked for (Range), or whole. `found`: { data, type } in memory, or { file, size, type } on
 * disk, read only for the piece (a 100 MB video CG is asked for many times in small pieces: never read whole each time).
 */
function sendPiece(req, res, found) {
  const headers = { 'content-type': found.type, 'accept-ranges': 'bytes', 'cache-control': found.cacheControl ?? 'max-age=31536000, immutable' }
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
  const size = found.data ? found.data.length : found.size
  const send = (start, end) => {
    if (found.data) return res.end(found.data.subarray(start, end + 1))
    const stream = createReadStream(found.file, { start, end })
    stream.on('error', () => res.destroy())
    res.on('close', () => stream.destroy())
    stream.pipe(res)
  }
  if (!range || (!range[1] && !range[2])) {
    res.writeHead(200, { ...headers, 'content-length': size })
    return size ? send(0, size - 1) : res.end()
  }
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
  if (start >= size || start > end) {
    res.writeHead(416, { 'content-range': `bytes */${size}` })
    return res.end()
  }
  res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 })
  return send(start, end)
}

function sendChatAnswer(mode, res, value) {
  const body = mode === '2' ? encodeAnswer(value) : value
  if (body !== value) res.setHeader(SHARED_STATES_HEADER, '2')
  return sendJson(res, 200, mode === '1' ? shareStates(value) : body)
}

function sendJson(res, status, value) {
  if (typeof value?.error === 'string') value = { ...value, error: localize(value.error) }
  // For the error log, once the answer has gone (createApp's server).
  if (status >= 400 && typeof value?.error === 'string') res.errorText = value.error
  const timing = span('json')
  const text = JSON.stringify(value)
  timing({ bytes: text.length })
  // 性能记录: what this request cost here, for the page's table.
  const report = traceReport()
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(report ? { 'x-perf-trace': encodeURIComponent(JSON.stringify(report)) } : {}) })
  res.end(text)
}

/** What a turn asks of the 视觉小说格式: true (the whole format), 'cg' (only the card's CG offered), or false. */
const turnMarks = value => (value === true || value === 'cg' ? value : false)

function decodeUpload(body) {
  if (typeof body.data !== 'string' || typeof body.filename !== 'string') throw httpError(400, msg`缺少文件`)
  return { filename: body.filename, buffer: Buffer.from(body.data, 'base64') }
}

/**
 * A worldbook with its entries for the page; `dynamic` marks the ones rendered
 * every turn (templates). `prefix` in a PUT's answer says the edit reached
 * chats' frozen prefix.
 */
function bookView(book, id = book.id) {
  return {
    id,
    name: book.name,
    description: book.description ?? '',
    scanDepth: book.scanDepth ?? null,
    // Whether an export carries the SillyTavern fields this app does not read (not for books imported before they were kept).
    complete: book.extras === true,
    // `extra` stays on the server, but for the switches the page edits (递归: worldbook.mjs recursionOf), and `depth`
    // where 聊天中 @深度 puts it (null: not in the chat; the old 紧挨着回复 shows as @深度 0).
    entries: book.entries.map(({ extra, ...entry }) => {
      const shown = Object.fromEntries(['excludeRecursion', 'preventRecursion', 'delayUntilRecursion'].filter(key => extra?.[key]).map(key => [key, extra[key]]))
      const depth = depthOf({ ...entry, extra })
      const placed = depth !== null && entry.position !== AT_DEPTH ? { position: AT_DEPTH } : {}
      return { ...entry, ...placed, depth, ...(Object.keys(shown).length ? { extra: shown } : {}), dynamic: isDynamic(entry), initvar: isInitvar(entry) }
    }),
  }
}

/** A card's fields as 修改角色卡 edits them (web/card-edit.js), with its counts from cardSummary. */
function cardEditView(card) {
  return {
    ...cardSummary(card),
    description: card.description,
    personality: card.personality,
    scenario: card.scenario,
    mesExample: card.mesExample,
    systemPrompt: card.systemPrompt,
    postHistoryInstructions: card.postHistoryInstructions,
    depthPrompt: card.depthPrompt ?? '',
    creatorNotes: card.creatorNotes,
    cover: card.cover ?? null,
    statusBar: card.statusBar ?? null,
    greetings: greetingList(card),
    plots: card.plots ?? [],
  }
}

/** An uploaded card file (SillyTavern PNG/JSON, or this app's own export) → { card, avatar }. */
/** [summary] of a stored card or preset, or [] (said in the console) when its file is too damaged to read. */
function summaryOrNone(summarize, item, kind, warn = () => {}) {
  try {
    return [summarize(item)]
  } catch (error) {
    console.warn(`[CicaTavern] ${kind} ${item?.id ?? '?'} left out of the list: ${error.message}`)
    warn(`${kind} ${item?.id ?? '?'}`, error.message)
    return []
  }
}

/** Why a file is no card (web/shared/file-kind.js): what it is, never what is in it. */
function notCard(kind, filename) {
  const name = String(filename ?? '').slice(0, 80)
  const what = {
    plugin: msg`插件`, palette: msg`界面配色`, theme: msg`主题`, look: msg`状态栏外观`, genre: msg`题材包`, preset: msg`预设`, worldbook: msg`世界书`, regex: msg`正则`, style: msg`文风`,
    scripts: msg`酒馆助手脚本`, story: msg`剧情存档`, 'author-key': msg`作者钥匙`, providers: msg`供应商文件`, submission: msg`投稿文件`, backup: msg`备份`, plot: msg`剧本`,
  }[kind]
  return what ? msg`「${name}」是${what}，不是角色卡` : msg`「${name}」里没有角色卡的内容，没有导入`
}

/** → { card, avatar, raw, game, coverArt }: `raw` the SillyTavern JSON it was read from (null for this app's own export), `game` its rule book, `coverArt` 开场页的图 (only this app's own export has one). */
function readCardUpload(body, packed = null) {
  const { filename, buffer } = packed ?? decodeUpload(body)
  const { raw, avatar } = parseCardFile(filename, buffer)
  // No card (a plugin, an author key, any JSON with a name in it): said so, never made into an empty one (plans/44). A
  // picture or a pack brings a card by what it is: only what says it is another of this app's files is refused there.
  const kind = fileKind(raw)
  if (kind !== 'card' && (!(avatar || packed) || /^(cicatavern|agent-tavern)-/.test(raw?.format))) throw httpError(400, notCard(kind, filename))
  // Made with the creator kit and never packed: its scripts and pages are still "@file …" (file-refs.mjs).
  const refs = unpackedFileRefs(raw)
  if (refs.length) throw httpError(400, unpackedFileWords(refs, '.cicapack'))
  return importOwnCard(raw) ?? { card: normalizeCard(raw), avatar, raw, game: rulebookOf(raw), sim: simbookOf(raw) }
}

/**
 * @param onShutdown - called after POST /api/shutdown (the desktop launcher's
 *   hidden server has no console to close); without it the route is off.
 * @param idleExitMs - the desktop launcher's server also exits on its own once
 *   no page (computer or phone) has been connected, and no request has come
 *   in, for this long. 0 keeps it running (bin/start.mjs from a console).
 * @param edition - 'personal' (this machine's own install), 'release' (the
 *   build for other people) or 'android' (the phone app's embedded Node); what
 *   each may do is in edition.mjs.
 * @param proxy - --proxy / AGENT_TAVERN_PROXY: fixes the proxy over the
 *   setting ('off' for none); undefined follows 设置 → 网络代理.
 * @param accessToken - required from every client, loopback included: on a
 *   phone any other app can reach 127.0.0.1. The Android app sets it as the
 *   WebView's cookie before loading the page.
 * @param update - tests replace parts of the updater (server/update/index.mjs:
 *   root, feed, check, spawnSwitch...).
 * @param toolGuard - tests: where the file tools may go (tools/paths.mjs createGuard), instead of this computer's.
 * @param chatgpt - tests: { endpoints } in place of OpenAI's addresses (server/chatgpt/login.mjs OPENAI).
 * @param addons - tests: { publicKey, platform } in place of the key 官方附加包 are signed with (server/addons.mjs).
 * @param workshop - tests: { sources } in place of the official 工坊 source (server/workshop/index.mjs).
 */
export function createApp({ dataRoot, chatForm = 1, compressViews = true, compressStatic, proxy, onShutdown, boot = null, idleExitMs = 0, edition = 'personal', accessToken = null, update = {}, contentUpdates = null, toolGuard = null, workshop: workshopOptions = {}, sync: syncOptions = {}, chatgpt: chatgptOptions = {}, addons: addonOptions = {}, background: backgroundOptions = {}, compactMs = COMPACT_MS, onReplyActivity = null } = {}) {
  const features = { ...featuresOf(edition), direct: true }
  const viewMode = req => {
    const requested = req.headers[SHARED_STATES_HEADER]
    return requested === '2' && !compressViews ? undefined : requested
  }
  // Which server process answers: a page waiting out a restart (设置 → 更多 → 更新) reloads when it changes.
  const instance = randomBytes(6).toString('hex')
  // A tree without the subscription backend (CicaTavern, the phone) has no subscription whatever the edition says.
  if (!subscriptionBackend) features.subscription = false
  // This install's own model backends (beside the subscription, in its folder): their providers join the saved ones.
  let localBackends = []
  // 官方附加包 (addons.mjs): backends installed from a signed file, beside those.
  let addons = null
  const backendsNow = () => [...localBackends, ...(addons?.backends() ?? [])]
  const desktopChats = ['personal', 'desktop', 'release'].includes(edition) && ['win32', 'darwin', 'linux'].includes(process.platform)
  const store = createStore(dataRoot ?? defaultDataRoot(features.dataDir), {
    chatForm, summarizeChat: chatSummary, reuseOpening: typeof WeakRef === 'function', nativeChatReads: desktopChats,
    subscription: features.subscription, lan: features.lan, localProviders: () => backendsNow().flatMap(backend => backend.providers()),
  })
  if (features.subscription && subscriptionBackend?.createLocalBackends) localBackends = subscriptionBackend.createLocalBackends({ store })
  // 设置 → 更多 → 错误日志.
  const diagnostics = createDiagnostics(store.dirs.root, store, { version: VERSION, edition: features.edition, appName: features.appName })
  const assetCache = createAssetCache(store.dirs.root)
  const remoteMedia = nativeViews(store, assetCache)
  const frameStorage = createFrameStorage(path.join(store.dirs.root, 'frame-storage'))
  // A card's regex left out for running too long (regex-guard.mjs): said in the error log, so the card's author can be told.
  onSchemaProblem(message => diagnostics.record({ source: 'process', what: msg`卡片的变量规则`, message }).catch(() => {}))
  // A card's own script that failed or ran too long (card-scripts.mjs): it sits out the rest of the run.
  onCardScriptProblem((script, message) => diagnostics.record({ source: 'process', what: msg`卡片的脚本「${script}」`, message }).catch(() => {}))
  onSlowPattern(regex => diagnostics.record({ source: 'process', what: msg`卡片的正则`, message: msg`这条正则运行太久，已经跳过：/${regex.source.slice(0, 300)}/${regex.flags}` }).catch(() => {}))
  // A card or preset whose file is too damaged to list.
  const leftOut = (what, why) => diagnostics.note({ level: 'warn', what: msg`列表里跳过了读不了的 ${what}`, detail: why }).catch(() => {})
  // A data file damaged on disk (store.mjs readJson): mended, or moved aside so the rest still opens.
  store.onDamaged(({ file, mended, movedTo, message }) => diagnostics.record({
    source: 'process',
    what: msg`数据文件 ${file}`,
    message: mended
      ? msg`文件里混进了乱码（多半是存档时断电或强制关机），已经修好读出来了，下次保存会写成正常的文件。原文件另存了一份 .bad- 开头的副本。`
      : movedTo
        ? msg`文件坏了读不出来（多半是存档时断电或强制关机），已经挪到 ${movedTo}，列表里先不显示它，其余内容照常能用。这个文件可以留着找回内容。（${message}）`
        : msg`文件坏了读不出来（多半是存档时断电或强制关机）。关掉 CicaTavern，把它挪出数据文件夹再打开。（${message}）`,
  }).catch(() => {}))
  const network = createProxy({ override: proxyOverride(proxy), defaultMode: features.defaultProxy })
  // Read on every request, so a changed proxy setting applies at once.
  const isolation = {
    get proxy() {
      return network.current()
    },
  }
  const ledger = createLedger(store)
  const chatgpt = features.chatgptLogin ? createChatgpt() : null
  if (chatgpt) localBackends = [...localBackends, chatgpt.plan]
  const subscription = features.subscription
    ? subscriptionBackend.createSubscription({
        store,
        ledger,
        isolation: {
          configDir: subscriptionBackend.claudeConfigDir(store.dirs.root),
          get proxy() {
            return network.current()
          },
        },
      })
    : null
  const rulebooks = createRulebooks(store)
  const simbooks = createSimbooks(store)
  const music = createMusic(store)
  // 应用帮助 tells the assistant which version and platform the user is on.
  const platform = features.edition === 'android' ? '安卓' : process.platform === 'darwin' ? 'Mac' : process.platform === 'win32' ? 'Windows' : process.platform
  // 直连对话's tools (files): what waits for the player's yes is told to the open pages.
  const tools = createTools(store, { features, onPending: id => tellPages({ kind: 'tools', id }), guard: toolGuard })
  // 插件请求钩子 (transport.mjs, plans/53): a plugin's beforeRequest / afterResponse / onInterrupted, in a sandbox of its own.
  const transport = createTransport(store, { frameStorage, onProblem: (plugin, message) => diagnostics.record({ source: 'process', what: plugin ? msg`插件「${plugin}」的请求钩子` : msg`插件请求钩子`, message }).catch(() => {}) })
  // 写到一半应用没了 (turn-keep.mjs, plans/91).
  const turnKeep = createTurnKeep(store.dirs.root, {
    onAside: ({ chatId, title, file }) => diagnostics.record({ source: 'process', what: msg`写到一半的回复`, message: msg`应用上次关掉时，「${title || chatId}」有一条回复写到一半，没能放回对话里。写好的部分存在这个文件里，可以自己打开来看：${file}` }),
  })
  const engine = createEngine(store, isolation, ledger, {
    readGroups: async id => (await views.cgs(id)).groups,
    subscription, rulebooks, simbooks, app: { version: VERSION, platform }, tools, transport, turnKeep,
    onNotice: (chat, kind, nodeId) => notice(chat, kind, nodeId),
    // A provider of the player's own that was given the plan's id before there was one is not the plan.
    mayUse: async ref => !forStoriesOnly(ref, await store.getProviders()) && (!isPlanRef(ref) || !chatgpt || chatgpt.plan.admits() || (await store.getProviders()).some(p => p.id === chatgpt.plan.api && !p.local)),
    onSaveWarning: ({ code, stage, turnId, reason }) => diagnostics.note({
      level: 'warn', what: msg`回复已保存，但全局变量未保存`, detail: `${code} · ${stage} · ${turnId} · ${reason}`,
    }),
  })
  // 剧情向导 (plans/21): the guide's own talk beside each chat.
  const guide = createGuide(store, { engine })
  // A sync or backup restore replaces both files. A guide answer would
  // otherwise finish in a different conversation after the swap.
  const chatBusy = id => engine.isRunning(id) || guide.isRunning(id)
  // 多端同步 (server/sync/, plans/36): its own port when this device lets others connect; started with the server.
  const sync = createSync(store, {
    features, isRunning: chatBusy, version: VERSION,
    // What the workshop put in (below) keeps its limits on the other device, or stays here.
    workshop: { owned: () => workshop.localIds(), originOf: id => workshop.originOf(id), noteCard: (id, origin) => workshop.noteCard(id, origin), checkCards: () => workshop.checkCards() },
    globals: { read: owned => plugins.portable(owned), write: async (doc, owned) => {
      await plugins.takePortable(doc, owned)
      // One uninstalled here and back again keeps what it saves (frameStorage.again).
      for (const { id } of (await store.getGlobalScripts()).plugins ?? []) frameStorage.again(`plugin:${id}`)
    } },
    frames: frameStorage,
    pluginData: createPluginData({ store, frameStorage, workshopIds: () => workshop.localIds() }),
    onTrouble: error => diagnostics.record({ source: 'process', what: msg`多端同步`, message: msg`多端同步用不了：${error.message}` }),
    ...syncOptions,
  })
  // Image backends of this computer's own, offered beside the usual ones: Codex where the user has it (codex-drawing.mjs).
  // On the phone, the drawing apps beside this one (phone-drawing.mjs).
  const ownBackends = [
    ...(features.codexDrawing ? [createCodexDrawing({ store, proxy: () => isolation.proxy })] : []),
    ...(features.phoneDrawing ? [createPhoneDrawing({ store })] : []),
  ]
  // 抽图历史: the pictures a card's places had before they were drawn again (draw-history.mjs).
  const avatarThumbs = createAvatarThumbs(store)
  const drawHistory = createDrawHistory(store, { keep: async () => (await media.settings()).drawHistory })
  const media = createMedia(store, { proxy: () => isolation.proxy, askInContext: engine.askInContext, features, ownBackends, history: drawHistory })
  const appearance = createAppearance(store)
  const userAvatars = createAvatars(store)
  const palettes = createPalettes(store)
  // 我的主题 (themes.mjs, plans/42).
  const themes = createThemes(store)
  // 让 agent 来改 (theme-link.mjs): the theme open in the maker, lent to the player's own agent on this computer.
  const themeLink = createThemeLink({ guide: () => themeGuide(agentBase()) })
  const agentBase = () => `http://127.0.0.1:${bound().port}/api/theme-agent`
  // 我的题材包 (genre-packs.mjs, plans/19 第八节 4.3).
  const genrePacks = createGenrePacks(store)
  // What the workshop put in (created below; asked only when a request comes): copies of its regex keep the mark.
  // Before a 正则集 goes, what the workshop's regex does is noted (第九次复核 X8: one deleted still counts).
  const regex = createRegex(store, { workshopPrints: () => workshop.localIds(), beforeDelete: () => workshopRegexNow().catch(() => null) })
  const picks = createPickLists(store, { drop: (key, options) => toBin(key, options) })
  const blockWords = createBlockWords(store)
  const scenes = createScenes(store, {
    media, history: drawHistory, overlay: remoteMedia.sprites,
    remoteFile: async (cardId, file) => assetCache.nativeFile(await remoteMedia.metadata(cardId), 'sprites', file),
  })
  // 表情包 (plans/27): each cast member's stickers, kept with the card.
  const stickers = createStickers(store, { media, scenes })
  const cardCgs = createCardCgs(store)
  // 界面图 (card-images.mjs): the card's own pictures by name, for its interface and the 游戏菜单's items.
  const cardImages = createCardImages(store)
  // 附带文件 (card-files.mjs): what the card's scripts read by name, a model or a sound.
  const cardFiles = createCardFiles(store)
  const views = {
    images: remoteMedia.images(cardImages.list), game: remoteMedia.game(rulebooks.read),
    cgs: remoteMedia.cgs(cardCgs.list), scenes: remoteMedia.scenes(scenes.list), sprites: remoteMedia.sprites(scenes.sprites),
  }
  const artStyles = createArtStyles(store)
  // 定制外观的图 (look-pictures.mjs): drawn decorations and small copies of the card's own pictures a look names.
  const lookPictures = createLookPictures(store, { scenes, history: drawHistory })
  // 外观库 (looks.mjs, plans/19 第八节 4.2): a look tried on a card goes in as its 定制外观's draft (the forge's check session).
  const looks = createLooks(store, { lookPictures, checks: { checkSkinPut: (cardId, look) => forge.checkSkinPut(cardId, look) } })
  // 插件 (plugins.mjs, plans/19 第八节 5): global scripts with a list of what they may do, a panel and a settings page.
  const plugins = createPlugins(store, {
    appVersion: workshopOptions.testAppVersion ?? VERSION,
    onChanged: () => {
      engine.cardScripts.forgetGlobal()
      background.changed().catch(() => {})
      tellPages({ kind: 'global-scripts' })
    },
  })
  // All chat deletion paths (including trials and sync). A pending write checks existence inside
  // the same owner queue, so it either precedes cleanup or is refused.
  const deleteChat = store.deleteChat.bind(store)
  store.deleteChat = async id => {
    await deleteChat(id)
    await turnKeep.forget(id)
    await background.forgetChat(id)
    for (const backend of backendsNow()) await backend.forgetChat?.(id)
    for (const plugin of pluginsOf(await store.getGlobalScripts())) {
      await frameStorage.plugin(plugin.id, id, { op: 'forgetChat' }, { admin: true }).catch(error => {
        if (error.status !== 410) console.warn('Plugin storage cleanup failed', error.code ?? error.status)
      })
    }
  }
  // Each refusal carries `storageCode` (plugin-storage.mjs: conflict, quota, invalid, damaged; here: unavailable,
  // chat-gone; anything else, a save that failed too: failed), which the answer gives as `code` beside the words (the
  // server's last catch, below) and the page passes on to the plugin (web/compat.js): the words change with the language.
  const storageError = (status, message, storageCode) => Object.assign(httpError(status, message), { storageCode })
  /** A plugin as it runs now (shared/abilities.js pluginNow), or undefined. */
  const pluginHere = async id => pluginsNow(await store.getGlobalScripts()).find(one => one.id === id)
  /** Throws unless `plugin` declared `need` (`undeclared`, said in `undeclared`'s words where given) and the player has it on (`not-allowed`). */
  const holdTo = (plugin, need, undeclared = msg`插件「${plugin.name}」没有声明「${abilityName(need)}」，没有执行`) => {
    if (plugin.uses.includes(need)) return
    if (plugin.off?.includes(need)) throw refusal(403, msg`玩家在权限里关掉了插件「${plugin.name}」的「${abilityName(need)}」，没有执行`, 'not-allowed')
    throw refusal(403, undeclared, 'undeclared')
  }
  /** The plugin that asks, on and with `need` declared (CicaTavern.model, .chat, .memory: plugin-api.mjs). */
  const apiPlugin = async (id, need) => {
    const plugin = await pluginHere(id)
    if (!pluginRunnable(plugin)) throw refusal(403, msg`插件当前不可用`, 'unavailable')
    holdTo(plugin, need)
    return plugin
  }
  const pluginStorage = async (id, body, admin) => {
    try {
      const chat = admin ? null : body?.chat
      if (admin && !['usage', 'grant', 'export', 'clear'].includes(body?.op)) throw storageError(400, 'Invalid operation', 'invalid')
      if (!admin && (typeof chat !== 'string' || !/^[\w-]{1,64}$/.test(chat))) throw storageError(400, 'Invalid chat', 'invalid')
      if (body?.scope !== undefined && !['chat', 'plugin'].includes(body.scope)) throw storageError(400, 'Invalid scope', 'invalid')
      // What a plugin keeps for all chats is under no chat's id (`*`, which none can have).
      return await frameStorage.plugin(id, body?.scope === 'plugin' && !admin ? '*' : chat, body, { admin, verify: async () => {
        const plugin = pluginsOf(await store.getGlobalScripts()).find(one => one.id === id)
        if (!plugin) throw storageError(404, msg`插件不存在`, 'unavailable')
        if (!admin) {
          if (!pluginRunnable(plugin)) throw storageError(403, msg`插件当前不可用`, 'unavailable')
          const exists = await stat(path.join(store.dirs.chats, `${chat}.json`)).catch(() => null)
          if (!exists?.isFile()) throw storageError(404, msg`对话不存在`, 'chat-gone')
        }
      } })
    } catch (error) {
      if (error && typeof error === 'object') error.storageCode ??= 'failed'
      throw error
    }
  }
  // A plugin removed (its window, or the workshop's 删除): what its frames kept goes with it (the reviewer's 第 5 条 on
  // 9473618), under plugin:<id> (given from its record when a frame is made: web/plugins.js, card-scripts.js). What
  // they kept before b730d1a under global:<its name> goes too, unless one of the player's own scripts has that name
  // (whose it is then cannot be told): else a script of the player's named so later would find it (the reviewer's low on
  // b030a1e). → { ok, forgot: [owner keys] } (the page forgets them in this browser too).
  const removePlugin = plugins.remove
  plugins.remove = async id => {
    const plugin = await plugins.get(id).catch(() => null)
    const done = await removePlugin(id)
    await background.forgetPlugin(id)
    // What this server's player said to its reading aloud on a cloud service (plugin-voice.mjs).
    await forgetVoice(store, id).catch(() => {})
    const models = await store.getGlobalScripts().catch(() => null)
    if (models && pluginModels(models)[id]) await store.saveGlobalScripts({ ...models, pluginModels: withPluginModel(models, id, null) }).catch(() => {})
    const forgot = [`plugin:${id}`]
    const meta = await store.getGlobalScripts().catch(() => null)
    // Its first name, when it was renamed since (plugins.mjs keptNameOf): what it kept by name is under that one.
    const named = done.gone?.name ?? plugin?.name
    if (plugin && named && meta && !meta.helperList.some(item => !item.plugin && item.name === named)) forgot.push(`global:${named}`)
    for (const owner of forgot) await frameStorage.forget(owner).catch(() => {})
    // A script of that name imported later keeps its saves again (frameStorage.again).
    if (forgot.length > 1) frameStorage.again(forgot[1])
    // Remembered as gone (plugins.mjs remove, in the same write that took it out), whichever way it was uninstalled:
    // what its scripts kept on chats goes now, from every chat (the reviewer's L3-a on e1f3ca7), but what a script of
    // the player's under its name has (done.gone.keep). Each browser forgets its script variables (globalView).
    const gone = done.gone
    if (gone) {
      const space = `\u0000global/\u0000plugin/${id}/`
      const old = `\u0000global/${gone.name}/`
      sweepScriptStorage(key => key.startsWith(space) || (key.startsWith(old) && !gone.keep.includes(key.slice('\u0000global/'.length))))
    }
    // What it injected into chats goes too (sweepInjections).
    await sweepInjections(id)
    const { gone: _gone, ...rest } = done
    // The player's own scripts under its name: the page keeps their variables as the server keeps their storage.
    return { ...rest, forgot, keepScripts: gone?.keep ?? [], firstName: gone?.name ?? '' }
  }

  // Every chat changed by `edit` (→ whether it changed the chat): each in its own lock (store.withChat, as the engine
  // writes it), keeping its place in the lists. One sweep at a time; `sweeping` is the last, for a later one to wait on.
  let sweeping = Promise.resolve()
  function sweepChats(edit) {
    const run = sweeping.catch(() => {}).then(async () => {
      for (const file of (await readdir(store.dirs.chats).catch(() => [])).filter(name => name.endsWith('.json'))) {
        const id = file.slice(0, -5)
        await store.withChat(id, async () => {
          const chat = await store.getChat(id).catch(() => null)
          if (chat && edit(chat)) await store.saveChat(chat, { keepTime: true })
        }).catch(() => {})
      }
    })
    sweeping = run
    return run
  }
  // Chats' script storage swept (a plugin uninstalled, a script of the player's taking a name one had).
  function sweepScriptStorage(drop) {
    return sweepChats(chat => {
      const keys = Object.keys(chat.scriptStorage ?? {}).filter(drop)
      for (const key of keys) delete chat.scriptStorage[key]
      return keys.length > 0
    })
  }
  // What a plugin injected (injectPrompts) taken out of every chat once it no longer runs: turned off, held by the
  // workshop (深渊区, 成人内容), locked as malicious, uninstalled (the release check on 2026-12-08: it stayed in every
  // turn). Turned on again, its scripts inject anew as they run.
  const sweepInjections = id => sweepChats(chat => dropInjections(chat, `plugin:${id}`))
  for (const name of ['setOn', 'hold', 'lock']) {
    const change = plugins[name]
    plugins[name] = async (id, ...rest) => {
      const record = await change(id, ...rest)
      if (record && !(record.on === true && !record.locked && !record.held)) await sweepInjections(id)
      return record
    }
  }
  // What plugins' frames kept under global:<name> before b730d1a is not moved (the reviewer's M-a on b730d1a): which of
  // those files were a plugin's and which a player's own script of that name cannot be told, and a plugin losing its old
  // storage is better than one given a player's. The old files are left as they are.
  // Changes to one thing that must not cross (read, change, write): each waits for the one before it under its key.
  const queues = new Map()
  const oneAtATime = (key, work) => {
    const next = (queues.get(key) ?? Promise.resolve()).catch(() => {}).then(work)
    queues.set(key, next)
    return next.finally(() => { if (queues.get(key) === next) queues.delete(key) })
  }
  const saves = createSaves(store)
  const prompts = createPromptLibrary(store)
  const gallery = createGallery(store, { scenes, media, cgs: cardCgs, rulebooks })
  // 使用空间 (设置 → 更多): what the data folder holds, by card and chat.
  const storage = createStorage(store, { summarize: chatSummary })
  // 图库's last export, fetched once by the page (or the Android app into Downloads): one at a time, a few minutes.
  let galleryExport = null
  // 导出角色卡 → 带上图片和设置 (card-pack.mjs): the zip built for a card, kept to be fetched; and a zip sent to be
  // imported, kept until the import that names it (one of each at a time, let go of when too old).
  const cardPacks = createCardPacks(store, { rulebooks, simbooks, regex, look: lookPictures, cgs: cardCgs, images: cardImages, files: cardFiles, artStyles })
  let packExport = null
  let packUpload = null
  // 备份与换设备 (backup.mjs): the export ticked (fetched from GET /api/backup/exports/:token, written as it is sent),
  // and the zip sent to be imported, kept in a file of its own until it is imported or let go of. One of each.
  // 扩展 (extensions.mjs, plans/86): code from a local file that runs in the page. Where the edition has it.
  const extensions = features.extensions ? createExtensions(store, {
    backup: () => backup, version: VERSION, platform: features.edition, busy: () => writing() || backup.status().state === 'running', returning: keys => changes.bringBack(keys), restored: dataRestored,
    malicious: about => workshop.maliciousExtension(about), changed: () => store.notify({ kind: 'extensions' }),
  }) : null
  const backup = createBackup(store, { extensions, chatBusy, version: VERSION, edition: features.edition, platform: features.edition === 'android' ? 'android' : process.platform, storeOptions: { subscription: features.subscription, lan: features.lan } })
  const backupUploads = path.join(store.dirs.root, 'backup-upload')
  let backupExport = null
  let backupUpload = null
  // A zip left from a run that stopped mid-import is nobody's now.
  rm(backupUploads, { recursive: true, force: true }).catch(() => {})
  const dropBackupUpload = async () => {
    clearTimeout(backupUpload?.timer)
    const file = backupUpload?.file
    backupUpload = null
    if (file) await rm(file, { force: true }).catch(() => {})
  }
  /** The zip sent, kept for its import ten minutes from now (and anew after a passphrase that was wrong). */
  const holdBackupUpload = ({ token, file }) => {
    backupUpload = keepFor({ token, file }, () => {
      if (backupUpload?.token === token && backup.status().state !== 'running') dropBackupUpload()
    })
  }
  /** Everything on disk may be another by now (备份 read in, an extension's 退回): nothing kept in memory from before is used, and the open pages read again. */
  async function dataRestored({ chats = [] } = {}) {
    // A card, preset or plugin deleted and back again keeps what its frames save (frameStorage.again).
    const cards = await store.listCardNames().catch(() => [])
    for (const { id } of cards) frameStorage.again(id)
    for (const { id } of await store.listPresets().catch(() => [])) frameStorage.again(`preset:${id}`)
    for (const { id } of (await store.getGlobalScripts().catch(() => null))?.plugins ?? []) frameStorage.again(`plugin:${id}`)
    store.notify({ kind: 'card' })
    for (const { id, cardId } of chats) store.notify({ kind: 'chat', id, cardId })
    prompts.forget()
    uiLanguage = null
  }
  const keepFor = (slot, clear) => {
    const timer = setTimeout(clear, TEXT_EXPORT_KEPT_MS)
    timer.unref?.()
    return { ...slot, at: Date.now(), timer }
  }
  /**
   * Variables written by hand over the latest reply's, on `chat` (saved by the caller). The state stays as it was
   * written here. → the paths the card's variable rules will drop after the next reply (a name a fixed list does not have).
   */
  async function putState(chat, state) {
    const last = [...activePath(chat)].reverse().find(n => n.role === 'assistant')
    last.state = state
    // Put right by hand, the warning goes.
    const kept = await engine.keptToSchema(chat, state, null, { keepAll: true })
    if (kept.problem) last.schemaProblem = kept.problem
    else delete last.schemaProblem
    // What 这轮变量没更新上 said was of the reply's update, which this takes the place of; 撤销修复 would undo this too.
    delete last.varIssues
    delete last.varFix
    // The model has not seen this edit; the next turn re-sends the full state.
    chat.stateDirty = true
    return kept.problem ? [] : lostPaths(state, kept.state)
  }

  /**
   * One of SillyTavern's events after a change to `chat`'s messages (a reply switched, deleted, edited), to the card's
   * scripts (card-scripts.mjs emit) with the floor it was at; what they make of the latest floor's variables is put in
   * as 编辑状态 puts it. The chat is saved by the caller. → whether a script heard it.
   * @param floor - where the message was, for one no longer on the path (deleted): looked up before it went.
   */
  async function afterMessages(chat, type, nodeId, floor = -1) {
    const path = activePath(chat).filter(node => !node.deleted)
    const at = floor >= 0 ? floor : path.findIndex(node => node.id === nodeId)
    const card = await store.getCard(chat.cardId).catch(() => null)
    const result = await engine.cardScripts.emit(card, chat, type, [at >= 0 ? at : path.length - 1], path)
    if (result.handled && result.state) await putState(chat, result.state)
    return result.handled
  }

  // The preset's regex as a chat's scripts were shown it, that chat's own changes on top, since the preset's were last
  // changed: written back with the preset they are no change to it, or a switch made for one chat would go into the
  // preset. Chat id → { base, lists }.
  const regexShown = new Map()
  const shownRegex = chatId => regexShown.get(chatId)?.lists ?? []
  // A built-in preset, as scripts call it.
  const stockName = chat => (chat.presetId === VN_ID ? '视觉小说预设' : '基础预设')
  const presetName = ({ id, name, importedAt }) => ({ id, name: String(name ?? ''), importedAt: importedAt ?? '' })

  /** Variables a proposal of 对话修改 puts into the chat it read, each at its path. */
  function writeChatState(chatId, variables) {
    return store.withChat(chatId, async () => {
      if (engine.isRunning(chatId)) throw httpError(409, msg`正在生成，先停止`)
      const chat = await store.getChat(chatId)
      const state = structuredClone([...activePath(chat)].reverse().find(n => n.role === 'assistant')?.state ?? {})
      for (const { path, value } of variables) setStatePath(state, path, value)
      const lost = await putState(chat, state)
      return { chat: await store.saveChat(chat), lost }
    })
  }

  const forge = createForge(store, {
    proxyNow: () => isolation.proxy,
    ledger,
    engine,
    draw: (input, signal, choice) => media.drawCardArt(input, signal, choice),
    drawBackdrop: (prompt, signal) => media.drawBackdrop(prompt, signal),
    storeBackdrop: buffer => appearance.storeBackdrop(buffer),
    rulebooks,
    simbooks,
    writeChatState,
    history: drawHistory,
    lookPictures,
  })
  /** Of these things (changes.mjs keys), those 工坊 → 已安装 holds. */
  async function fromWorkshop(keys) {
    const ids = await workshop.localIds().catch(() => ({}))
    return keys.filter(key => {
      const { type, id } = keyParts(key)
      return ids[type === 'book' ? 'worldbook' : type]?.has(id)
    })
  }
  // 改动和回收站 (changes.mjs): what plugins and scripts change, and every 删除 of a card, a preset, a lorebook, a persona.
  const changes = createChanges(store, {
    frames: frameStorage,
    async before(key) {
      const { type, id } = keyParts(key)
      if (type === 'card') {
        downloads.forget(id)
        assetCache.letGo(id)
        novelVn.forget(id)
      }
      // What a preset from the workshop's regex does is kept before it goes, so a script cannot take it in as a chat's own
      // after (第十次复核 Y4, as a 正则集's: regex.mjs beforeDelete).
      if (type === 'preset') await workshopRegexNow().catch(() => null)
      return (await fromWorkshop([key])).length ? { workshop: true } : {}
    },
    beside(key) {
      const { type, id } = keyParts(key)
      if (!['card', 'preset', 'book'].includes(type)) return {}
      const owner = type === 'card' ? id : type === 'preset' ? key : ''
      return {
        files: [...forge.letGo(type, id), ...(type === 'card' ? [plotDraft.letGo(`card-${id}`), assetCache.letGo(id)] : [])],
        ...(owner ? { owner, storage: path.join(store.dirs.root, 'frame-storage', frameStorageName(owner)) } : {}),
      }
    },
    async after(key, { deleted, raw, at }) {
      const { type, id } = keyParts(key)
      if (type === 'preset') engine.cardScripts.forgetPreset(id)
      if (raw !== undefined) await cardScriptsFor(store).remember(id, raw)
      tellPages({ kind: 'library', key, at, ...(deleted ? { deleted: true } : {}) })
    },
  })
  const plotDraft = createPlotDraft(store, { engine, forgeCard: id => forge.plotCard(id), forgeModel: id => forge.cardModel(id) })
  // Something a model is writing for the player: the server does not quit or restart under it.
  // 读小说 (novel-vn.mjs): a novel read a chapter at a time in the visual novel mode.
  const novelVn = createNovelVn(store, { media, ledger, proxyNow: () => isolation.proxy })
  const writingNow = () => downloads.busy() || engine.busy() || forge.busy() || guide.busy() || plotDraft.busy() || novelVn.busy()
  // 插件的后台任务 (background.mjs, plans/91). Each thing one asks for is what the plugin's own page would be given.
  const background = createBackground(store, {
    onProblem: (plugin, task, message) => diagnostics.record({ source: 'process', what: task ? msg`插件「${plugin}」的后台任务「${task}」` : plugin ? msg`插件「${plugin}」的后台任务` : msg`插件的后台任务`, message }).catch(() => {}),
    host: {
      plugin: apiPlugin,
      // A tidy too: what a task put in the 记忆簿 meanwhile would have the tidy's answer thrown away.
      busy: chatId => engine.isRunning(chatId) || engine.isTidying(chatId),
      writing: writingNow,
      api: (chatId, body, options) => frameApi([chatId], body, null, options),
      read: async (chatId, body) => {
        const [chat, settings] = await Promise.all([store.getChat(chatId), store.getSettings()])
        return readStory(chat, settings, body)
      },
      generate: (chatId, ask, signal) => engine.hostGenerate(chatId, ask, signal, () => {}),
      storage: (id, body) => pluginStorage(id, body, false),
      settings: async id => (await frameStorage.one(`plugin:${id}`)).data,
      tell: message => {
        for (const res of presence) res.write(`data: ${JSON.stringify(message)}\n\n`)
      },
      proxy: () => isolation.proxy,
    },
    ...backgroundOptions,
  })
  const writing = () => writingNow() || background.busy()
  if (features.addons) {
    addons = createAddons({
      root: store.dirs.root, busy: writing, taken: async id => (await store.getProviders()).some(p => p.id === id && !p.local), changed: () => store.notify({ kind: 'models' }),
      problem: (name, error) => diagnostics.record({ source: 'process', what: msg`附加包「${name}」`, message: String(error?.message ?? error), stack: error?.stack }).catch(() => {}),
      give: () => ({
        language: currentLanguage, createTag, httpError, estimateTokens, promptRules,
        chatExists: id => store.getChat(id).then(() => true, error => error.status !== 404),
        learnContext: heard => store.learnModelContext(heard),
      }),
      ...addonOptions,
    })
  }
  // 设置 → 更多 → 更新. A restart after an update starts the server the way this one was started.
  let listenArg
  const updater = createUpdater({
    features,
    proxy: () => isolation.proxy,
    busy: () => writing() || (addons?.busy() && 'addons'),
    onShutdown,
    dataRoot: store.dirs.root,
    // A server started from a console (no idle exit) comes back hidden, so it should still quit on its own.
    relaunch: () => ({ port: access.port, data: store.dirs.root, edition: features.edition, idleExit: Math.round(idleExitMs / 1000) || 60, proxy, listen: listenArg }),
    ...update,
  })

  // Only a host can provide a pinned config and storage outside chat/backup data.
  // Official builds pin the stable feed. Tests inject a temporary loopback origin and key.
  // A newly shipped origin needs an explicit choice even if the device has seen
  // the original release-check notice. A local rehearsal has no new external source.
  const privacyVersion = contentUpdates?.channel === 'stable' ? PRIVACY_NOTICE + 1 : PRIVACY_NOTICE
  let content = null
  let contentError = null
  // The parameters of this run (server/update/content/tune.mjs): a 小修复's, else the app's own.
  const tune = () => tuned(content?.tune())
  let closingContent
  const closeContent = () => (closingContent ??= content?.close())
  async function startContent() {
    if (!contentUpdates) return
    try {
      if (contentUpdates.invalid) throw new Error('小修复构建配置不匹配')
      const root = path.resolve(contentUpdates.root)
      const rel = path.relative(path.resolve(store.dirs.root), root)
      if (!rel || !(rel.startsWith('..' + path.sep) || path.isAbsolute(rel))) throw new Error('小修复目录必须独立于用户数据')
      content = await openContent({
        ...contentUpdates, mobile: ['android', 'ios'].includes(features.edition), proxy: () => isolation.proxy,
        permit: async () => (await allowed()) && (await updater.status()).autoCheck !== false,
        busy: () => updater.working(),
      })
      features.contentUpdates = contentUpdates.sources
    } catch {
      contentError = '小修复无法启动，已使用内置资源。请检查目录、构建和签名配置。'
      features.contentUpdates = []
    }
  }

  /** The media settings for the page: secrets only as "set, ends in …". */
  async function mediaSettingsView(settings) {
    const novelai = await media.naiStatus()
    return {
      // naiUrl: where NovelAI's requests go (novelai.json), for a 生图方案 to keep and to tell which one is in use.
      media: { ...settings, naiUrl: novelai.url },
      workflow: media.describeWorkflow(await media.loadWorkflow()),
      workflows: await media.purposeWorkflows(),
      novelai,
      ownBackends: await media.ownBackends(),
      voiceKey: await media.ttsKeyStatus(),
      voiceKeys: await media.voiceKeys(),
      // 手动填地址: whether the address written in has its key (image-keys.json), never the key.
      imageKey: await media.imageKeyStatus(settings.imageUrl),
      // 一键备齐 leaves the 表情 out when they would be drawn anew rather than from the 立绘.
      drawsFromPicture: await media.drawsFromPicture(settings),
    }
  }

  // Every open page holds one /api/presence stream. With none open, the idle
  // countdown runs; any request restarts it, and a turn still generating
  // postpones it.
  const presence = new Set()
  // Only bin/start.mjs opts in. Never accept relaunch arguments from the page.
  const desktop = features.edition === 'personal' ? boot : null
  let preparing = false
  let leaving = false
  const health = () => ({ ok: true, app: 'agent-tavern', version: VERSION, edition: features.edition, instance })
  let transfers = 0
  const restartBusy = () => transfers > 0 || writing() || updater.working() || backup.status().state === 'running' || sync.busy()
  let idleTimer = null
  function armIdle() {
    clearTimeout(idleTimer)
    // Open to phones (手机访问): a phone in the background drops its stream, and the server must stay up for it.
    if (!idleExitMs || !onShutdown || presence.size || access.mode === 'lan' || sync.serverPort()) return
    idleTimer = setTimeout(() => {
      if (presence.size) return
      if (preparing || writing() || updater.working()) return armIdle()
      onShutdown()
    }, idleExitMs)
    idleTimer.unref?.()
  }

  // What changed in a chat or card, from this page or another (a phone on the local network): every
  // open page hears of it on its presence stream and reads it again if it shows it. Ids only, no content.
  function tellPages(change) {
    const line = `data: ${JSON.stringify({ type: 'changed', ...change })}\n\n`
    for (const res of presence) res.write(line)
  }
  // 通知 (plans/56 第三节): something a plugin with `system` reads, saved: { chatId, nodeId, revision, eventId, kind }, no
  // content, once, to the pages (which pass it on only to the frames that should hear it: shared/plugin-notices.js);
  // the archive and the 记忆簿 to the server's sandbox too, as `compacted` and `memoryChanged` (card-scripts.mjs: only a
  // plugin's script with `system` hears them). Not kept for a page that is not there.
  let noticeCount = 0
  // Each plugin's readings aloud of the last minute (plugin-voice.mjs).
  const voiceCounter = createVoiceCounter()
  const SANDBOX_NOTICES = { compaction: 'compacted', memory: 'memoryChanged' }
  function notice(chat, kind, nodeId = null) {
    if (!chat?.id) return
    const said = { chatId: chat.id, nodeId: nodeId ?? activePath(chat).at(-1)?.id ?? null, revision: chat.updatedAt ?? null, eventId: `${Date.now().toString(36)}-${(++noticeCount).toString(36)}`, kind }
    const line = `data: ${JSON.stringify({ type: 'notice', notice: said })}\n\n`
    for (const res of presence) res.write(line)
    const event = SANDBOX_NOTICES[kind]
    if (event) {
      store.getCard(chat.cardId).catch(() => null)
        .then(card => engine.cardScripts.emit(card, chat, event, [said], activePath(chat), 'global'))
        .catch(() => {})
    }
  }
  store.onChange(tellPages)
  // 多端同步's news (a sync done, what waits, a device paired): the 多端同步 window and the 设置 badge hear it.
  sync.onEvent(event => {
    // Settings from another device bring which of the workshop's plugins wrote into chats there.
    if (event.what === 'settings') store.getSettings().then(settings => writersChanged(settings.pluginWriters ?? {}), () => {})
    const line = `data: ${JSON.stringify(event)}

`
    for (const res of presence) res.write(line)
  })

  // The plugins from the workshop that wrote into chats, with their files (第九次复核 X2, X3): every chat this sends carries
  // the record as it is now (a new chat, an import, a fork, a reply's push: 第十次复核 Y1), and open pages, on this device or
  // another, hear when it changes and read it again. Null until read first.
  // With a stamp that only grows (第十一次复核 Z4): a page keeps the newest it heard, never one an answer sent earlier
  // brings later.
  let writersNow = null
  let writersStamp = Date.now()
  store.getSettings().then(settings => {
    if (writersNow === null) writersNow = settings.pluginWriters ?? {}
  }, () => {})
  const writersChanged = next => {
    writersNow = next
    writersStamp = Math.max(Date.now(), writersStamp + 1)
    tellPages({ kind: 'pluginWriters' })
  }
  onPluginWriters(writersChanged)
  const chatView = chat => (writersNow ? { ...viewOfChat(chat), pluginWriters: writersNow, pluginWritersStamp: writersStamp } : viewOfChat(chat))
  const withStamp = (settings, stamp = writersStamp) => ({ ...settings, pluginWritersStamp: stamp })
  /**
   * Who wrote, for a write that is not a turn (the chat's variables, a message, the opening, regex: 第十四次复核 F6): as
   * turnWriters, null when nobody said.
   */
  async function writersOf(value) {
    if (value === undefined || value === null || value === '') return null
    const list = await turnWriters(value)
    return list.length ? list : null
  }
  /**
   * Who wrote a player's message (the turn's `by`): each checked first, then at most ten kept (第十三次复核 R5). One the
   * app cannot tell for a plugin from the workshop, or more than it keeps, leaves `plugin:unknown`: the page holds the
   * message as it holds a plugin's, and says it cannot tell whose.
   */
  async function turnWriters(value) {
    const asked = (Array.isArray(value) ? value : [value]).filter(one => one !== undefined && one !== null && one !== '')
    const kept = []
    let unknown = asked.length > 50
    for (const one of asked.slice(0, 50)) {
      // Only a name: anything else (a list in the list, an object) is one it cannot tell.
      const who = typeof one === 'string' ? await workshopWriter(store, one) : null
      if (!who) unknown = true
      else if (!kept.includes(who)) kept.push(who)
    }
    return [...kept.slice(0, 10), ...(unknown || kept.length > 10 ? ['plugin:unknown'] : [])]
  }

  function holdPresence(req, res) {
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
    res.write('retry: 3000\n\n')
    presence.add(res)
    clearTimeout(idleTimer)
    const ping = setInterval(() => res.write(': ping\n\n'), 20_000)
    req.on('close', () => {
      clearInterval(ping)
      presence.delete(res)
      armIdle()
    })
  }

  /** 边玩边整理 for a chat view: under way, or why the last one failed. */
  function tidyState(id) {
    const error = engine.tidyError(id)
    const progress = engine.condenseProgress(id)
    return { ...(engine.isTidying(id) ? { tidying: true } : {}), ...(progress ? { condensing: progress } : {}), ...(error ? { memoryError: error } : {}) }
  }

  /**
   * ChatGPT 会员 (server/chatgpt/): the player's own sign-in, and its models as one more of the app's own backends. Nothing
   * goes out here. `listing`: the model list being read, right after a sign-in too, so the page is told of both at once.
   */
  function createChatgpt() {
    const endpoints = chatgptOptions.endpoints ?? OPENAI
    const text = (url, options) => fetchText(url, { ...options, proxy: isolation.proxy })
    const login = createChatgptLogin({ file: path.join(store.dirs.root, 'chatgpt-login.json'), endpoints, fetchText: text })
    const plan = createChatgptPlan({
      file: path.join(store.dirs.root, 'chatgpt-plan.json'), login, endpoints, fetchText: text,
      proxy: () => isolation.proxy, origin: currentOrigin, learnContext: heard => store.learnModelContext(heard),
    })
    const missing = () => {
      const { state } = login.view()
      return httpError(400, state === 'ready' ? msg`还没有取到 ChatGPT 会员的模型：到「模型供应商」的「ChatGPT 会员」里点「重新获取」，或者换一个模型`
        : state === 'expired' ? msg`ChatGPT 的登录失效了：到「模型供应商」的「ChatGPT 会员」里重新登录，或者换一个模型`
          : state === 'no-plan' ? msg`ChatGPT 登录了，但没有允许使用会员额度：到「模型供应商」的「ChatGPT 会员」里重新登录并同意，或者换一个模型`
            : msg`还没登录 ChatGPT：到「模型供应商」的「ChatGPT 会员」里登录，或者换一个模型`)
    }
    addApi(plan.api, plan.complete, { pictures: true, missing })
    const self = { login, plan, listing: null, failed: '' }
    self.list = () => (self.listing ??= plan.refreshModels().then(() => { self.failed = '' }, error => {
      self.failed = error.message
      throw error
    }).finally(() => { self.listing = null }))
    login.onChange(() => {
      self.failed = ''
      if (login.view().state === 'ready') self.list().catch(() => {})
    })
    return self
  }

  /** What the page shows of it. Another device is told neither the account nor what went wrong with a sign-in it cannot make. */
  async function chatgptView() {
    await chatgpt.listing?.catch(() => {})
    const { state, email = '', error = null } = chatgpt.login.view()
    const local = !currentOrigin().remote
    const trouble = error ?? (state === 'ready' && chatgpt.failed ? { code: 'models', message: chatgpt.failed } : null)
    return { available: true, local, state, ...(local ? { email, error: trouble } : {}), models: chatgpt.plan.providers()[0]?.models ?? [], ...chatgpt.plan.settings() }
  }

  /** Signing in and out, the list and the switches: only on the computer CicaTavern runs on. */
  const chatgptHere = work => async (...args) => {
    if (currentOrigin().remote) throw httpError(403, msg`只能在运行 CicaTavern 的电脑上操作`)
    const more = await work(...args)
    return { ...(await chatgptView()), ...more }
  }

  // The first open used to parse the entire chat again merely to offer
  // a macro upgrade. Reuse the exact chat, card and books of that open.
  async function macroRulesOf(chat, loaded) {
    const policy = macroPolicyOf(chat)
    if (policy >= MACRO_POLICY) return { policy, current: MACRO_POLICY, usesNew: false }
    const card = loaded?.card ?? await store.getCard(chat.cardId).catch(() => null)
    const books = loaded?.books ?? (card ? await booksForCard(store, card, null, chat) : [])
    const [preset, globalScripts, regexSets] = await Promise.all([
      presetFor(store, chat.presetId).catch(() => null), store.getRegex(), store.getRegexSets(),
    ])
    // The author's note and regex replacements can also refer to the newer macros.
    const usesNew = books.some(book => book.entries.some(entry => usesNewMacros(entry.content))) || (preset?.prompts ?? []).some(p => usesNewMacros(p.content))
      || usesNewMacros(card?.postHistoryInstructions) || scriptsOf(card, preset, globalScripts, regexSets, chat.regexChanges).some(script => !script.disabled && usesNewMacros(script.replaceString))
    return { policy, current: MACRO_POLICY, usesNew }
  }

  /**
   * What a chat's card frames read (compat.js): its books' names, its variables, the persona, the key its pictures
   * open with (avatarKey) and which pictures the card has (CicaTavern.assetUrl, web/shared/frame-assets.js).
   */
  async function frameInfoOf(chat) {
    const [card, settings] = await Promise.all([store.getCard(chat.cardId), store.getSettings()])
    const [books, { persona }, assets, ui, library, cardVars, mirrorAnchors, personas, presets] = await Promise.all([booksForCard(store, card, settings), chatPicks(store, chat, card), cardAssets(card), frameUiOf(card), store.listBookNames().catch(() => []), engine.cardScripts.variablesOf(card), engine.cardScripts.anchorsOf(card).catch(() => []), store.getPersonas(), store.listPresetSummaries(presetName)])
    // 卡片界面代码: which version (its address changes with it, so frames keep it cached) and the libraries it uses.
    const frameUi = ui ? { v: ui.v, libs: ui.libs, need: ui.need } : null
    // The library's books by name too (library): Tavern Helper reads any imported book by name, used by the chat or not.
    // mirrorAnchors: the card's own markup its scripts look for (plans/63, compat.js frameMirror).
    // Optional: failure of this hint must not block loading the conversation.
    const macroRules = !card.direct && !chat.noticeEdited ? await macroRulesOf(chat, { card, books }).catch(() => null) : null
    return { ...(macroRules ? { macroRules } : {}), books: { ...bookNames(books, card, settings.globalBookIds ?? [], chat), library }, vars: chat.frameVars ?? {}, globalVars: settings.globalVars ?? {}, ...(Object.keys(cardVars).length ? { cardVars } : {}), persona: { description: playerOf(card, persona, chat.names.user).description ?? '' }, personas: { current: persona.id, description: persona.description ?? '', items: personas.items.map(({ id, name }) => ({ id, name })) }, presets: { names: presets.map(one => one.name), loaded: presets.find(one => one.id === chat.presetId)?.name ?? stockName(chat) }, avatarKey: avatarKey(chat.cardId), assets, frameUi, ...(card.alternateGreetings?.length && activePath(chat).length === 1 ? { openingTexts: greetingsOf(card) } : {}), ...(mirrorAnchors.length ? { mirrorAnchors } : {}) }
  }

  /**
   * 卡片界面代码: the entries of the card's own world books named @frame-ui (or @frame-ui…, joined in order), the code
   * a frame whose HTML says @frame-ui loads once, by address (web/render.js), instead of each message carrying it.
   * Kept closed in the book, so the model never reads it. → { code, v, libs, need }, or null when the card has none; `need`:
   * what the page cannot tell of code it never sees (web/shared/frame-world.js worldNeed).
   */
  async function frameUiOf(card) {
    const linked = await Promise.all((card.worldbookIds ?? []).map(id => store.getBook(id).catch(() => null)))
    // The same test the workshop's scan counts these by (scan.mjs isFrameUiEntry).
    const parts = [card.book, ...linked].flatMap(book => book?.entries ?? [])
      .filter(isFrameUiEntry)
      .map(entry => String(entry.content))
    if (!parts.length) return null
    // As a frame runs it (host-window.js); its version is of that, so one a browser kept from before is not used.
    const code = reachHost(parts.join('\n;\n'))
    return { code, v: createHash('sha256').update(code).digest('hex').slice(0, 16), libs: librariesUsed(code), need: worldNeed(code).why }
  }

  /** A card's pictures by name for its frames; none when they cannot be read (a frame then finds none). */
  async function cardAssets(card) {
    const [drawn, places, cgs, images, game, art] = await Promise.all([
      views.sprites(card.id).catch(() => ({})),
      views.scenes(card.id).catch(() => ({})),
      views.cgs(card.id).catch(() => ({})),
      views.images(card.id).catch(() => ({})),
      views.game(card.id).catch(() => null),
      artStyles.read(card.id).catch(() => null),
    ])
    const [cached, files] = await Promise.all([assetCache.index(card), cardFiles.list(card.id)])
    const index = assetIndexOf({ roster: card.media?.roster ?? [], sprites: drawn.sprites, expressions: drawn.expressions, outfits: drawn.outfits, closet: drawn.closet, scenes: places.scenes ?? [], groups: cgs.groups ?? [], images, game, art })
    return { ...index, ...(files.length ? { files } : {}), ...(cached.length ? { cached } : {}) }
  }

  // SillyTavern's request events, to the scripts on the page that sent the turn (page-request.mjs).
  const pageAsks = createPageAsks({ newId: () => randomUUID() })
  const receipts = replyReceipts()

  /**
   * The plugin that writes the archive of a turn's automatic compaction, on the page that sent the turn
   * (web/plugin-compaction.js), as engine.runTurn takes it: `ask(nodeId)` → what the page answered, null for none.
   * One that is off, gone or not allowed: null, and the app writes it as if none had been named.
   */
  async function turnCompactor(res, send, chatId, id) {
    const plugin = await apiPlugin(id, 'compact').catch(() => null)
    if (!plugin) return null
    const ask = pageAsks.forStream({
      chatId, waitMs: compactMs, onClose: gone => res.once('close', gone),
      tell: asked => emitTurn(send, { type: 'compact_request', id: asked.id, nodeId: asked.request.nodeId, plugin: plugin.id }),
      late: () => ({ error: msg`等了 ${Math.round(compactMs / 1000)} 秒还没写完` }),
    })
    return { id: plugin.id, name: plugin.name, memory: plugin.uses.includes('memoryWrite'), ask: nodeId => ask({ nodeId }) }
  }

  async function streamTurn(res, chatId, args, { shared = false, pageScripts = false, compactor = '', replyTicket } = {}) {
    let activity, finishReceipt
    const book = httpError(409, msg`这是读小说的对话，不能在这里写；想接着这个故事玩，可以照这部小说做一张卡`)
    const begin = chat => {
      if (isBookChat(chat)) throw book
      if (chat && onReplyActivity) activity = replyActivity(onReplyActivity, chatId)
      if (chat) finishReceipt = receipts.start(chatId, replyTicket)
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
    }
    const send = event => {
      activity?.hear(event)
      if (event.type === 'done') finishReceipt?.(event)
      // Other pages showing this chat say it is being written (and show the turn once it is saved).
      if (event.type === 'start') tellPages({ kind: 'chat', id: chatId, running: true })
      if (event.type === 'done' && shared === '2') {
        const encoded = encodeAnswer(event)
        if (encoded !== event) event = { ...encoded, sharedStates: 2 }
      }
      res.write(`data: ${JSON.stringify(event)}\n\n`)
    }
    background.turnStarted()
    const what = `${args.continueId ? msg`继续生成` : args.userNodeId ? msg`重新生成` : msg`生成回复`} · ${chatId}`
    try {
      const askPage = pageScripts ? pageAsks.forStream({ chatId, tell: asked => emitTurn(send, { type: 'page_request', id: asked.id, request: asked.request, canUseTools: asked.canUseTools }), onClose: gone => res.once('close', gone) }) : null
      const writer = compactor ? await turnCompactor(res, send, chatId, compactor) : null
      const turn = await engine.runTurn(chatId, args, send, { keepCut: true, onRead: begin, askPage, compactor: writer })
      const { nodeId, cut, warnings } = turn
      // A reply that stopped partway stays as it is: nothing more is asked of a provider that just went, or of one told to stop.
      // An incomplete settings save is not a failed generation: the reply is whole and saved, so what follows a
      // reply (补写变量, 选项, 边玩边整理) follows this one too, and the page is told of the warning with it.
      const chat = cut ? turn.chat : await autoChoices(chatId, await autoFill(chatId, turn.chat, nodeId, send, what), nodeId, send, what)
      const said = cut?.message ? localize(cut.message) : ''
      if (said) await diagnostics.record({ source: 'turn', status: cut.status, message: said, stack: '', model: await turnModel(chatId), detail: cut.detail }).catch(() => {})
      const viewing = span('chat.view')
      const view = chatView(chat)
      viewing({ messages: view.path.length })
      emitTurn(send, { type: 'done', nodeId, chat: shared === '1' ? shareStates(view) : view, ...(warnings?.length ? { warnings } : {}), ...(cut ? { cut: { stopped: cut.stopped, message: said } } : {}), ...(trace() ? { perf: traceReport() } : {}) })
      await noteTurn(what, chat, chat.nodes[nodeId]).catch(() => {})
      if (cut) return res.end()
      // 边玩边整理 (长期记忆), on its own once the turn is in: the pages hear when it starts and when it ends.
      let tidyStarted = false
      runWithOrigin({ kind: 'background' }, () => engine
        .tidyMemory(chatId, nodeId, { onStart: () => { tidyStarted = true; tellPages({ kind: 'chat', id: chatId }) } }))
        .then(() => { if (tidyStarted) tellPages({ kind: 'chat', id: chatId }) })
        // After it: a memory a plugin's task writes while the tidy asks its model would have the answer thrown away.
        .then(() => runWithOrigin({ kind: 'background' }, () => background.afterTurn(chatId, nodeId)))
    } catch (error) {
      // Another request can hold the reservation before it has identified a book.
      // Only this pre-stream conflict needs a fallback read. Normal turns still read twice.
      if (error === book || (!res.headersSent && error.status === 409 && isBookChat(await store.getChat(chatId).catch(() => null)))) {
        return sendJson(res, 409, { error: book.message })
      }
      // Busy or missing chat: keep the existing SSE error contract.
      if (!res.headersSent) begin(null)
      emitTurn(send, { type: 'error', status: error.status ?? 500, message: localize(error.message), ...(error.contextFull ? { contextFull: true } : {}), ...(error.picturesRefused ? { picturesRefused: true } : {}) })
      // Stopped by the player (499) is no error. One without a status is this app's own mistake: its stack too.
      // In the log before the stream ends.
      if (error.status !== 499) {
        await diagnostics.record({ source: 'turn', status: error.status ?? 500, message: localize(error.message), stack: error.status ? '' : error.stack, model: await turnModel(chatId), detail: error.detail }).catch(() => {})
      }
      await diagnostics.note({ what, detail: error.status === 499 ? msg`已停止` : msg`出错 ${error.status ?? 500}` }).catch(() => {})
    } finally {
      activity?.close()
      finishReceipt?.()
    }
    res.end()
  }

  /** 自动补写变量: the reply just written has no readable update block. One that fails leaves the reply as it is, with its 补写变量 button. */
  async function autoFill(chatId, chat, nodeId, send, what) {
    const node = chat.nodes[nodeId]
    const settings = await store.getSettings()
    // A story that stops midway is written on first (the block comes with the rest of it); so is one still cut at the
    // output limit with no update block in it, which may not have got to its end.
    if (settings.autoFillUpdate === false || waitsForRest(node?.api?.truncated) || (node?.api?.truncated === true && !node.updateUnread) || !(await engine.missesUpdate(chat, node)) || !(await engine.mayFillUnasked(chat, node))) return chat
    emitTurn(send, { type: 'filling' })
    try {
      return await runWithOrigin({ kind: 'background' }, () => engine.fillUpdate(chatId, nodeId))
    } catch (error) {
      if (error.status !== 499) await diagnostics.note({ level: 'warn', what, detail: msg`自动补写变量没成功：${localize(error.message)}` }).catch(() => {})
      return store.getChat(chatId)
    }
  }

  /**
   * 自动补写选项: the reply just written on a built-in preset that asks for <choices> has none (engine.missesChoices).
   * Written as 补写选项 writes them, with the next turn's context; one that fails leaves the reply with its button.
   */
  async function autoChoices(chatId, chat, nodeId, send, what) {
    const node = chat.nodes[nodeId]
    const settings = await store.getSettings()
    if (settings.autoFillChoices === false || node?.api?.truncated || !engine.missesChoices(chat, node) || !(await engine.mayFillUnasked(chat, node))) return chat
    emitTurn(send, { type: 'choosing' })
    try {
      return await runWithOrigin({ kind: 'background' }, () => engine.rewriteChoices(chatId, nodeId, { auto: true }))
    } catch (error) {
      if (error.status !== 499) await diagnostics.note({ level: 'warn', what, detail: msg`自动补写选项没成功：${localize(error.message)}` }).catch(() => {})
      return store.getChat(chatId)
    }
  }

  /** A turn that went through, in the operations log: model, time, tokens; a warning for what went wrong in it. */
  async function noteTurn(what, chat, node) {
    if (!node) return
    const usage = node.usage ?? {}
    const seconds = node.timing?.totalMs ? `${(node.timing.totalMs / 1000).toFixed(1)} s` : ''
    const tokens = msg`输入 ${(usage.input ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0)}（缓存 ${usage.cacheRead ?? 0}） · 输出 ${usage.output ?? 0}`
    await diagnostics.note({ what, detail: [node.model, seconds, tokens].filter(Boolean).join(' · ') })
    if (node.api?.more) await diagnostics.note({ what, detail: msg`回复写到了输出上限，自动接着写了 ${node.api.more} 次` })
    if (node.api?.searchDropped) await diagnostics.note({ what, detail: msg`这一轮带着工具，本应用在 Gemini 原生接口上同时启用时优先使用函数工具，联网搜索没有带上` })
    // 插件请求钩子 (transport-turn.mjs summary): who changed this turn's request or reply, and how.
    const hooks = node.api?.transport
    if (hooks) {
      const parts = [
        hooks.changed?.length ? msg`改了请求：${hooks.changed.join('、')}` : '',
        hooks.system ? msg`系统提示被插件改过（提示词缓存会失效）` : '',
        hooks.history ? msg`历史被插件改过（提示词缓存会失效）` : '',
        hooks.replace ? msg`流式替换 ${hooks.replace} 条` : '',
        hooks.after?.length ? msg`回复被改过：${hooks.after.join('、')}` : '',
        ...(hooks.rescues ?? []).map(one => msg`「${one.plugin}」补救断掉的回复（${one.kind}，${one.action === 'retry' ? msg`重发` : msg`续写`}，第 ${one.round} 次）`),
      ].filter(Boolean)
      await diagnostics.note({ what, detail: msg`插件请求钩子（${(hooks.plugins ?? []).join('、')}）：${parts.join('；') || msg`没有改动`}` })
    }
    const scripts = node.api?.pageRequest
    if (scripts) await diagnostics.note({ what, detail: [msg`卡或预设的脚本改了请求：${scripts.by.join('、')}`, scripts.system || scripts.history ? msg`系统提示或历史被改过，提示词缓存会失效` : ''].filter(Boolean).join('；') })
    if (node.api?.truncated === 'stopped') await diagnostics.note({ what, detail: msg`已停止，写好的部分留下了` })
    else if (node.api?.thoughtOnly) await diagnostics.note({ level: 'warn', what, detail: msg`模型只写了思考，没写正文，这一轮留下了` })
    else if (node.api?.truncated === 'broken') await diagnostics.note({ level: 'warn', what, detail: msg`回复写到中途断了，写好的部分留下了` })
    else if (node.api?.truncated === 'timeout') await diagnostics.note({ level: 'warn', what, detail: msg`上游写到中途停住，应用等到超时断开了，写好的部分留下了` })
    else if (node.api?.truncated === 'filtered') await diagnostics.note({ level: 'warn', what, detail: msg`上游模型的内容审查截住了回复，写好的部分留下了（停止原因：${node.api.stop}）` })
    else if (node.api?.truncated === 'dropped') await diagnostics.note({ level: 'warn', what, detail: msg`上游没写完就结束了回复，写好的部分留下了（停止原因：${node.api.stop ?? '—'}）` })
    else if (node.api?.truncated === 'halfway') await diagnostics.note({ level: 'warn', what, detail: msg`上游报的是正常结束，但回复停在半句（停止原因：${node.api.stop ?? '—'}）` })
    else if (node.api?.truncated) await diagnostics.note({ level: 'warn', what, detail: node.api.truncated === 'paused' ? msg`联网搜索还没结束，回复停在了中途` : msg`回复写到了输出上限，后面被截断（末尾的选项、变量块可能缺了）` })
    // A cut-off reply already says its update block may be missing.
    else if (await engine.missesUpdate(chat, node)) await diagnostics.note({ level: 'warn', what, detail: node.updateUnread ? msg`这张 MVU 卡的回复写了变量更新块，但一条也读不出来，状态没跟着这一轮变（回复下方有「补写变量」）` : msg`这张 MVU 卡的回复没写变量更新块（<UpdateVariable>），状态没跟着这一轮变（回复下方有「补写变量」）` })
    if (node.timing?.gapMs >= 8000) await diagnostics.note({ what, detail: msg`写的中途，上游最长有 ${Math.round(node.timing.gapMs / 1000)} 秒没有发来内容` })
    if (node.templateErrors?.length) await diagnostics.note({ level: 'warn', what, detail: msg`回复里的 EJS 模板出错：${node.templateErrors.map(String).join(' / ').slice(0, 400)}` })
    // What went to the model is kept on the player's message: noted with its first reply, not again for each other one.
    const asked = chat.nodes[node.parent]
    if (asked?.templateErrors?.length && asked.role === 'user' && Object.values(chat.nodes).filter(other => other.parent === asked.id).length === 1) {
      await diagnostics.note({ level: 'warn', what, detail: msg`发给模型的内容里有 EJS 模板出错：${asked.templateErrors.map(String).join(' / ').slice(0, 400)}` })
    }
  }

  /** The model a chat's turns go to, as the model menu names it. */
  async function turnModel(chatId) {
    const [chat, settings, providers] = await Promise.all([store.getChat(chatId).catch(() => null), store.getSettings(), store.getProviders()])
    const ref = chat?.model || settings.model
    return refLabel(ref, providers) ?? ref
  }

  /**
   * An API request that failed goes to the error log (not the log's own routes, nor one the page
   * cancelled) before its answer goes out: whoever has the answer finds it in the log. One that
   * changed something goes to the operations log, so the steps before an error can be retraced.
   */
  function holdFailures(req, res) {
    const end = res.end
    res.end = (...args) => {
      res.end = end
      const pathname = requestUrl(req)?.pathname ?? ''
      // Only requests let in (logFailures, set past the gate): a device without the key, or a website poking at
      // made-up addresses, can't fill the log and push the real errors out of it.
      const counted = res.logFailures === true && pathname.startsWith('/api/') && !UNLOGGED.test(pathname)
      if (counted && req.method !== 'GET' && res.statusCode < 400) {
        diagnostics.note({ what: `${req.method} ${pathname}`, detail: sentFields(pathname, req.loggedBody) }).catch(() => {})
      }
      const failed = res.logFailures === true && res.statusCode >= 400 && res.statusCode !== 499 && typeof res.errorText === 'string' && pathname.startsWith('/api/') && !pathname.startsWith('/api/diagnostics')
      if (!failed) return end.apply(res, args)
      diagnostics.record({ source: 'request', what: `${req.method} ${pathname}`, status: res.statusCode, message: res.errorText, stack: res.errorStack, detail: res.errorDetail })
        .catch(() => {})
        .finally(() => {
          if (!res.writableEnded) end.apply(res, args)
        })
      return res
    }
  }

  /** A card's own book as an imported one, with the SillyTavern fields its picture's card JSON has (standaloneBook). */
  async function ownBookCopy(cardId, name = '') {
    const card = await store.getCard(cardId)
    if (!card.book) throw httpError(404, msg`这张卡没有自带世界书`)
    const raw = await cardRaw(store, card)
    const data = raw?.data && typeof raw.data === 'object' ? raw.data : raw
    return standaloneBook(card.book, data?.character_book ?? null, { name: typeof name === 'string' ? name : '' })
  }

  /** The card a SillyTavern export writes: with `?regex=sets`, the 正则集 attached to it after its own scripts. */
  async function exportedCard(cardId, url) {
    const card = await withRulebook(await store.getCard(cardId))
    // 定制外观的图 go along as data (st-export.mjs withLookPictures): a card file has nowhere else to keep them.
    const look = { ...card, lookPictures: (await lookPictures.embedded(card)).vars }
    return url.searchParams.get('regex') === 'sets' ? withAttachedScripts(look, await store.getRegexSets()) : look
  }

  /** A card as it leaves the app: its rule book, kept beside it, goes along. */
  async function withRulebook(card) {
    const [game, sim] = await Promise.all([rulebooks.portable(card.id), simbooks.portable(card.id)])
    return { ...card, ...(game ? { game } : {}), ...(sim ? { sim } : {}) }
  }

  /** 开场页的图 (a JPEG) written beside a saved card, which says when (save the card after). */
  async function writeCoverArt(card, jpeg) {
    await writeFile(store.coverArtPath(card.id), jpeg)
    card.coverArt = Date.now()
  }

  /** Every card as the list shows it (cardSummary), from what the store keeps: enough to find one by its name, group or books. */
  const cardRows = async () => (await store.listCardSummaries(cardSummary)).flatMap(row => (row.summary ? [row.summary] : []))

  // `replace`: update that card in place (its chats, picture and voice settings, cast and
  // linked worldbooks stay). Otherwise a new card, which still takes over the settings and
  // reference pictures of an older version of itself, so deleting that one loses nothing.
  // `pack`: the zip the card file comes from (uploadedPack), instead of a file in the body.
  /**
   * `workshop`: put in by the workshop. Marked so from the first save (workshopScripts, held to no address until the
   * workshop says what it may reach: local.mjs cardScripts), so one whose install stops part-way is still known as the
   * workshop's when its list cannot be read (the reviewer's 9 on 51e5c05). A file read in never carries the mark.
   */
  async function importCard(body, pack = null, { workshop = false } = {}) {
    const { card, avatar, raw = null, game = null, sim = null, coverArt = null } = readCardUpload(body, pack?.card)
    await pack?.checkFiles?.()
    // The file it came from, by SHA-256, and the card as it was then: 工坊 says when that is a version it reviewed
    // (and stops saying so once the card is changed here). Not for a card out of a zip.
    const fileSha256 = !pack && typeof body.data === 'string' ? createHash('sha256').update(Buffer.from(body.data, 'base64')).digest('hex') : null
    const stamp = target => {
      bindRoster(target)
      if (fileSha256) Object.assign(target, { fileSha256, filePrint: cardPrint(target) })
      else delete target.fileSha256
    }
    if (typeof body.replace === 'string' && body.replace) {
      const old = await store.getCard(body.replace)
      asNextVersion(card, old, { avatar: Boolean(avatar), coverArt: Boolean(coverArt) })
      if (coverArt) await writeCoverArt(card, coverArt)
      // A new version from a file without a picture keeps the old picture, with the new version's card data in it:
      // exports take what the app does not keep (character_version, Tavern Helper scripts…) from there.
      let picture = avatar
      if (!picture && old.hasAvatar) {
        const before = await readFile(store.avatarPath(old.id)).catch(() => null)
        try {
          // This app's own export carries no SillyTavern JSON: the old picture's stays the base, as exports read it.
          picture = before ? writeCardPng(before, sillyTavernCard(card, raw ?? (await cardRaw(store, old, before)))) : null
        } catch {
          picture = null // not a PNG (a picture set by hand): kept as it is
        }
      }
      stamp(card)
      await store.saveCard(card, picture)
      // A file without a picture whose card has none either: the JSON stays beside it, for its exports (cardRaw).
      if (raw || avatar) await keepCardSource(store, card.id, raw, { picture: Boolean(avatar) || Boolean(picture) })
      if (raw) await cardScriptsFor(store).remember(card.id, raw)
      await rulebooks.arrive(card.id, game)
      await simbooks.arrive(card.id, sim)
      return { ...cardSummary(card), updated: old.name }
    }
    card.hasAvatar = Boolean(avatar)
    // And as not finished (workshopPending, cleared once the workshop has said what it may do: local.mjs cardScripts):
    // held until then, listed or not (the reviewer's low on b030a1e).
    if (workshop) Object.assign(card, { workshopScripts: { uses: [], hosts: [], sha256: '', code: false }, workshopPending: true })
    // A new version of a card goes into the same group as the old one.
    const previous = previousVersion(await cardRows(), card)
    if (previous?.group) card.group = previous.group
    delete card.coverArt
    stamp(card)
    await store.saveCard(card, avatar)
    // A card from a JSON file has no picture to keep that file in: it is kept beside the card (cardRaw).
    if (raw && !avatar) await keepCardSource(store, card.id, raw)
    // 开场页的图: the file's own, else the older version's.
    if (coverArt) await writeCoverArt(card, coverArt)
    else if (previous?.coverArt && (await copyFile(store.coverArtPath(previous.id), store.coverArtPath(card.id)).then(() => true, () => false))) card.coverArt = Date.now()
    if (card.coverArt) await store.saveCard(card)
    // Its scripts that run here, kept now: a JSON card has no picture to read them from later.
    if (raw) await cardScriptsFor(store).remember(card.id, raw)
    if (previous) {
      await media.inheritCardMedia(previous.id, card.id)
      if (card.assetBindings) {
        const inherited = await store.getCard(card.id)
        bindRoster(inherited)
        await store.saveCard(inherited)
      }
      await scenes.inherit(previous.id, card.id)
      await cardCgs.inherit(previous.id, card.id)
      await cardImages.inherit(previous.id, card.id)
      await cardFiles.inherit(previous.id, card.id)
      await artStyles.inherit(previous.id, card.id)
      await rulebooks.inherit(previous.id, card.id)
      await simbooks.inherit(previous.id, card.id)
      await music.inherit(previous.id, card.id)
      await rulebooks.arrive(card.id, game)
      await simbooks.arrive(card.id, sim)
      await picks.inheritCard(previous.id, card.id)
      await store.updateSettings(current => (current.cardPresets[previous.id] && !current.cardPresets[card.id] ? { cardPresets: { ...current.cardPresets, [card.id]: current.cardPresets[previous.id] } } : {}))
      return { ...cardSummary(card), inherited: previous.name }
    }
    await rulebooks.arrive(card.id, game)
    await simbooks.arrive(card.id, sim)
    return cardSummary(card)
  }

  /** A worldbook's JSON (导入世界书, or one in an 整合包) kept as a worldbook of its own. */
  async function importBookJson(json, name) {
    const book = normalizeBook(unwrapWorkspace(json), name, { standalone: true })
    await store.saveBook(book)
    return book
  }

  /** A preset's JSON (导入预设, or one in an 整合包) kept, with its Tavern Helper scripts beside it (preset-scripts.mjs). */
  async function importPresetJson(json, name) {
    const preset = importOwnPreset(json) ?? normalizePreset(json, name)
    const scripts = presetScriptsOf(json)
    if (scripts.length) withPresetScripts(preset, scripts)
    await store.savePresetScripts(preset.id, scripts)
    await store.savePreset(preset)
    return preset
  }

  // 导入角色卡 with a CharX or an 整合包 (card-bundle.mjs).
  const bundles = createBundles({ store, media, scenes, cardCgs, regex, importCard: (body, pack) => importCard(body, pack), importBook: importBookJson, importPreset: importPresetJson })

  /**
   * The card as 导出角色卡 writes it, for a pack: the PNG with the card in it, or the JSON for a card without one.
   * `withRules` false: without its rule book (游戏规则设置 not ticked), the one its picture came with included.
   */
  async function packedCardFile(cardId, withRules = true) {
    const kept = await store.getCard(cardId)
    const card = withRules ? await withRulebook(kept) : kept
    const picture = card.hasAvatar ? await readFile(store.avatarPath(cardId)).catch(() => null) : null
    const raw = await cardRaw(store, card, picture)
    const written = sillyTavernCard(forSillyTavern(card, raw), raw)
    if (!withRules) {
      const own = (written.data ?? written).extensions?.cicatavern
      if (own) {
        delete own.game
        delete own.sim
      }
    }
    try {
      if (picture) return { name: 'card.png', data: writeCardPng(picture, written) }
    } catch {
      // not a PNG (a picture set by hand): the card goes as JSON
    }
    return { name: 'card.json', data: Buffer.from(JSON.stringify(written, null, 2), 'utf8') }
  }

  /** The zip an import names (`body.pack`, from POST /api/card-packs), or null for a plain card file. */
  function uploadedPack(body) {
    if (typeof body?.pack !== 'string' || !body.pack) return null
    if (packUpload?.token !== body.pack) throw httpError(410, msg`上传的文件已经过期，请重新选一次`)
    return packUpload.pack
  }

  /**
   * 删除, the player's own and 工坊's: into the bin (设置 → 更多 → 改动和回收站), with its files, off the cards that mount
   * it and out of what picks it. `bin: false`: gone at once. → { changeId, value }
   */
  async function toBin(key, { by = PLAYER, bin = true } = {}) {
    const { changeId, value } = await changes.run({ by, what: 'delete' }, op => op.remove(key))
    if (!bin && changeId) await changes.purge(changeId)
    return { changeId, value }
  }
  /** 删除 a card: its chats stay, without a list to show them, and are there again when it comes back. */
  async function removeCard(id, options) {
    return { ok: true, changeId: (await toBin(`card:${id}`, options)).changeId }
  }
  /** 删除 a worldbook: the cards it was attached to let go of it too, and the global list (chats already skip a missing book). */
  async function removeBook(id, options) {
    const { changeId, value } = await toBin(`book:${id}`, options)
    return { ok: true, detached: value.cards, changeId }
  }
  /** 删除 a preset: the cards whose new chats used it go back to the default. */
  async function removePreset(id, options) {
    return { ok: true, changeId: (await toBin(`preset:${id}`, options)).changeId }
  }

  /** Whose frame it is, by the owner the page keeps for it (web/compat.js): a card's id, `preset:<id>`, `global:<name>`, `plugin:<id>`. */
  async function writerOfFrame(owner) {
    const [, kind, id] = /^(preset|global|plugin):(.*)$/s.exec(owner) ?? [null, 'card', owner]
    const name = kind === 'global' ? id
      : kind === 'plugin' ? (await plugins.get(id).catch(() => null))?.name
      : (await (kind === 'preset' ? store.getPreset(id) : store.getCard(id)).catch(() => null))?.name
    return { kind, id, name: name ?? '' }
  }

  /**
   * Changes taken back (`work`), then the chats that go by them: the open one (`chatId`) and those the changes were made
   * in have their fixed prefix built again, or the story would go on with what was just undone. Not while one of them is
   * being written to. `only`: the keys taken back, where that is not all of the records. → what `work` answered, with the
   * open chat as it is then.
   */
  async function aroundChats({ records, chatId, only = null }, work) {
    const about = only ?? records.flatMap(record => record.items.map(item => item.key))
    const busy = () => Object.assign(httpError(409, msg`正在生成，先停止`), { apiCode: 'busy' })
    // What went over to something else with them, newest first: it goes back as well.
    const went = new Map()
    for (const record of records) {
      if (record.undone) continue
      for (const [id, followed] of Object.entries(await changes.noted(record.id))) went.set(id, [...went.get(id) ?? [], only ? goneWith(followed, only) : followed])
    }
    const goBack = (chat, id) => (went.get(id) ?? []).map(followed => backWith(chat, followed)).some(Boolean)
    // The library's id of each lorebook of the chat's own that went there: its next going says so again.
    const movedOf = id => Object.fromEntries((went.get(id) ?? []).flatMap(followed => followed.books ?? []).map(([was, now, to]) => [(was ?? now).id, to]))
    const asked = [...new Set([chatId, ...records.flatMap(record => record.chats), ...went.keys()])].filter(id => /^[\w-]{1,64}$/.test(id))
    const here = []
    for (const id of asked) {
      if (!(await stat(path.join(store.dirs.chats, `${id}.json`)).catch(() => null))) continue
      // One being written to that has nothing to do with it is left alone.
      if (!engine.isRunning(id)) {
        here.push(id)
        continue
      }
      const chat = await store.getChat(id)
      if (await goesBy(chat, about) || goBack(chat, id)) throw busy()
    }
    const locked = here.sort().reduceRight((inner, id) => () => store.withChat(id, inner), async () => {
      if (here.some(id => engine.isRunning(id))) throw busy()
      const personas = await store.getPersonas()
      const done = await work()
      const touched = [...(done.change?.items ?? []).map(item => item.key), ...done.restored.map(item => item.key)]
      let open = null
      for (const id of here) {
        const also = went.has(id) ? chat => {
          goBack(chat, id)
          return { moved: movedOf(id) }
        } : null
        const noted = followed => done.changeId && changes.note(done.changeId, { [id]: followed })
        const after = await followChange(id, touched, { also, personas, noted }).catch(error => {
          diagnostics.record({ source: 'process', what: msg`撤销之后重建对话的前缀`, message: error.message, stack: error.stack }).catch(() => {})
        })
        if (after?.chat && id === chatId) open = chatView(after.chat)
      }
      return { ...done, ...(open ? { chat: open } : {}) }
    })
    return locked()
  }

  /**
   * Whether any of these things (changes.mjs keys) is in what a chat's fixed prefix is built from. `planned`: its card and
   * the global lorebooks as they are about to be ({ card, globalBookIds }, library-writes.mjs), instead of as they are.
   */
  async function goesBy(chat, keys, planned = null) {
    const card = planned?.card ?? await store.getCard(chat.cardId).catch(() => null)
    if (!card || isBookChat(chat) || chat.noticeEdited) return false
    const had = new Set(chat.bookIds ?? [])
    const books = new Set((await booksForCard(store, card, planned && { ...await store.getSettings(), globalBookIds: planned.globalBookIds }, chat)).map(book => book.id))
    return keys.some(key => {
      const { type, id } = keyParts(key)
      if (type === 'preset') return chat.presetId === id
      if (type === 'card') return chat.cardId === id
      if (type === 'persona') return chat.personaId === id
      if (type === 'style') return chat.styleId === id
      if (type === 'book') return had.has(id) || books.has(id)
      return books.size !== had.size || [...books].some(one => !had.has(one))
    })
  }

  // What of a chat itself may go over to something else with a change, each kept with the change as [before, after]:
  // the preset and persona it uses, the player's name in it, its chat lorebook; the lorebooks a script made in it
  // (`books`: [before, after, the library's id of the one it became]); and the variables a lorebook started in it (`state`).
  const GOES_WITH = { presetId: chat => chat.presetId ?? null, personaId: chat => chat.personaId ?? null, user: chat => chat.names?.user ?? '', boundBook: chat => chat.boundBook ?? '' }
  /** Of `followed`, what went as these things (changes.mjs keys) did. */
  function goneWith({ presetId, personaId, user, books = [], boundBook, state }, keys) {
    const has = (type, id) => keys.includes(`${type}:${id}`)
    const own = books.filter(([was, now, to]) => has('book', to) || has('book', (was ?? now).id))
    return {
      ...(presetId && has('preset', presetId[0]) ? { presetId } : {}),
      ...(personaId && has('persona', personaId[0]) ? { personaId, user } : {}),
      ...(own.length ? { books: own, boundBook, state } : {}),
    }
  }
  /** `followed` undone in `chat`, each part where the chat is still as it left it. → whether anything is another now. */
  function backWith(chat, followed) {
    const print = () => JSON.stringify([Object.values(GOES_WITH).map(read => read(chat)), chatBooks(chat).map(book => book.id), chat.nodes.root.state ?? null])
    const before = print()
    const back = (key, put) => {
      const [was, now] = followed[key] ?? []
      if (followed[key] && GOES_WITH[key](chat) === now) put(was)
    }
    back('presetId', was => (chat.presetId = was))
    back('user', was => (chat.names = { ...chat.names, user: was }))
    back('personaId', was => (chat.personaId = was))
    // What the chat wrote to a lorebook since (bookOverlay) goes where the lorebook goes: both have the entries it was made of.
    const carry = (from, to) => {
      if (to && chat.bookOverlay?.[from]) chat.bookOverlay = { ...chat.bookOverlay, [to]: chat.bookOverlay[from] }
    }
    for (const [was, now, to] of followed.books ?? []) {
      const { id } = was ?? now
      const others = chatBooks(chat).filter(book => book.id !== id)
      const gone = others.length === chatBooks(chat).length
      if (was && gone) {
        chat.chatBooks = [...others, was]
        carry(to, id)
      } else if (!was && !gone) {
        chat.chatBooks = others
        carry(id, to)
      }
    }
    back('boundBook', was => (was ? (chat.boundBook = was) : delete chat.boundBook))
    // Variables no turn has changed: where the story has, they are the story's.
    const started = JSON.stringify(followed.state?.[1] ?? null)
    const nodes = Object.values(chat.nodes).filter(node => Object.keys(node.state ?? {}).length)
    if (followed.state && nodes.every(node => JSON.stringify(node.state) === started)) for (const node of nodes) node.state = {}
    return print() !== before
  }

  /**
   * A chat's prefix built again after things it goes by changed. `also`: async (chat), a change to the chat itself first
   * (→ { moved }: the library's id of each lorebook of its own that went there; { still }: nothing the prefix holds
   * changed, so it stays). `personas`: the list before the change:
   * a chat whose player has its persona's name gets the new one. `noted`: async (followed), before the chat is saved:
   * what of it went over to something else (GOES_WITH, `books`, `state`), if anything.
   * → null when none of it is its own, or { chat: as saved, null when it came out the same }.
   */
  async function followChange(id, keys, { also = null, personas = null, noted = async () => {} } = {}) {
    const chat = await store.getChat(id)
    const print = () => JSON.stringify([chat.systemPrompt, chat.presetLead ?? null, chat.names, chat.nodes.root.state ?? null, chat.presetId, chat.presetName, chat.personaId, chat.styleId, chat.bookIds, chat.boundBook ?? '', chatBooks(chat).map(book => [book.id, chat.bookOverlay?.[book.id]])])
    const before = print()
    const was = Object.fromEntries(Object.entries(GOES_WITH).map(([key, read]) => [key, read(chat)]))
    const had = chatBooks(chat).map(book => withChatChanges([book], chat)[0])
    const stateless = !Object.keys(chat.nodes.root.state ?? {}).length
    const { moved = {}, still = false } = await also?.(chat) ?? {}
    if (print() === before && !(await goesBy(chat, keys))) return null
    // Not where the player goes by another name here: the card's own for them, or one the chat had before.
    const nameIn = list => list?.items.find(item => item.id === chat.personaId)?.name
    const name = nameIn(await store.getPersonas())
    if (name && nameIn(personas) === chat.names?.user && was.personaId === (chat.personaId ?? null)) chat.names = { ...chat.names, user: name }
    if (!still) await rebuildPrompt(store, chat)
    const followed = {}
    for (const [key, read] of Object.entries(GOES_WITH)) if (read(chat) !== was[key]) followed[key] = [was[key], read(chat)]
    // The player's name follows an edit of the persona by itself.
    if (!followed.personaId) delete followed.user
    const now = chatBooks(chat)
    const books = [...had.filter(book => !now.some(one => one.id === book.id)).map(book => [book, null, moved[book.id]]), ...now.filter(book => !had.some(one => one.id === book.id)).map(book => [null, book, moved[book.id]])]
    if (books.length) followed.books = books
    if (stateless && Object.keys(chat.nodes.root.state ?? {}).length) followed.state = [null, chat.nodes.root.state]
    if (Object.keys(followed).length) await noted(followed)
    return { chat: print() === before ? null : await store.saveChat(chat) }
  }

  /** Who asks, by a frame's owner; a plugin only with the ability it needs (null: none), declared and on. */
  async function askingWriter(owner, need) {
    if (typeof owner !== 'string' || !owner) throw refusal(400, msg`没有说是谁在操作`, 'invalid')
    const who = await writerOfFrame(owner)
    if (who.kind === 'plugin' && need) await apiPlugin(who.id, need)
    return who
  }
  // What frames read and write of the presets, personas, cards and lorebooks (library-writes.mjs).
  const library = createLibraryWrites({
    store, changes, goesBy, followChange, chatView,
    isRunning: id => engine.isRunning(id),
    writer: askingWriter,
    readCard: file => readCardUpload(file),
    ruleFiles: ({ game, sim }) => ({ ...(game ? { 'game.json': rulebooks.asFile(game) } : {}), ...(sim ? { 'sim.json': simbooks.asFile(sim) } : {}) }),
    importChat: async (cardId, file) => (await importSillyTavern(store, cardId, file)).chat,
    failed: error => void diagnostics.record({ source: 'process', what: msg`脚本改了东西之后重建对话的前缀`, message: error.message, stack: error.stack }).catch(() => {}),
  })

  // The global scripts' view with each plugin from the workshop's file print: what it writes into a chat is held as the
  // workshop's until the player trusts that file (专门复核 W1, the page's regexTrust under plugin:<id>).
  const withPluginPrints = async view => {
    const ids = await workshop.localIds().catch(() => ({}))
    return { ...view, plugins: view.plugins.map(plugin => (ids.plugin?.has(plugin.id) ? { ...plugin, workshopPrint: ids.plugin.get(plugin.id), workshopItem: ids.items?.get(`plugin|${plugin.id}`) ?? '' } : plugin)) }
  }
  // The plugins from the workshop and their files: only what they write into a chat is held (第九次复核 X3).
  useWorkshopPlugins(async () => (await workshop.localIds()).plugin ?? new Map())
  // What the workshop's regex does: its 正则集 and presets, and the copies marked as its. A script's replacement of a
  // chat's regex never takes it in as the chat's own (chats.mjs chatRegexes, 专门复核 W4).
  // What it ever did here is kept as prints, so a 正则集 deleted since still counts (第九次复核 X8).
  const workshopRegexNow = async () => {
    const ids = await workshop.localIds()
    const done = new Set()
    const take = scripts => {
      for (const script of Array.isArray(scripts) ? scripts : []) done.add(contentOf(script))
    }
    for (const set of await store.getRegexSets()) take(ids.regex?.has(set.id) ? set.scripts : set.scripts.filter(script => script.workshopPrint))
    take((await store.getRegex()).filter(script => script.workshopPrint))
    for (const id of ids.preset?.keys() ?? []) take((await store.getPreset(id).catch(() => null))?.regexScripts)
    const printOf = text => createHash('sha256').update(text).digest('hex')
    const seen = new Set((await store.getSettings()).workshopRegexSeen ?? [])
    const fresh = [...done].map(printOf).filter(print => !seen.has(print))
    if (fresh.length) {
      await store.updateSettings(current => ({ workshopRegexSeen: [...new Set([...(current.workshopRegexSeen ?? []), ...fresh])].slice(-2000) })).catch(() => {})
      for (const print of fresh) seen.add(print)
    }
    return { has: text => done.has(text) || seen.has(printOf(text)) }
  }
  useWorkshopRegex(workshopRegexNow)
  // 工坊 (server/workshop/, plans/19 M1): browse and install from a signed source, through the 网络代理.
  const workshop = createWorkshop({
    store,
    version: workshopOptions.testAppVersion ?? VERSION,
    edition: features.edition,
    extensions: features.extensions === true,
    proxy: () => isolation.proxy,
    sources: workshopOptions.sources ?? defaultSources(),
    // 成人源 (plans/19 第十四节): its key is the app's; where it is, the backend says once the player confirmed being an adult.
    adult: workshopOptions.adult ?? defaultAdult(),
    adultAddresses: () => workshopBackend.adultSource(),
    tune: workshopOptions.tune ?? tune,
    adultOffered: workshopOptions.adultOffered ?? true,
    // 深渊区 at all (format.mjs ABYSS_OPEN); a test may open it.
    abyssAvailable: workshopOptions.abyssOpen ?? ABYSS_OPEN,
    // Tests: how long a mismatched listing waits before it is fetched again, and the clock.
    ...(workshopOptions.signatureRetryMs !== undefined ? { signatureRetryMs: workshopOptions.signatureRetryMs } : {}),
    ...(workshopOptions.now ? { now: workshopOptions.now } : {}),
    // Tests: the free room on disk, and the wait before a cut-off download is tried again.
    ...(workshopOptions.freeSpace ? { freeSpace: workshopOptions.freeSpace } : {}),
    ...(workshopOptions.downloadRetryMs !== undefined ? { downloadRetryMs: workshopOptions.downloadRetryMs } : {}),
    ...(workshopOptions.downloadLimits ? { downloadLimits: workshopOptions.downloadLimits } : {}),
    ...(workshopOptions.smallLimits ? { smallLimits: workshopOptions.smallLimits } : {}),
    // 装的次数和喜欢: the anonymous count after an install, the daily numbers to show.
    report: ids => workshopBackend.installs(ids),
    stats: kind => workshopBackend.stats(kind),
    local: createLocal({ store, regex, picks, palettes, themes, looks, genrePacks, plugins, extensions, importCard: body => importCard(body, null, { workshop: true }), importPack: importPackCard, packCardJson, restorePack: (cardId, pack, options) => cardPacks.restore(cardId, pack, options), importBook: importBookJson, importPreset: importPresetJson, removeCard, removeBook, removePreset }),
  })
  // A card from 深渊区 while it is not open, or 18+ with 成人内容 off: its scripts held on the server too.
  // Only a card from the workshop can be held; one of them whose state cannot be read is held (isHeld). The workshop's
  // list of what it put in not read: a card it never marked (the server marks each card it puts in from its first save,
  // importCard workshop, so one whose install stopped part-way is marked too: the reviewer's 9 on 51e5c05; a file read in
  // never carries it) is the player's own and is not held (the reviewer's L-b on b730d1a); one it marked, or one that
  // cannot be read, is.
  const heldForWorkshop = async cardId => {
    let ids
    try {
      ids = await workshop.localIds()
    } catch (error) {
      const card = await store.getCard(cardId).catch(() => null)
      if (card && card.workshopScripts === undefined) return false
      throw error
    }
    if (!(ids.card ?? new Map()).has(cardId)) {
      // One whose install has not finished: held (a card kept after its uninstall stays marked, but is not pending).
      const card = await store.getCard(cardId).catch(() => null)
      return card?.workshopPending === true
    }
    return (await workshop.heldCards()).has(cardId)
  }
  engine.cardScripts.useHeld(heldForWorkshop)

  async function authorizeAssets(id) {
    const card = await store.getCard(id)
    if (!await allowed() || (card.workshopScripts && await heldForWorkshop(id))) {
      throw httpError(403, msg`请先确认隐私与网络设置，并检查这张卡在工坊里是否可用。`)
    }
    return card
  }
  const downloads = assetDownloads({
    cache: assetCache, authorize: authorizeAssets,
    installed: id => tellPages({ kind: 'card', id }),
  })

  /**
   * A 文件包 from the workshop (checked against its files.json already): the card and what it brought. `data`: its
   * bytes, or the downloaded file on disk (read entry by entry: workshop/zip-source.mjs).
   */
  // `workshop`: put in from the workshop (its code held as such); false for one read in as the player's own file would be.
  async function importPackCard(data, replace = null, workshopPrint = '', { workshop = true } = {}) {
    // A workshop 文件包: its names must be read as written (strict), as its files.json was checked by them.
    const pack = await cardPacks.read(isDiskFile(data) ? data : Buffer.from(data), { strict: true })
    try {
      const saved = await importCard({ filename: pack.card.filename, ...(replace ? { replace } : {}) }, pack, { workshop })
      // Its 正则集 are the workshop file's (第七次复核 U3).
      await cardPacks.restore(saved.id, pack, { workshopPrint })
      return saved
    } finally {
      await pack.close()
    }
  }
  /**
   * The code a 文件包 brings, as SillyTavern card JSON to scan (workshop scan.mjs): the card read as 导入 reads it
   * (parseCardFile; throws when it cannot be read: not "no code"), with the regex of the 正则集 it attaches to the card
   * (card-pack.mjs restore) among its regex. For scanning only.
   */
  async function packCardJson(data) {
    const pack = await cardPacks.read(isDiskFile(data) ? data : Buffer.from(data), { strict: true })
    await pack.close()
    // Every set it carries, whichever parts it says it brings: counting one too many is safe, one too few is not.
    return withPackRegex(parseCardFile(pack.card.filename, pack.card.buffer).raw, pack.manifest?.regexSets)
  }

  // 工坊 M3: the author key, the backend (login, 投稿) and 发布到工坊 (server/workshop/author.mjs, backend.mjs, publish.mjs).
  // A test instance may name a backend on this machine (CICATAVERN_WORKSHOP_BACKEND); tests pass workshop.backend (used
  // instead of the source's) or workshop.defaultBackend (in place of the built-in one, under the source's).
  const authorKey = createAuthorKey(store.dirs.root)
  const backendOverride = workshopOptions.backend ?? (usableBackend(process.env.CICATAVERN_WORKSHOP_BACKEND ?? '') && /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(process.env.CICATAVERN_WORKSHOP_BACKEND) ? [process.env.CICATAVERN_WORKSHOP_BACKEND] : null)
  const workshopBackend = createBackend({ root: store.dirs.root, addresses: async () => backendOverride ?? (await workshop.backendAddresses()) ?? workshopOptions.defaultBackend ?? BACKEND, proxy: () => isolation.proxy, version: VERSION, platform: features.edition === 'android' ? 'android' : process.platform })
  // 头像: kept here once fetched (the page never loads one from the backend), checked against its name and kind.
  const avatars = createAvatarCache({ dir: path.join(store.dirs.root, 'workshop', 'avatars'), fetchAvatar: sha => workshopBackend.avatar(sha) })
  /** What 发布 sends of a local item: the card's PNG (or its 文件包 with the parts picked), a pack as its window exports it. */
  /**
   * 做成 mod (plans/19 第八节 3, M4b): the card `cardId` set against the version the workshop installed → the mod, its
   * changes (each one the author may leave out: `leave`), and the .cicamod with the pictures of the parts asked for.
   */
  async function modDraft(cardId, { parts = [], leave = [] } = {}) {
    const { record, raw: baseRaw } = await workshop.cardBase(cardId)
    const current = await store.getCard(cardId)
    const file = await packedCardFile(cardId)
    const currentRaw = file.name === 'card.png' ? rawOfPicture(file.data) : JSON.parse(file.data.toString('utf8'))
    const { mod, changes, notes } = diffCard({ baseRaw, currentRaw, current, forId: record.id, leave })
    const files = []
    const wanted = parts.filter(part => MOD_PARTS.includes(part))
    if (wanted.length) {
      // The pictures as 导出角色卡 packs them, less the card: their manifest becomes the mod's `pack`.
      const built = Buffer.concat((await cardPacks.build(cardId, wanted, withRules => packedCardFile(cardId, withRules))).parts)
      for (const entry of zipEntries(built)) {
        if (entry.name.endsWith('/') || /^card\.(png|json)$/.test(entry.name)) continue
        const data = Buffer.from(await zipData(built, entry, bytes => inflateRawSync(bytes, { maxOutputLength: MAX_PACK })))
        if (entry.name !== PACK_MANIFEST) files.push({ name: entry.name, data })
        else {
          const { format: _format, card: _card, ...rest } = JSON.parse(data.toString('utf8'))
          mod.pack = { ...rest, parts: (rest.parts ?? []).filter(part => MOD_PARTS.includes(part)) }
        }
      }
    }
    const when = new Date()
    const entries = [{ name: MOD_MANIFEST, data: Buffer.from(JSON.stringify(mod, null, 1), 'utf8') }, ...files].map(entry => ({ ...entry, when, crc: crcOf(entry.data) }))
    const bytes = await toCicapack(Buffer.concat(zipParts(entries).parts))
    return { record, mod, changes, notes, bytes, empty: emptyMod(mod) }
  }

  // 扩展 to publish: one installed from a file, or one only picked for it (extension-works.mjs).
  const extensionWorks = createExtensionWorks({ root: store.dirs.root, extensions })
  // `anyCode`: to keep a copy of, not to send: a 内容包 with a script in it too.
  async function publishFileOf(type, id, { parts = [], leave = [], anyCode = false, listing = null } = {}) {
    if (type === 'extension') return extensionWorks.fileOf(id, listing)
    if (type === 'mod') {
      const draft = await modDraft(id, { parts, leave })
      return { name: 'mod.cicamod', data: draft.bytes, raw: modAsCard(cleanMod(draft.mod)), draft }
    }
    if (type === 'card') {
      // The workshop's review looks at a card's code and pictures: nobody there would have seen what these hold.
      if (parts.includes('files')) throw httpError(400, msg`附带文件暂时不能投到工坊：去掉这一项再发，或者把文件包直接发给对方`)
      if (parts.length) {
        const built = await cardPacks.build(id, parts, withRules => packedCardFile(id, withRules))
        const zip = await toCicapack(Buffer.concat(built.parts))
        return { name: 'card.cicapack', data: zip, raw: await packCardJson(zip) }
      }
      const file = await packedCardFile(id)
      if (file.name !== 'card.png') throw httpError(400, msg`这张卡没有图片：工坊里的卡是 PNG。先在「修改角色卡」里设一张头像，或者带上素材打成文件包`)
      // Read as 导入 reads it: a card that cannot be read is not sent as one with no code.
      return { name: 'card.png', data: file.data, raw: parseCardFile('card.png', file.data).raw }
    }
    let json
    if (type === 'preset') {
      const preset = await store.getPreset(id)
      json = exportPreset(preset, preset.helperSaved ? await store.getPresetScripts(preset.id) : [])
    } else if (type === 'worldbook') json = worldFile(await store.getBook(id))
    else if (type === 'regex') {
      const set = (await store.getRegexSets()).find(one => one.id === id)
      if (!set) throw httpError(404, msg`正则集不存在`)
      json = stScripts(set.scripts)
    } else if (type === 'style') {
      const item = (await store.getList('style')).items.find(one => one.id === id)
      if (!item) throw httpError(404, msg`没有这个文风`)
      json = stStyles([item])
    } else if (type === 'palette') json = await palettes.fileOf(id)
    else if (type === 'theme') json = await themes.fileOf(id)
    else if (type === 'look') json = await looks.fileOf(id)
    else if (type === 'genre') json = await genrePacks.fileOf(id)
    else if (type === 'plugin') {
      // A plugin runs code by what it is: its file goes as it is, and the workshop reads what it may do (publish.mjs).
      const file = await plugins.fileOf(id)
      return { name: 'plugin.json', data: Buffer.from(JSON.stringify(file, null, 2), 'utf8'), plugin: file }
    } else throw httpError(400, msg`不认识的类型`)
    if (!anyCode && runsCode(scriptSigns(type, json))) throw httpError(400, msg`带脚本的内容包暂时不能发布到工坊`)
    return { name: `${type}.json`, data: Buffer.from(JSON.stringify(json, null, 2), 'utf8') }
  }
  async function publishLabelOf(type, id) {
    if (type === 'extension') return extensionWorks.label(id)
    if (type === 'card' || type === 'mod') return (await store.getCard(id)).name
    if (type === 'preset') return (await store.getPreset(id)).name
    if (type === 'worldbook') return (await store.getBook(id)).name
    if (type === 'regex') return (await store.getRegexSets()).find(one => one.id === id)?.name ?? ''
    if (type === 'palette') return (await palettes.get(id)).name
    if (type === 'theme') return (await themes.get(id)).name
    if (type === 'look') return (await looks.get(id)).name
    if (type === 'genre') return (await genrePacks.get(id)).name
    if (type === 'plugin') return (await plugins.get(id)).name
    return (await store.getList('style')).items.find(one => one.id === id)?.name ?? ''
  }
  /** Whether a thing published from here is still on this device (a card deleted, imported again: a new id). */
  async function publishExists(type, id) {
    if (!id) return false
    try {
      if (type === 'extension') return await extensionWorks.exists(id)
      if (type === 'regex') return (await store.getRegexSets()).some(one => one.id === id)
      if (type === 'style') return (await store.getList('style')).items.some(one => one.id === id)
      await publishLabelOf(type, id)
      return true
    } catch (error) {
      // Not there (404, or a list it is not in); a read that failed otherwise is taken as there.
      return !(error?.status === 404 || error instanceof TypeError)
    }
  }
  const publisher = createPublisher({
    root: store.dirs.root,
    existsOf: publishExists,
    abyssOpen: workshopOptions.abyssOpen ?? ABYSS_OPEN,
    author: authorKey,
    backend: workshopBackend,
    fileOf: publishFileOf,
    labelOf: publishLabelOf,
    cachedPictures: id => workshop.cachedPictures(id),
    listedInfo: id => workshop.listedInfo(id),
    listing: id => workshop.officialListing(id),
    extensionItem: id => workshop.extensionItem(id),
    hintOf: async (type, id) => {
      if (type !== 'plugin') return null
      const { release, fileVersion } = await plugins.get(id)
      return { version: release?.version ?? fileVersion, changes: release?.changes }
    },
    async checkOf(cardId) {
      const card = await store.getCard(cardId)
      return checkCard(card, { helpers: await helpersOf(store, card) })
    },
  })
  // 共同更新 (plans/19 第五节): the things here as the player's own (not marked as from the workshop), for an update
  // someone handed in to be tried beside them, or adopted over the author's own.
  const ownLocal = createLocal({ store, regex, picks, palettes, themes, looks, genrePacks, plugins, importCard: body => importCard(body), importPack: (data, replace, print) => importPackCard(data, replace, print, { workshop: false }), packCardJson, importBook: importBookJson, importPreset: importPresetJson, removeCard, removeBook, removePreset })
  /**
   * 装到本机看看: an update someone handed in, put in as something new and unreviewed, as a file read in by hand is: a
   * card's code asks to be trusted when it first runs, a plugin comes in switched off. A card goes in a group of its own
   * and carries the words as a tag (its name is the character's, so stays); the rest are named with them.
   */
  async function tryProposalFile({ type, data, fileName, label, by }) {
    const mark = msg`来自 @${by || '?'} 的提交（未审核）`
    if (type === 'plugin') {
      const saved = await plugins.importJson(data.toString('utf8'), label)
      return { localId: saved.id, label: saved.name }
    }
    if (type === 'card') {
      const saved = /\.cicapack$/i.test(fileName) ? await importPackCard(data, null, '', { workshop: false }) : await importCard({ filename: fileName, data: data.toString('base64') })
      const card = await store.getCard(saved.id)
      await store.saveCard({ ...card, group: mark.slice(0, 40), tags: [...new Set([...(card.tags ?? []), mark])].slice(0, 20) })
      return { localId: card.id, label: `${card.name} · ${mark}` }
    }
    return ownLocal.put(type, data, { name: label, fileName })
  }
  /** 采纳: the update put over the author's own thing (a plugin switched off: its code is someone else's), or in as new. */
  async function putAdopted(type, data, { replace = null, name = '', fileName = '' } = {}) {
    if (type === 'plugin') {
      const saved = plugins.put(JSON.parse(data.toString('utf8').replace(/^\uFEFF/, '')), { name, replace, from: 'file', unreviewed: true, off: true })
      const record = await saved
      return { localId: record.id, label: record.name }
    }
    return ownLocal.put(type, data, { name, fileName, replace })
  }
  const proposals = createProposals({ root: store.dirs.root, backend: workshopBackend, fileOf: publishFileOf, listedFile: id => workshop.listedFile(id), tryFile: tryProposalFile, putLocal: putAdopted, publisher, existsOf: publishExists, backupOf: keptBefore })
  /**
   * 选文件更新 (file-updates.mjs): a file put in as the player's own, as its own window or 导入 puts it, over `replace` when
   * there is one. Their own file, not someone else's code: a plugin keeps its switch.
   */
  async function putFile(type, file, replace) {
    // Kept to be published; what is installed here is not touched.
    if (type === 'extension') return extensionWorks.pick(decodeUpload(file).buffer, replace)
    if (type === 'plugin') {
      const saved = await pluginImport({ ...file, replace })
      return { localId: saved.id, label: saved.name }
    }
    if (type === 'card') {
      const saved = await takeCard({ ...file, ...(replace ? { replace } : {}) })
      return { localId: saved.id, label: saved.name }
    }
    const { filename, buffer } = decodeUpload(file)
    return ownLocal.put(type, buffer, { name: filename.replace(/\.[^.]*$/, ''), fileName: filename, replace })
  }
  /** What such a file is called, and what a plugin in it can do more than the one it would replace. */
  async function lookAtFile(type, file, replace) {
    if (type === 'extension') return { name: (await readPackage(decodeUpload(file).buffer)).manifest.name }
    if (type === 'plugin') {
      const { name, matches, problems } = await pluginImport({ ...file, check: true, replace })
      return { name, more: matches.find(one => one.id === replace)?.more ?? null, ...(problems ? { problems } : {}) }
    }
    if (type !== 'card') return { name: String(file.filename).replace(/\.[^.]*$/, '') }
    const pack = uploadedPack(file)
    if (pack?.kind === 'bundle') throw httpError(400, msg`这是整合包，里面不止一张卡：从左上角的「导入」导进来，再发布那张卡`)
    return { name: readCardUpload(file, pack?.card).card.name }
  }
  /**
   * What a thing here was, kept before a file goes over it (选文件更新, 采纳): its file. A card a 文件包 or CharX goes over:
   * a zip as 导出 makes it, with the parts of it the new one brings (what it may write over: pictures, settings…).
   * `incoming`: the upload ({ filename, data } | { pack }) or the file ({ name, data }).
   */
  async function keptBefore(type, id, incoming) {
    if (type !== 'card') return publishFileOf(type, id, { anyCode: true })
    const pack = incoming?.pack ? uploadedPack(incoming) : /\.cicapack$/i.test(String(incoming?.name ?? '')) ? await cardPacks.read(Buffer.from(incoming.data)) : null
    if (!pack || pack.kind === 'bundle') return packedCardFile(id)
    const brings = pack.kind === 'charx' ? ['roster', 'sprites', 'scenes', 'cgs'] : pack.manifest?.parts ?? []
    try {
      const built = await cardPacks.build(id, brings, withRules => packedCardFile(id, withRules))
      return { name: 'card.zip', data: Buffer.concat(built.parts) }
    } catch (error) {
      throw error.status === 413 ? httpError(413, msg`这张卡会被换掉的素材超过 500MB，留不了备份：没有动。先导出一份留着，或者在卡里删掉用不着的图片`) : error
    }
  }
  const fromFile = createFileUpdates({
    root: store.dirs.root, publisher, existsOf: publishExists, labelOf: publishLabelOf, put: putFile, look: lookAtFile, backupOf: keptBefore,
  })
  // 只导出文件: the last one made, fetched once by the page (a pack may be large).
  let submissionExport = null
  function rememberExport(made) {
    submissionExport = { token: newId(), ...made, at: Date.now() }
    return { path: `/api/workshop/exports/${submissionExport.token}`, name: made.name, size: made.data.length, item: made.item }
  }
  /** My account as the page shows it: logged in or not, the identity, the author key here (never its private half). */
  async function accountView() {
    return { ...(await workshopBackend.status()), key: await authorKey.status() }
  }
  /** The player's 投稿 with their states from the backend; not reached, null and why (what this device kept is shown). */
  /**
   * 我的发布: a 投稿 handed in as a file (只导出文件) has no record at the backend; whether the site owner has put it up
   * is read from the official sources kept here (the 成人源 only with 成人内容 on; never a connection): `listed`
   * 'published' (that id at this version or later, signed with this device's author key: an id alone is not taken
   * as mine), 'revoked' (下架: of one seen up as mine before, as a 下架表 names no key), else 'review'.
   */
  async function withListing(records) {
    const mine = (await authorKey.status())?.print ?? null
    return Promise.all(records.map(async record => {
      // Handed in online: the backend says. One kept before `exported` was written has no submission either.
      if (record.submission) return record
      const listing = await workshop.officialListing(record.itemId).catch(() => null)
      const up = Boolean(listing?.version && mine && listing.key === mine && compareVersions(listing.version, record.version) >= 0)
      // Seen up as mine: remembered, so a 下架 later (the item then listed nowhere, its key with it) is known as mine.
      if (up && record.seenListed !== record.version) await publisher.markListed(record.itemId, record.version)
      const known = up || record.seenListed === record.version
      return { ...record, listed: listing?.revoked && known ? 'revoked' : up ? 'published' : 'review' }
    }))
  }
  const hiddenSubmissionsFile = path.join(store.dirs.root, 'workshop', 'hidden-submissions.json')
  async function readHiddenSubmissions() {
    const kept = await readJsonFile(hiddenSubmissionsFile, {})
    return { keys: Array.isArray(kept.keys) ? kept.keys.filter(one => typeof one === 'string') : [], answersSeen: Array.isArray(kept.answersSeen) ? kept.answersSeen.filter(one => typeof one === 'string') : [] }
  }
  async function submissionsOfBackend() {
    try {
      return { submissions: (await workshopBackend.submissions()).submissions, error: null }
    } catch (failed) {
      return { submissions: null, error: failed.message }
    }
  }
  /**
   * The key here registered with the login, when logged in (a new key, an imported one). Registering makes it the
   * account's key, so after a login (`replace` false) only for an account with none yet: a key this device made and
   * never registered (只导出文件) would otherwise silently take the place of the one the other devices use. Publishing
   * asks first (publish.mjs submit); 换一把钥匙 and 导入钥匙 are the player's own doing.
   */
  async function registerKeyIfIn({ replace = true } = {}) {
    const status = await workshopBackend.status()
    const key = await authorKey.status()
    if (status.loggedIn && key) {
      const keys = replace ? [] : ((await workshopBackend.me()).identity?.keys ?? [])
      if (replace || !keys.length) await workshopBackend.registerKey(key.publicKey).catch(error => { if (error.code !== 'key-taken') throw error })
    }
    return accountView()
  }
  /**
   * The catalog, read from the sources the first time it is asked for after the player agreed. ?cached=1 (the app's
   * start, the window closed): what is kept here only, never a connection.
   */
  async function workshopCatalog(url) {
    if (url?.searchParams.get('cached') === '1') return workshop.cachedCatalog()
    // The first time in a run: what was kept, if every source has it (the window reads again when it is an hour old).
    if ((await workshop.status()).agreed) await workshop.ensureRead().catch(() => {})
    return workshop.catalog()
  }

  /** 导入角色卡: a card's file ({ filename, data }) or an uploaded zip ({ pack }), over `replace` or as a new one. */
  async function takeCard(body) {
    const pack = uploadedPack(body)
    if (pack?.kind === 'bundle') throw httpError(400, msg`这个压缩包要在导入窗口里选好再导入`)
    const saved = await importCard(body, pack)
    if (!pack) return saved
    // What the zip brought beside the card: pictures, 正则集, settings (a CharX: its 表情 and backgrounds).
    const arrived = pack.kind === 'charx' ? await bundles.restoreCharx(saved.id, pack) : await cardPacks.restore(saved.id, pack)
    clearTimeout(packUpload?.timer)
    packUpload = null
    return { ...cardSummary(await store.getCard(saved.id)), ...(saved.updated ? { updated: saved.updated } : {}), ...(saved.inherited ? { inherited: saved.inherited } : {}), arrived }
  }

  async function pluginImport(body) {
    const { filename, buffer } = decodeUpload(body)
    const saved = await plugins.importJson(buffer.toString('utf8'), undefined, { fileName: filename, capacity: body?.capacity === true, check: body?.check === true, replace: typeof body?.replace === 'string' && body.replace ? body.replace : null, published: await publisher.slugs('plugin').catch(() => new Map()) })
    return saved.id ? (await withPublished([saved]))[0] : saved
  }
  /** Each plugin with what it was last published as from here: `published` { itemId, version } (its 发布更新…). */
  async function withPublished(list) {
    return Promise.all(list.map(async plugin => {
      const record = plugin.from === 'file' ? await publisher.recordOf('plugin', plugin.id).catch(() => null) : null
      return record ? { ...plugin, published: { itemId: record.itemId, version: record.version } } : plugin
    }))
  }

  /** What a plugin with `system` reads of a chat (plugin-reads.mjs), by { what, kind, since }. */
  async function readStory(chat, settings, body) {
    const what = String(body?.what ?? '')
    const learned = what === 'usage' ? await store.getModelContext() : {}
    return readOf(what, activePath(chat), { ref: chat.model || settings.model, settings, learned, kind: body?.kind ?? null, since: Number.isInteger(body?.since) ? body.since : null })
  }

  // The frame-api route below, which a plugin's background task asks too.
  let frameApi
  const routes = [
    ...genreRoutes(genrePacks),
    // ─── 插件 (plugins.mjs): global scripts with a list of what they may do ───
    ['GET', /^\/api\/plugins$/, async () => {
      // As each runs now: `uses` without what the player turned off, which is in `off`.
      const list = await plugins.list({ now: true })
      const grants = grantsNow(await transportGrants(store), list)
      // transportGrant: what was said here to its request hooks (transport-grants.mjs; not synced).
      return (await withPublished((await withPluginPrints({ plugins: list })).plugins)).map(plugin => ({ ...plugin, transportGrant: grants[plugin.id] ?? null }))
    }],
    // 插件请求钩子 (plans/53): the plugins on that change requests and replies and have not been answered on this device
    // (the page asks before a turn goes out), and the answers.
    ['GET', /^\/api\/plugins\/transport$/, async () => {
      const list = await plugins.list()
      const grants = grantsNow(await transportGrants(store), list)
      const ask = list.filter(plugin => pluginRunnable(plugin) && plugin.uses.includes('transport') && !grants[plugin.id]).map(({ id, name }) => ({ id, name }))
      return { grants, ask }
    }],
    ['PUT', /^\/api\/plugins\/([\w-]+)\/transport$/, async ([id], body) => {
      const plugin = await plugins.get(id)
      const decision = ['allow', 'deny'].includes(body?.decision) ? body.decision : null
      await decideTransport(store, decision ? plugin : plugin.id, decision)
      return { grants: grantsNow(await transportGrants(store), await plugins.list()) }
    }],
    ...backgroundRoutes({ store, background }),
    // 权限: one ability of it off, or on again ({ code, on }). What it asks for then is refused (`not-allowed`) till it is on.
    ['PUT', /^\/api\/plugins\/([\w-]+)\/abilities$/, async ([id], body) => {
      const now = await plugins.setAbility(id, String(body?.code ?? ''), body?.on === true)
      // What it injected into chats goes, as when the plugin is switched off.
      if (now.off?.includes('inject')) await sweepInjections(id)
      return now
    }],
    // 最近运行 (transport-times.mjs): how long its request hooks took in the last turn they ran in, since the server started.
    ['GET', /^\/api\/plugins\/([\w-]+)\/last-run$/, async ([id]) => {
      await plugins.get(id)
      return { run: transport.lastRun(id), app: VERSION, platform }
    }],
    // 从文件安装: a plugin file the player has ({ filename, data }); it comes in switched off, marked 未审核.
    // check: which plugins from files it may be a new version of (asked first: replace one, or another copy); replace: that
    // one's id, taken as the match with check (从文件更新…). undo: what a replacement put away comes back (its `backup`).
    ['POST', /^\/api\/plugins\/import$/, (_, body) => pluginImport(body)],
    ['POST', /^\/api\/plugins\/([\w-]+)\/undo$/, async ([id], body) => {
      const back = await plugins.undo(id, body?.backup)
      if (!back.on) await sweepInjections(id)
      return back
    }],
    ['POST', /^\/api\/plugins\/([\w-]+)\/storage$/, ([id], body) => pluginStorage(id, body, false)],
    // 朗读 (CicaTavern.voice, plans/56 第五节): may this plugin read `text` aloud now, on `service` (the page found which
    // the player's voice uses)? Declared `audio`; at most VOICE_LIMITS a time and a minute, counted here; a cloud
    // service asked about once (→ { ask: true }: the page asks, then PUT …/voice-grant). → { ok: true } and counted.
    ['POST', /^\/api\/plugins\/([\w-]+)\/voice$/, async ([id], body) => {
      const plugin = await pluginHere(id)
      if (!plugin) throw httpError(404, msg`插件不存在`)
      if (!pluginRunnable(plugin)) throw httpError(403, msg`插件当前不可用`)
      holdTo(plugin, 'audio', msg`插件「${plugin.name}」没有声明「${abilityName('audio')}」，没有读`)
      const text = typeof body?.text === 'string' ? body.text.trim() : ''
      if (!text) throw httpError(400, msg`没有要读的字`)
      if ([...text].length > VOICE_LIMITS.chars) throw httpError(400, msg`插件一次最多读 ${VOICE_LIMITS.chars} 个字`)
      const service = String(body?.service ?? '')
      if (!/^\w{1,20}$/.test(service)) throw httpError(400, 'Invalid service')
      const decision = voiceGrantOf(await voiceGrants(store), plugin, service)
      if (decision === null) return { ask: true }
      if (decision === 'deny') throw httpError(403, msg`没有允许插件「${plugin.name}」用这个朗读服务`)
      if (!voiceCounter.take(id)) throw httpError(429, msg`插件「${plugin.name}」一分钟内最多朗读 ${VOICE_LIMITS.perMinute} 次`)
      return { ok: true }
    }],
    ['PUT', /^\/api\/plugins\/([\w-]+)\/voice-grant$/, async ([id], body) => {
      const plugin = pluginsOf(await store.getGlobalScripts()).find(one => one.id === id)
      if (!plugin) throw httpError(404, msg`插件不存在`)
      const service = String(body?.service ?? '')
      if (!/^\w{1,20}$/.test(service)) throw httpError(400, 'Invalid service')
      await decideVoice(store, plugin, service, body?.decision === 'allow' ? 'allow' : body?.decision === 'deny' ? 'deny' : null)
      return { ok: true }
    }],
    // 读剧情存档和记忆簿 (plans/56 第二节): a plugin's frame reads what the app keeps of the open chat. Checked again
    // here each time: the plugin on, with `system`; the chat's active path (plugin-reads.mjs).
    ['POST', /^\/api\/plugins\/([\w-]+)\/read$/, async ([id], body) => {
      const plugin = await pluginHere(id)
      if (!plugin) throw httpError(404, msg`插件不存在`)
      if (!pluginRunnable(plugin)) throw httpError(403, msg`插件当前不可用`)
      holdTo(plugin, 'system', msg`插件「${plugin.name}」没有声明「${abilityName('system')}」，没有读`)
      const chatId = String(body?.chat ?? '')
      if (!/^[\w-]{1,64}$/.test(chatId)) throw httpError(400, 'Invalid chat')
      const chat = await store.getChat(chatId)
      const settings = await store.getSettings()
      const what = String(body?.what ?? '')
      if (what === 'turns') {
        holdTo(plugin, 'messages', msg`读取问答还需要插件声明读取消息的能力`)
        return { value: readTurns(activePath(chat), body) }
      }
      if (what === 'lineage') {
        const branch = activePath(chat)
        const value = readOf(what, branch, { settings })
        const tip = branch.at(-1)
        const feedback = tip?.pluginFeedback
        const row = plugin.uses.includes('transport') && value.path.length && tip.role === 'assistant' && !tip.hidden && !tip.deleted &&
          value.path.at(-1) === feedback?.marker && Array.isArray(feedback.rows) &&
          feedback.rows.find(one => one?.id === plugin.id && one.installedAt === plugin.installedAt)
        value.receipt = row && ['included', 'none', 'timeout', 'failed'].includes(row.status) && Number.isSafeInteger(row.count)
          ? { status: row.status, count: row.count, n: value.path.length } : null
        const model = canTidy(plugin) ? memorySelection(chat, settings, await store.getProviders()) : null
        value.memoryOptionsV1 = true
        value.memoryModelLabel = model?.label ?? ''
        value.memoryModelRef = model?.marker ?? ''
        value.api = forAnyWork(chat.model || settings.model, await store.getProviders())
        value.grant = plugin.uses.includes('transport') ? grantOf(await transportGrants(store), plugin) : null
        return { value }
      }
      return { value: await readStory(chat, settings, body) }
    }],
    ['GET', /^\/api\/plugins\/([\w-]+)\/model$/, async ([id]) => ({ model: pluginModels(await store.getGlobalScripts())[id] ?? null })],
    // The model the player chose for a plugin ({ model: 'provider/model' or null }): CicaTavern.model's 'own'.
    ['PUT', /^\/api\/plugins\/([\w-]+)\/model$/, ([id], body) => plugins.inTurn(async () => {
      const meta = await store.getGlobalScripts()
      const plugin = pluginsOf(meta).find(one => one.id === id)
      if (!plugin) throw httpError(404, msg`插件不存在`)
      const ref = typeof body?.model === 'string' && body.model ? body.model : null
      if (ref) resolveRef(ref, await store.getProviders())
      await store.saveGlobalScripts({ ...meta, pluginModels: withPluginModel(meta, id, ref) })
      tellPages({ kind: 'global-scripts' })
      return { model: ref }
    })],
    // 谁来写剧情存档 ({ id }): a plugin's, '' for the app, null for whichever plugin is there (web/plugin-compaction.js preferred).
    ['PUT', /^\/api\/compactor$/, (_, body) => plugins.inTurn(async () => {
      const { compactor: _old, ...meta } = await store.getGlobalScripts()
      const id = typeof body?.id === 'string' ? body.id : null
      if (id && !pluginsOf(meta).some(one => one.id === id)) throw httpError(404, msg`插件不存在`)
      await store.saveGlobalScripts(id === null ? meta : { ...meta, compactor: id })
      tellPages({ kind: 'global-scripts' })
      return { id }
    })],
    // CicaTavern.model.list, .chat and the writing half of .memory (plans/84, plugin-api.mjs), for a card's page
    // (`plugin` null) or a plugin's. Held here again to what the plugin declared.
    // `check(chat)`: a background task's own look at the chat before it is written, in its lock (it throws, or not).
    ['POST', /^\/api\/chats\/([\w-]+)\/frame-api$/, frameApi = async ([id], body, _url, { check = null } = {}) => {
      const need = { models: 'model', budget: 'model', queueTarget: 'model', info: 'system', messages: 'history', injections: 'inject', addVersion: 'messages', showVersion: 'messages', memory: 'memoryWrite' }[body?.what]
      if (!need) throw refusal(400, 'Unknown request', 'invalid')
      const plugin = typeof body.plugin === 'string' ? await apiPlugin(body.plugin, need) : null
      const args = body.args && typeof body.args === 'object' ? body.args : {}
      if (body.what === 'queueTarget') {
        return { value: await engine.queueTarget(id, { model:args.model, maxTokens:args.maxTokens, plugin:plugin?.id ?? null, waitingFor:{ tip:args.tip } }) }
      }
      if (body.what === 'budget') {
        return { value: await engine.modelBudget(id, { model:args.model, maxTokens:args.maxTokens, plugin:plugin?.id ?? null }) }
      }
      if (['models', 'info', 'messages', 'injections'].includes(body.what)) {
        const chat = await store.getChat(id)
        if (body.what === 'injections') return { value: injectionsOf(chat, activePath(chat), plugin ? `plugin:${plugin.id}` : String(args.from ?? '')) }
        if (body.what === 'messages') return { value: chatMessages(chat, { ...(args.from === undefined ? {} : { from: args.from }), ...(args.limit === undefined ? {} : { limit: args.limit }) }) }
        const [settings, providers, meta] = await Promise.all([store.getSettings(), store.getProviders(), store.getGlobalScripts()])
        const places = modelPlaces(chat, { settings, providers, own: plugin ? pluginModels(meta)[plugin.id] ?? null : null })
        if (body.what === 'models') return { value: modelList(places, { plugin: Boolean(plugin) }) }
        const card = await store.getCard(chat.cardId).catch(() => null)
        return { value: chatInfo(chat, { card, picks: await chatPicks(store, chat, card), preset: await presetFor(store, chat.presetId).catch(() => null), model: places.chat }) }
      }
      if (body.what === 'memory' && !plugin) throw refusal(403, msg`只有插件能用`, 'failed')
      // On a reply with only its thinking the version is its turn's text, settled as one (engine.editMessage).
      if (body.what === 'addVersion' && String(args.text ?? '').trim()) {
        if (engine.isRunning(id)) throw refusal(409, msg`正在生成，稍后再试`, 'busy')
        const due = bodyDue(await store.getChat(id))
        const settled = due && (typeof args.nodeId !== 'string' || args.nodeId === due.id) ? await engine.editMessage(id, due.id, args.text) : null
        if (settled?.settled) {
          const by = await writersOf(body.by)
          return store.withChat(id, async () => {
            const chat = await store.getChat(id)
            if (by) notePluginWrite(chat, by, settled.nodeId)
            notice(by ? await store.saveChat(chat) : chat, 'reload')
            return { value: { nodeId: settled.nodeId, versions: versionsOf(chat, chat.nodes[settled.nodeId]).length }, settled: true }
          })
        }
      }
      return store.withChat(id, async () => {
        if (engine.isRunning(id)) throw refusal(409, msg`正在生成，稍后再试`, 'busy')
        const chat = await store.getChat(id)
        check?.(chat)
        if (body.what === 'memory') {
          if (!(await store.getSettings()).memory.enabled) throw refusal(409, msg`长期记忆没开`, 'off')
          const { entry, same } = writeEntry(chat, args, { plugin: plugin.name, history: historyOf(activePath(chat)) })
          if (!same) notice(await store.saveChat(chat), 'memory')
          return { value: entry }
        }
        // A new version is new words in the chat: whose code wrote them is kept with them (专门复核 W1).
        const made = body.what === 'addVersion' ? addVersion(chat, args.text, { nodeId: typeof args.nodeId === 'string' ? args.nodeId : undefined }) : null
        const nodeId = made?.nodeId ?? versionToShow(chat, args.nodeId)
        if (!made) selectNode(chat, nodeId)
        const by = made ? await writersOf(body.by) : null
        if (by) notePluginWrite(chat, by, nodeId)
        await afterMessages(chat, TAVERN_EVENTS.MESSAGE_SWIPED, nodeId)
        notice(await store.saveChat(chat), 'reload')
        return { value: { nodeId, ...(made ? { versions: made.versions } : {}) } }
      })
    }],
    ['POST', /^\/api\/plugins\/([\w-]+)\/storage-manage$/, ([id], body) => pluginStorage(id, body, true)],
    // Its switch ({ on, knowingly }: one marked malicious goes on only knowingly).
    ['PUT', /^\/api\/plugins\/([\w-]+)$/, ([id], body) => plugins.setOn(id, body?.on === true, { knowingly: body?.knowingly === true })],
    ['DELETE', /^\/api\/plugins\/([\w-]+)$/, ([id]) => plugins.remove(id)],
    // One of its pages (its panel, its settings page) as HTML, for the page to put in a frame of the plugin's own.
    ['GET', /^\/api\/plugins\/([\w-]+)\/pages\/(panel|settings|page|simBoard|overlay)$/, async ([id, which]) => {
      const plugin = await pluginHere(id)
      if (plugin?.off?.includes(which)) holdTo(plugin, which)
      return { html: await plugins.page(id, which) }
    }],
    ['GET', /^\/api\/plugins\/([\w-]+)\/file$/, async ([id]) => {
      const record = await publisher.recordOf('plugin', id).catch(() => null)
      return plugins.exportOf(id, record ? { slug: record.itemId.split('.').slice(1).join('.'), version: record.version } : null)
    }],
    ...workshopCommunityRoutes({
      workshop, workshopBackend, workshopOptions, version: VERSION,
      platform: features.edition === 'android' ? 'android' : process.platform,
    }),
    // What cards' and plugins' frames keep in their localStorage (frame-storage.mjs): one owner's (the page reads it when
    // a frame of it is made: ?owner=), one owner's changes in order, and what a browser kept itself before, taken over.
    ['GET', /^\/api\/frame-storage\/owner$/, (_, __, url) => frameStorage.one(url.searchParams.get('owner') ?? '')],
    ['POST', /^\/api\/frame-storage\/change$/, (_, body) => frameStorage.change(String(body?.owner ?? ''), body?.changes)],
    ['POST', /^\/api\/frame-storage\/take-over$/, async (_, body) => {
      return frameStorage.takeOver(body?.owners)
    }],
    ...workshopCatalogRoutes({
      extensionWorks,
      assetJobs: downloads,
      phoneTrust: ['ios', 'android'].includes(features.edition) ? deviceTrust(store, workshop) : null,
      workshop, workshopBackend, workshopCatalog, accountView, registerKeyIfIn, authorKey,
      publisher, rememberExport, submissionsOfBackend, withListing, readHiddenSubmissions, proposals, fromFile,
      saveHiddenSubmissions: kept => writeJson(hiddenSubmissionsFile, kept),
    }),
    ['GET', /^\/api\/health$/, () => health()],
    ['GET', /^\/api\/status$/, async () => ({
      rateLimit: engine.rateLimit(),
      lastInit: engine.lastInit(),
      dataRoot: store.dirs.root,
      claudeConfigDir: subscription?.configDir ?? null,
      proxy: isolation.proxy,
      network: network.describe(),
      claudeExecutable: subscription ? subscription.executable() : null,
      launcher: hasLauncher(),
      privacyNoticeVersion: privacyVersion,
      displayBatch: DISPLAY_BATCH,
      version: VERSION,
      edition: features.edition,
      features,
      // Whether the page loads anything for 扩展 at all (web/extensions.js).
      ...(extensions ? { extensions: await extensions.installed() } : {}),
    })],
    ['GET', /^\/api\/auth$/, async () => (!subscription || (await store.getSettings()).subscription === 'off' ? { disabled: true } : subscription.authStatus())],
    // Subscription models (where there is a subscription and it is on), then every provider's models.
    ['GET', /^\/api\/models$/, async () => {
      const settings = await store.getSettings()
      const useSubscription = Boolean(subscription) && settings.subscription !== 'off'
      let accountError = null
      if (useSubscription) {
        try {
          await subscription.listModels()
        } catch (error) {
          accountError = String(error?.message ?? error).slice(0, 160)
        }
      }
      const learned = await store.getModelContext()
      // Each with its context window and when 自动压缩 would compact there (context.mjs).
      const choices = [
        ...(useSubscription ? subscription.choices().map(m => ({ ...m, group: msg`Claude 订阅`, subscription: true })) : []),
        // `plan` is for the line that says the plan is in use: not where it may not be.
        ...providerChoices(await store.getProviders(), await store.getModelTraits()).map(({ plan, ...choice }) => (plan && chatgpt.plan.admits() ? { ...choice, plan } : choice)),
      ].map(choice => ({ ...choice, context: contextInfo(choice.id, { settings, learned }) }))
      // 设置 → 模型's 思考 and 努力程度: what a chat's 思考 follows until it picks its own.
      return { choices, defaultModel: modelRef(settings.model), accountError, subscription: useSubscription, reasoning: { thinking: settings.thinking, effort: settings.effort } }
    }],
    ['GET', /^\/api\/usage$/, async (_, __, url) => {
      const days = Math.min(Math.max(Number(url.searchParams.get('days')) || 7, 1), 90)
      // Absent: not narrowed by it. Empty is a value of its own (no card, a model not known).
      const only = Object.fromEntries(['kind', 'model', 'card', 'chat'].map(key => [key, url.searchParams.get(key)]))
      const [heads, cards, providers] = await Promise.all([store.chatHeads(null, chatSummary), store.listCardNames(), store.getProviders()])
      const summary = await ledger.summary({ days, only, cards, chats: heads.map(head => head.summary) })
      for (const row of summary.byModel) row.label = refLabel(row.model, providers) ?? row.label
      for (const row of summary.filters.models) row.label = refLabel(row.id, providers) ?? row.label
      return summary
    }],

    // Custom API providers. Keys go in, never out (publicProvider).
    ['GET', /^\/api\/providers$/, async () => {
      const [providers, settings] = await Promise.all([store.getProviders(), store.getSettings()])
      // This install's own (`local`) ones are not set up here: only the saved ones are listed.
      return { providers: providers.filter(p => !p.local).map(p => publicProvider(p)), apis: APIS, subscription: settings.subscription, subscriptionLocked: !features.subscription }
    }],
    ['POST', /^\/api\/providers$/, async (_, body) => {
      const providers = await store.getProviders()
      const provider = normalizeProvider(body, null, new Set(providers.map(p => p.id)))
      await store.saveProviders([...providers, provider])
      return publicProvider(provider)
    }],
    ['PUT', /^\/api\/providers\/([\w-]+)$/, async ([id], body) => {
      const providers = await store.getProviders()
      const index = providers.findIndex(p => p.id === id && !p.local)
      if (index < 0) throw httpError(404, msg`供应商不存在`)
      // Another address and no key typed: the saved one is not sent there (`keyless`: the page says to enter it again).
      const keyless = leavesKey(body, providers[index]) && !body.clearKey
      const provider = normalizeProvider(keyless ? { ...body, clearKey: true } : body, providers[index])
      providers[index] = provider
      await store.saveProviders(providers)
      return { ...publicProvider(provider), ...(keyless ? { keyless } : {}) }
    }],
    ['DELETE', /^\/api\/providers\/([\w-]+)$/, async ([id]) => {
      const providers = await store.getProviders()
      await store.saveProviders(providers.filter(p => p.id !== id))
      const settings = await store.getSettings()
      if (isProviderRef(settings.model) && settings.model.startsWith(`${id}/`)) await store.saveSettings({ model: settings.subscription === 'off' ? '' : 'sonnet' })
      return { ok: true }
    }],
    // The one place keys leave the server: a file the user saves to move providers to the phone.
    // POST, so it needs the X-Agent-Tavern header like every other write. `passphrase`: the keys go locked with it.
    ['POST', /^\/api\/providers\/export$/, async (_, body) => {
      const [providers, settings] = await Promise.all([store.getProviders(), store.getSettings()])
      const { archive, skipped } = exportProviders(providers.filter(p => !p.local), settings.model)
      return { archive: cleanPassphrase(body?.passphrase) ? await lockArchive(archive, body.passphrase) : archive, skipped }
    }],
    ['POST', /^\/api\/providers\/import$/, async (_, body) => {
      const archive = await openArchive(body.archive, body.passphrase)
      const { list, added, updated, failed, keyless, defaultModel } = importProviders((await store.getProviders()).filter(p => !p.local), archive)
      await store.saveProviders(list)
      // Take the file's default model unless this side already uses one of its providers.
      const settings = await store.getSettings()
      const current = isProviderRef(settings.model) && list.some(p => settings.model.startsWith(`${p.id}/`))
      if (defaultModel && !current) await store.saveSettings({ model: defaultModel })
      return { added, updated, failed, keyless, defaultModel: current ? '' : defaultModel }
    }],
    // ChatGPT 会员 (server/chatgpt/): no such addresses where the edition has none of it. The sign-in address stays out of every log.
    ...(chatgpt ? [
      ['GET', /^\/api\/chatgpt$/, () => chatgptView()],
      ['POST', /^\/api\/chatgpt\/login$/, chatgptHere(async () => ({ url: (await chatgpt.login.begin()).url }))],
      ['POST', /^\/api\/chatgpt\/cancel$/, chatgptHere(async () => { await chatgpt.login.cancel() })],
      ['POST', /^\/api\/chatgpt\/logout$/, chatgptHere(async () => ({ revoked: (await chatgpt.login.signOut()).revoked }))],
      ['POST', /^\/api\/chatgpt\/models$/, chatgptHere(async () => { await chatgpt.list() })],
      ['PUT', /^\/api\/chatgpt$/, chatgptHere(async (_, body) => { await chatgpt.plan.change(body ?? {}) })],
    ] : []),
    // DSH's providers (address, protocol, models; keys stay in DSH) from a profile's cordis.patch.yml.
    ['POST', /^\/api\/providers\/import-dsh$/, async (_, body) => {
      if (!features.dshImport) throw httpError(404, msg`没有这个接口`)
      const profile = typeof body.profile === 'string' && /^[\w-]{1,40}$/.test(body.profile) ? body.profile : 'desktop'
      const file = path.join(homedir(), '.dsh', 'profiles', profile, 'cordis.patch.yml')
      let doc
      try {
        doc = YAML.parse(await readFile(file, 'utf8'))
      } catch (error) {
        throw httpError(404, error.code === 'ENOENT' ? msg`没找到 DSH 配置：${file}` : msg`DSH 配置读不了：${String(error.message).slice(0, 120)}`)
      }
      const { drafts, skipped } = providersFromDsh(doc)
      const { list, added, updated } = mergeDshProviders(await store.getProviders(), drafts)
      await store.saveProviders(list)
      return { added, updated, skipped, file }
    }],
    // The provider's own model list (GET /models): a connection check that calls no model.
    ['POST', /^\/api\/providers\/models$/, async (_, body) => {
      // 配图's 手动填地址: the address and key in the form (or the ones saved), no provider.
      const saved = body.id === IMAGE_URL_PROVIDER ? null : (await store.getProviders()).find(p => p.id === body.id) ?? null
      const draft = body.id === IMAGE_URL_PROVIDER
        ? await media.urlProvider({ imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl : (await media.settings()).imageUrl }, typeof body.imageKey === 'string' ? body.imageKey.trim() : '')
        : draftProvider(body, saved)
      let listed
      try {
        listed = await listRemoteModelDetails(draft, { proxy: isolation.proxy, signal: AbortSignal.timeout(20000) })
      } catch (error) {
        // Turned away for want of the key that stayed with the old address: not a wrong key, one to enter again.
        if ([401, 403].includes(error?.providerStatus) && saved?.apiKey && !draft.apiKey && !publicProvider(draft).envKeySet) throw httpError(502, msg`${draft.name} 拒绝了请求：地址换了，原来保存的 API Key 没有带过去，要重新填。（${String(error.message).slice(0, 160)}）`)
        throw httpError(502, providerError(draft, error))
      }
      // What the list says of context windows (自动压缩), by this provider's model where it is saved already.
      const heard = Object.fromEntries(Object.entries(listed.contexts).map(([id, size]) => [body.id ? `${body.id}/${id}` : id, size]))
      if (Object.keys(heard).length && body.id !== IMAGE_URL_PROVIDER) await store.learnModelContext(heard).catch(() => {})
      // Which of them take pictures (聊天发图), of a provider already saved.
      const sees = Object.fromEntries(Object.entries(listed.pictures ?? {}).map(([id, listed]) => [`${body.id}/${id}`, { listed }]))
      if (Object.keys(sees).length && body.id && body.id !== IMAGE_URL_PROVIDER) await store.learnModelTraits(sees).catch(() => {})
      return { models: listed.models }
    }],
    ['GET', /^\/api\/settings$/, async () => {
      // The stamp taken before the record is read (第十二次复核 AA8): a change in between gives an older stamp, never a new one.
      const stamp = writersStamp
      return withStamp(await store.getSettings(), stamp)
    }],
    ['PUT', /^\/api\/settings$/, async (_, body) => {
      let stamp = writersStamp
      const previous = await store.getSettings()
      const before = previous.proxy
      // A card UI's global variables come as the keys it changed (globalVarsPatch), put over those saved now.
      // Written by a plugin from the workshop: every chat's pages that may show them are held until it is trusted (第九次复核 X2).
      // An empty delta cannot write any variables. Don't mark every chat for a no-op.
      const patch = body?.globalVarsPatch
      const writesGlobals = patch === undefined ? body?.globalVars !== undefined
        : Object.keys(patch?.set ?? {}).length > 0 || (Array.isArray(patch?.unset) && patch.unset.length > 0)
      if (writesGlobals) {
        await workshopWriter(store, body.by, { globals: true })
        // One it cannot tell (第十四次复核 F6): kept as plugin:unknown-globals with a print of its own, so trusting it trusts
        // this one write and no later one, and never what a chat could not tell (plugin:unknown, 针对性复核 G1); every chat's
        // pages are held until then.
        if ((await writersOf(body.by))?.includes('plugin:unknown')) {
          const saved = await store.updateSettings(current => ({ pluginWriters: { ...(current.pluginWriters ?? {}), 'plugin:unknown-globals': { print: randomBytes(32).toString('hex'), globals: true } } }))
          writersChanged(saved.pluginWriters ?? {})
        }
      }
      // Taken before the settings are read and saved (第十二次复核 AA8): what they hold is at least that new.
      stamp = writersStamp
      // 清除这条记录 in the plugins window: only the one it names, over the record as it is now (第十次复核 Y8). The record is
      // never put whole from a page: a window's settings read a while ago would undo what was kept since.
      if (typeof body?.forgetPluginWriter === 'string') {
        const key = body.forgetPluginWriter
        const saved = await store.updateSettings(current => (current.pluginWriters?.[key]?.globals ? { pluginWriters: { ...current.pluginWriters, [key]: { ...current.pluginWriters[key], globals: false } } } : {}))
        writersChanged(saved.pluginWriters ?? {})
        return withStamp(saved)
      }
      const saved = body?.globalVarsPatch !== undefined
        ? await store.updateSettings(current => ({ globalVars: patchVars(current.globalVars, body.globalVarsPatch) }))
        : await store.saveSettings({ ...body, media: undefined, pluginWriters: undefined, workshopRegexSeen: undefined })
      uiLanguage = saved.uiLanguage
      // Page only: toggling visibility must not run server memoryChanged scripts.
      if (previous.memory.enabled !== saved.memory.enabled) tellPages({ kind: 'memorySetting', enabled: saved.memory.enabled })
      if (saved.proxy !== before) await network.apply(saved.proxy)
      return withStamp(saved, stamp)
    }],
    ...cardPictureRoutes({ views, scenes, gallery, cardImages, cardFiles, cardCgs, stickers, media, drawHistory, store, lookPictures, oneAtATime, rulebooks }),
    ...cardPlayRoutes({ views, rulebooks, simbooks, store, engine, music, saves, novelVn, notice, chatView, regex, picks, media, scenes, oneAtATime, pageScripts, KIND_OF }),
    ...chatRoutes({
      chatView, asAsked: (...args) => asAsked(...args), engine, store, rulebooks, media, artStyles, prompts, gallery, cardCgs, forge, writersOf,
      guide, plotDraft, tools, afterMessages, notice, tellPages, apiPlugin, putState, frameInfoOf, pageAsks, library, shownRegex, macroRulesOf,
      plugins, views, tidyState, stockName, regexShown, modelRef, turnMarks,
    }),
    ...presetRoutes({
      regex, workshop, forge, store, leftOut, importPresetJson, engine, withPluginPrints, plugins, sweepScriptStorage, frameStorage, tellPages,
      removePreset, workshopRegexNow, pageScripts, summaryOrNone, decodeUpload,
    }),
    // 你的角色 and 文风 (personas.mjs): the lists, an item at a time, and which cards pick which.
    ['GET', /^\/api\/(personas|styles)$/, ([kinds]) => picks.list(KIND_OF[kinds])],
    ['POST', /^\/api\/(personas|styles)$/, ([kinds], body) => picks.create(KIND_OF[kinds], body ?? {})],
    ['POST', /^\/api\/(personas|styles)\/import$/, ([kinds], body) => picks.importFile(KIND_OF[kinds], body ?? {})],
    ['PUT', /^\/api\/(personas|styles)\/([\w-]+)$/, ([kinds, id], body) => picks.update(KIND_OF[kinds], id, body ?? {})],
    ['DELETE', /^\/api\/(personas|styles)\/([\w-]+)$/, ([kinds, id]) => picks.remove(KIND_OF[kinds], id)],
    ['POST', /^\/api\/(personas|styles)\/([\w-]+)\/copy$/, ([kinds, id], body) => picks.copy(KIND_OF[kinds], id, body ?? {})],
    ['POST', /^\/api\/(personas|styles)\/([\w-]+)\/default$/, ([kinds, id]) => picks.setDefault(KIND_OF[kinds], id)],
    ...appearanceRoutes({ blockWords, engine, appearance, userAvatars, palettes, themes, themeLink, agentBase, looks, accessToken }),
    // 设置 → 网络代理: the mode in force, the proxy it resolved to, and whether --proxy fixed it.
    ['GET', /^\/api\/network$/, () => network.describe()],
    ['POST', /^\/api\/network\/refresh$/, async () => network.apply((await store.getSettings()).proxy)],

    // Pictures and voice (media.mjs).
    ['GET', /^\/api\/media\/settings$/, async () => mediaSettingsView(await media.tagWorkflow(await media.settings()))],
    ['PUT', /^\/api\/media\/settings$/, async (_, body) => {
      const previous = await media.tagWorkflow(await media.settings())
      // Another tavern's LAN link carries its access key after #k=: the key goes to its own file.
      let voiceKey = null
      if (typeof body.ttsUrl === 'string' && body.ttsUrl.includes('#')) {
        const [url, fragment] = body.ttsUrl.split('#')
        voiceKey = /(?:^|&)k=([^&]+)/.exec(fragment)?.[1] ?? null
        body = { ...body, ttsUrl: url }
      }
      // `partial` (the settings window's 保存): a setting written wrong is said ([{ field, error }]) and left as it was,
      // and the rest is saved. It used to stop them all: a user name the browser had filled in at 配图's address box
      // (out of sight) kept 朗读's settings from being saved, 2026-12-16.
      const refused = body.partial === true ? [] : null
      const put = async (field, run) => {
        try {
          await run()
        } catch (error) {
          if (!refused || !error.status) throw error
          refused.push({ field, error: error.message })
        }
      }
      const wrong = field => Boolean(refused?.some(item => item.field === field))
      const next = media.cleanSettings(body, previous, refused)
      if (voiceKey) await put('ttsUrl', () => media.setTtsKey(decodeURIComponent(voiceKey)))
      // A key belongs to the address it came with: a new address without one drops it.
      else if (body.ttsClearKey === true || next.ttsUrl !== previous.ttsUrl) await media.setTtsKey('')
      // NovelAI's address first ('' for NovelAI's own), so a wrong one stops the save before the key for it is kept.
      if (typeof body.naiUrl === 'string') await put('naiUrl', () => media.setNaiUrl(body.naiUrl))
      // The NovelAI token goes to its own file; a blank field keeps the saved one.
      // One typed for an address not taken is not kept for the address before it.
      if (typeof body.naiToken === 'string' && body.naiToken.trim()) {
        if (!wrong('naiUrl')) await put('naiToken', () => media.setNaiToken(body.naiToken))
      }
      else if (body.naiClearToken === true) await media.setNaiToken('')
      // Cloud speech keys (fishKey, minimaxKey, mossKey) the same way, each in voice-keys.json.
      for (const id of VOICE_KEYED) {
        if (typeof body[`${id}Key`] === 'string' && body[`${id}Key`].trim()) await put(`${id}Key`, () => media.setVoiceKey(id, body[`${id}Key`]))
        else if (body[`${id}ClearKey`] === true) await media.setVoiceKey(id, '')
      }
      // An own backend's settings ({ id: { name: value } }), kept by it: named own:<id>:<name> on the page.
      for (const [id, values] of Object.entries(body.own ?? {})) {
        for (const [name, value] of Object.entries(values ?? {})) await put(`own:${id}:${name}`, () => media.saveOwn(id, name, value))
      }
      // 手动填地址: the key goes with the address saved now (image-keys.json).
      if (typeof body.imageKey === 'string' && body.imageKey.trim()) {
        if (!wrong('imageUrl')) await put('imageKey', () => media.setImageKey(next.imageUrl, body.imageKey))
      }
      else if (body.imageClearKey === true && next.imageUrl) await media.setImageKey(next.imageUrl, '')
      // 生图方案: a plan saved now names the workflow imported now; one switched to brings its workflow back
      // (none kept under that tag, or a plan that draws otherwise: the imported one stays).
      if (Array.isArray(body.imagePresets)) next.imagePresets = media.stampPresets(next.imagePresets, previous)
      if (next.comfyWorkflowTag !== previous.comfyWorkflowTag && !(await media.useWorkflowTag(next.comfyWorkflowTag))) next.comfyWorkflowTag = previous.comfyWorkflowTag
      await store.saveSettings({ media: next })
      await media.pruneWorkflows(next)
      return { ...(await mediaSettingsView(next)), ...(refused?.length ? { refused: refused.map(({ field, error }) => ({ field, error: localize(error) })) } : {}) }
    }],
    ['POST', /^\/api\/media\/novelai\/check$/, (_, body) => media.naiCheck(typeof body?.token === 'string' ? body.token.trim() : '', typeof body?.url === 'string' ? body.url : undefined)],
    // body.purpose: 'scene' / 'sprite' for the one 背景 or 立绘 are drawn with; with workflow null, that one goes.
    // media: the settings after it (an imported one for everything gets a new comfyWorkflowTag).
    ['PUT', /^\/api\/media\/workflow$/, async (_, body) => ({ workflow: await media.saveWorkflow(body.workflow, typeof body.purpose === 'string' ? body.purpose : ''), media: await media.settings() })],
    ['GET', /^\/api\/media\/voices$/, () => media.voices()],
    // The bridge's own path, so a tavern elsewhere (the phone) can use this one as its voice service.
    ['GET', /^\/api\/persona\/list$/, () => media.personaList()],
    ['GET', /^\/api\/media\/loras$/, () => media.loras()],
    ['POST', /^\/api\/media\/comfy\/models$/, (_, body) => media.comfyModels(body?.url)],
    // 做成视觉小说: whether the 画图方式 picked can draw a 表情 from the 立绘.
    ['POST', /^\/api\/media\/draws-from-picture$/, async (_, body) => {
      const chosen = await media.settingsFor(drawChoiceOf(body))
      return { drawsFromPicture: await media.drawsFromPicture(chosen), editsPicture: await media.editsPicture(chosen), backend: chosen.imageBackend, model: chosen.imageBackend === 'openai' ? chosen.imageEditModel || chosen.imageModel || '' : '' }
    }],
    // Picture prompt library (prompts.mjs).
    ['GET', /^\/api\/prompts$/, (_, __, url) => prompts.list(String(url.searchParams.get('cardId') ?? ''))],
    ['POST', /^\/api\/prompts$/, (_, body) => prompts.saveManual(body ?? {})],
    ['PUT', /^\/api\/prompts\/([\w-]+)$/, ([id], body) => prompts.update(id, body ?? {})],
    ['DELETE', /^\/api\/prompts\/([\w-]+)$/, ([id]) => prompts.remove(id)],
    ...forgeRoutes({ forge, store, plotDraft }),
    // 用已有的世界书: how many requests reading this one takes before the talk begins, said where it is picked.
    ['GET', /^\/api\/worldbooks\/([\w-]+)\/reading$/, ([id]) => forge.readingCost(id)],
    // 错误日志: the page's own mistakes come in; the report goes out only as the player copies or saves it.
    ['GET', /^\/api\/diagnostics$/, async () => ({ count: (await diagnostics.list()).length })],
    ['POST', /^\/api\/diagnostics\/page$/, async (_, body) => {
      // A warning (a card's interface used a command this app does not have) goes with the operations, not the errors.
      if (body?.level === 'warn') {
        await diagnostics.note({ level: 'warn', what: body.kind === 'slash' ? msg`卡片界面的命令` : String(body.kind ?? '').slice(0, 40), detail: msg`没有这个命令，跳过了：${String(body.message ?? '').slice(0, 200)}` })
        return { ok: true }
      }
      await diagnostics.record({ source: 'page', what: String(body?.kind ?? 'error').slice(0, 40), message: String(body?.message ?? ''), stack: String(body?.stack ?? '') })
      return { ok: true }
    }],
    ['POST', /^\/api\/diagnostics\/report$/, (_, body) => diagnostics.report({ page: body?.page && typeof body.page === 'object' ? body.page : {}, chatId: String(body?.chatId ?? ''), lastTurn: body?.lastTurn === true })],
    ['DELETE', /^\/api\/diagnostics$/, () => diagnostics.clear()],
    ['GET', /^\/api\/access$/, async () => accessView()],
    // The default persona (its name and description), as when there was one.
    ['GET', /^\/api\/persona$/, () => store.getPersona()],
    ['PUT', /^\/api\/persona$/, (_, body) => store.savePersona(body)],

    ...cardRoutes({
      workshop, store, leftOut, avatarThumbs, uploadedPack, cardRows, takeCard, cardPacks, assetCache, authorizeAssets, downloads, remoteMedia,
      withRulebook, removeCard, forge, drawHistory, writeCoverArt, media, exportedCard, summaryOrNone, readCardUpload, cardEditView,
    }),
    // An 整合包 looked through (POST /api/card-packs, kind 'bundle'), imported as ticked in its window.
    ['POST', /^\/api\/card-bundles\/import$/, async (_, body) => {
      const pack = uploadedPack(body)
      if (pack?.kind !== 'bundle') throw httpError(410, msg`上传的文件已经过期，请重新选一次`)
      const result = await bundles.take(pack, body?.choices ?? {})
      clearTimeout(packUpload?.timer)
      packUpload = null
      return result
    }],
    // 导出角色卡 → 带上图片和设置: what this card has to take along, and the zip of what was ticked (fetched from
    // GET /api/card-packs/:token).
    // 备份与换设备: what there is to take, by kind; the export of what was ticked (a link to fetch); an import's progress.
    // 多端同步 (server/sync/, web/sync.js): this device, the partners and what waits; pairing; a sync now; deciding.
    ...syncRoutes(sync),
    ...changeRoutes({ changes, around: aroundChats, writer: writerOfFrame, fromWorkshop }),
    // What a frame reads and writes of the library (library-writes.mjs has every `what`): { owner, what, args: [its
    // arguments in order], chatId (the open chat) }. → { value, changeId, change?, chat? }; a read's as ?query, args in JSON.
    ['POST', /^\/api\/library-writes$/, (_, body) => library.write(body ?? {}, { shownRegex: shownRegex(body?.chatId) })],
    ['GET', /^\/api\/library-reads$/, (_, __, url) => {
      const { args, ...asked } = Object.fromEntries(url.searchParams)
      try {
        return library.read({ ...asked, args: args ? JSON.parse(args) : [] })
      } catch {
        throw refusal(400, msg`参数不是 JSON`, 'invalid')
      }
    }],
    ...(extensions ? extensionRoutes(extensions) : []),
    ...(addons ? addonRoutes(addons) : []),
    ['GET', /^\/api\/backup$/, () => backup.survey()],
    ['POST', /^\/api\/backup\/export$/, async (_, body) => {
      const token = randomBytes(12).toString('hex')
      const expected = await backup.checkExport(body?.include)
      clearTimeout(backupExport?.timer)
      // The passphrase stays in memory, with the ticks, for as long as the address works: never in the address.
      const passphrase = cleanPassphrase(body?.passphrase)
      backupExport = keepFor({ token, include: Array.isArray(body?.include) ? body.include : [], passphrase, expected, state: 'waiting', error: '' }, () => {
        if (backupExport?.token === token) backupExport = null
      })
      return { path: `/api/backup/exports/${token}`, name: backupName(), left: expected.left }
    }],
    // How the download of an export goes: a browser says that one failed, not why.
    ['GET', /^\/api\/backup\/export\/([0-9a-f]{24})$/, ([token]) => {
      if (backupExport?.token !== token) throw httpError(404, msg`导出的文件已经过期，请重新导出`)
      return { state: backupExport.state, error: backupExport.error }
    }],
    ['POST', /^\/api\/backup\/import$/, async (_, body) => {
      if (!backupUpload || body?.upload !== backupUpload.token) throw httpError(410, msg`上传的文件已经过期，请重新选一次`)
      // Kept while it is read: the import lets go of it when done.
      clearTimeout(backupUpload.timer)
      const { token, file } = backupUpload
      let keys
      try {
        keys = await backup.openKeys(file, { include: body?.include, passphrase: body?.passphrase })
      } catch (error) {
        // Nothing was changed, and the file stays for another try.
        if (backupUpload?.token === token) holdBackupUpload({ token, file })
        throw error
      }
      if (backupUpload?.token !== token) throw httpError(410, msg`上传的文件已经过期，请重新选一次`)
      return backup.startImport(file, { include: body?.include, conflict: body?.conflict === 'replace' ? 'replace' : 'keep', keys }, {
        done: async () => {
          await dataRestored()
          if (backupUpload?.file === file) await dropBackupUpload()
        },
      })
    }],
    ['GET', /^\/api\/backup\/import$/, () => backup.status()],
    ['DELETE', /^\/api\/backup\/upload$/, async () => {
      if (backup.status().state !== 'running') await dropBackupUpload()
      return { ok: true }
    }],
    ['POST', /^\/api\/cards\/([\w-]+)\/pack$/, async ([id], body) => {
      clearTimeout(packExport?.timer)
      packExport = null
      const card = await store.getCard(id)
      const { parts, size, included } = await cardPacks.build(id, body?.include, withRules => packedCardFile(id, withRules))
      const token = randomBytes(12).toString('hex')
      packExport = keepFor({ token, parts, size }, () => {
        if (packExport?.token === token) packExport = null
      })
      return { path: `/api/card-packs/${token}`, name: `${card.name}.zip`, size, included }
    }],
    // 导出 → .charx (card-bundle.mjs charxFiles): the card and its pictures for SillyTavern and RisuAI, fetched as a pack is.
    ['POST', /^\/api\/cards\/([\w-]+)\/charx$/, async ([id]) => {
      clearTimeout(packExport?.timer)
      packExport = null
      const card = await withRulebook(await store.getCard(id))
      const picture = card.hasAvatar ? await readFile(store.avatarPath(id)).catch(() => null) : null
      const raw = await cardRaw(store, card, picture)
      const written = sillyTavernCard(forSillyTavern(card, raw), raw)
      // The card's own character: the cast entry of its name, else the only one who is not the player.
      const cast = cleanCardMedia(card.media).roster
      const own = cast.find(entry => entry.name === card.name) ?? (cast.filter(entry => !entry.player).length === 1 ? cast.find(entry => !entry.player) : null)
      const kept = own ? await scenes.sprites(id) : null
      const faces = {}
      const sprite = own ? kept?.sprites?.[own.id] : null
      if (sprite) faces.neutral = (await scenes.readSprite(id, sprite.file))?.data
      for (const [expression, face] of Object.entries(own ? kept?.expressions?.[own.id] ?? {} : {})) faces[expression] = (await scenes.readSprite(id, face.file))?.data
      for (const key of Object.keys(faces)) if (!faces[key]) delete faces[key]
      // Those the player added go along under their own names (plans/85).
      const moods = own ? await moodPictures(kept, own.id, async file => (await scenes.readSprite(id, file))?.data) : []
      const backgrounds = []
      for (const scene of (await scenes.list(id)).scenes) {
        const data = scene.file ? (await scenes.readPicture(id, scene.file))?.data : null
        if (data) backgrounds.push({ name: scene.name, data })
      }
      const cgs = []
      for (const group of await cardCgs.read(id)) {
        for (const picture of group.pictures ?? []) {
          // A .charx holds pictures only: a video CG (动态 CG, up to 100 MB) is not read to be dropped.
          if (/\.(mp4|webm)$/i.test(picture.file ?? '')) continue
          const data = (await cardCgs.readPicture(id, picture.file))?.data
          if (data) cgs.push({ group: group.name, data })
        }
      }
      const { files, counts } = charxFiles(written, { icon: picture, faces, moods, backgrounds, cgs })
      const when = new Date()
      const entries = files.map(file => ({ ...file, when, crc: crcOf(file.data) }))
      const { parts, size } = zipParts(entries)
      if (size > MAX_PACK) throw httpError(413, msg`选的内容太大了（超过 500MB），去掉几项再导出`)
      const token = randomBytes(12).toString('hex')
      packExport = keepFor({ token, parts, size }, () => {
        if (packExport?.token === token) packExport = null
      })
      return { path: `/api/card-packs/${token}`, name: `${card.name}.charx`, size, counts }
    }],
    ...cardHelpRoutes({ forge, chatView, cardEditView }),
    ...novelRoutes({ forge, novelVn }),
    // 世界书 / 预设 / 正则 / 主题 → 对话修改 (web/talk.js): a book (an imported one, or
    // card-<id> for a card's own), a preset, regex scripts (global, card-<id> or
    // preset-<id>) or the look (appearance), changed by talking like a card; the
    // last proposal taken in can be undone. Apply and undo answer with what was saved.
    ['GET', /^\/api\/talk\/(book|preset|regex|theme)\/([\w-]+)$/, ([kind, id]) => forge.talkGet(kind, id)],
    ['PUT', /^\/api\/talk\/(book|preset|regex|theme)\/([\w-]+)$/, ([kind, id], body) => forge.talkUpdate(kind, id, body ?? {})],
    ['POST', /^\/api\/talk\/(book|preset|regex|theme)\/([\w-]+)$/, ([kind, id], body) => forge.talkAsk(kind, id, body ?? {})],
    ['DELETE', /^\/api\/talk\/(book|preset|regex|theme)\/([\w-]+)$/, ([kind, id]) => forge.talkClear(kind, id)],
    ['POST', /^\/api\/talk\/(book|preset|regex|theme)\/([\w-]+)\/retry$/, ([kind, id], body) => forge.talkRetry(kind, id, body ?? {})],
    ['POST', /^\/api\/talk\/(book|preset|regex|theme)\/([\w-]+)\/stop$/, ([kind, id]) => forge.talkStop(kind, id)],
    ['POST', /^\/api\/talk\/(book|preset|regex|theme)\/([\w-]+)\/discard$/, ([kind, id]) => forge.talkDiscard(kind, id)],
    ['POST', /^\/api\/talk\/(book|preset|regex|theme)\/([\w-]+)\/(apply|undo)$/, async ([kind, id, action], body) => {
      const done = action === 'apply' ? await forge.talkApply(kind, id, body ?? {}) : await forge.talkUndo(kind, id)
      const views = {
        book: () => bookView(done.subject, done.holder ? `card-${done.holder.id}` : done.subject.id),
        preset: () => presetDetail(done.subject),
        regex: () => ({ scripts: done.subject.scripts }),
        theme: async () => await store.getSettings(),
      }
      const holder = kind === 'book' && done.holder ? { card: cardSummary(done.holder) } : {}
      return { session: done.session, applied: done.applied ?? 0, prefix: done.prefix, [kind === 'theme' ? 'settings' : kind]: await views[kind](), ...holder }
    }],
    ...worldbookRoutes({ store, bookView, ownBookCopy, decodeUpload, importBookJson, removeBook }),

    // `frameInfo=1`: what its card's frames read too (frame-info), from the same reading of a long chat's file.
    ['GET', /^\/api\/chats\/([\w-]+)$/, async ([id], _, url) => {
      // Snapshot before the read: a save racing this request needs one more
      // poll, not a completion paired with the previous view.
      const receipt = receipts.forRead(id, url.searchParams.get('replyTicket'))
      const chat = await store.getChat(id, { preview: true })
      const viewing = span('chat.view')
      const view = chatView(chat)
      viewing({ messages: view.path.length })
      const frameInfo = url.searchParams.get('frameInfo') === '1' ? { frameInfo: await frameInfoOf(chat) } : {}
      // The plugins from the workshop that wrote into chats, with their files (第九次复核 X2: one that wrote the global variables
      // holds every chat's pages; said here as the chat is opened, wherever it wrote them).
      // The stamp before the record is read (AA8).
      const pluginWritersStamp = writersStamp
      const pluginWriters = (await store.getSettings()).pluginWriters ?? {}
      // A turn under way: the tags its start said, so a page coming back to it folds its thinking by them.
      const runningTags = engine.runningTags(id)
      return { ...view, ...(chat.noticeEdited ? { noticeEdited: true } : {}), running: engine.isRunning(id), ...receipt, ...(runningTags.length ? { runningTags } : {}), ...tidyState(id), ...frameInfo, pluginWriters, pluginWritersStamp }
    }],
    // 导出文本 in the Android app: the page writes the file; the app fetches it from here into Downloads (saveDownload),
    // since its own saveFile marks every file as JSON. Kept a few minutes.
    ['POST', /^\/api\/text-exports$/, (_, body) => {
      const type = TEXT_EXPORT_TYPES.has(body?.type) ? body.type : 'text/plain'
      const now = Date.now()
      for (const [token, file] of textExports) if (now - file.at > TEXT_EXPORT_KEPT_MS) textExports.delete(token)
      const token = randomBytes(12).toString('hex')
      textExports.set(token, { type, text: String(body?.text ?? ''), at: now })
      return { path: `/api/text-exports/${token}` }
    }],
    // 图库: every picture of every card and chat; an export of the ones picked, as a zip to fetch.
    ['GET', /^\/api\/gallery$/, () => gallery.list()],
    ['GET', /^\/api\/storage$/, () => storage.usage()],
    ['GET', /^\/api\/storage\/card-sizes$/, () => storage.cardSizes()],
    // 图库 → 删除所选: each picture through the way it is deleted where it lives (a reply's picture with its old ones,
    // a background, a 立绘 or one of its expressions, a CG). → { removed, missing }
    ['POST', /^\/api\/gallery\/delete$/, (_, body) => gallery.remove(body?.ids, { forget: (chatId, file) => prompts.forgetPicture(chatId, file) })],
    ['POST', /^\/api\/gallery\/export$/, async (_, body) => {
      clearTimeout(galleryExport?.timer)
      galleryExport = null
      const { parts, size, count, missing } = await gallery.exportZip(body?.ids)
      const token = randomBytes(12).toString('hex')
      // Let go of once it is too old to fetch: hundreds of megabytes would stay till the next export otherwise.
      const timer = setTimeout(() => {
        if (galleryExport?.token === token) galleryExport = null
      }, TEXT_EXPORT_KEPT_MS)
      timer.unref?.()
      clearTimeout(galleryExport?.timer)
      galleryExport = { token, parts, size, at: Date.now(), timer }
      return { path: `/api/gallery/exports/${token}`, count, missing }
    }],
    // EjsTemplate.getSyntaxErrorInfo in a card's frame.
    ['POST', /^\/api\/ejs\/check$/, async (_, body) => {
      const code = String(body?.code ?? '')
      if (code.length > 256 * 1024) throw httpError(400, msg`要检查的模板太长`)
      return { error: templateSyntaxError(code) }
    }],
    // Mvu.parseMessage: the app's own parser, nothing saved.
    ['POST', /^\/api\/mvu\/parse$/, async (_, body) => ({ state: parseUpdates(body?.state, body?.text) })],
  ]

  let access = { mode: 'local', port: 8791, host: '127.0.0.1' }

  /** Work a page's request starts: the player's own asking, or the page's by itself (`auto` in the body, where it does both). */
  const asAsked = (asked, work) => runWithOrigin(asked ? {} : { kind: 'background' }, work)

  function bound() {
    return access
  }

  async function accessView() {
    const settings = await store.getSettings()
    const running = access.mode === 'lan'
    const { addresses } = lanAddresses()
    const token = running ? await store.ensureAccessToken() : ''
    return {
      running: access.mode,
      saved: settings.listen === 'lan' ? 'lan' : 'local',
      port: access.port,
      links: token ? addresses.map(({ host, adapter, kind, primary }) => {
        const url = `http://${host}:${access.port}/#k=${token}`
        return { url, adapter, kind, primary, qr: qrSvg(url) }
      }) : [],
    }
  }

  // What a card frame reads its card's pictures with: its requests carry no cookie (an opaque origin).
  // A key per card that opens that card's avatar, 立绘 and 表情, 场景, CG, 界面图, 附带文件 and the pictures of its 游戏规则 (foes, skills)
  // (CicaTavern.assetUrl, web/shared/frame-assets.js),
  // and its 卡片界面代码 (frame-ui.js)
  // and nothing else; the access token never goes into a frame.
  const frameSecret = randomBytes(16)
  const avatarKey = cardId => createHmac('sha256', frameSecret).update(String(cardId)).digest('hex').slice(0, 32)
  const FRAME_PICTURES = [/^\/api\/cards\/([\w-]+)\/(?:avatar|frame-ui\.js)$/, /^\/api\/(?:sprites|scenes|cgs|images|foes|skills|cached-assets|card-files)\/([\w-]+)\/[\w.-]+$/]
  const framePictureOf = pathname => FRAME_PICTURES.map(pattern => pattern.exec(pathname)?.[1]).find(Boolean) ?? null

  async function allow(req, res, url) {
    // Only LAN mode accepts this machine's other names; loopback needs no interface lookup.
    const lan = access.mode === 'lan'
    if (!hostAllowed(req.headers.host, { lan, names: lan ? lanAddresses().names : new Set() })) {
      sendJson(res, 403, { error: msg`不允许从这个地址访问` })
      return false
    }
    if (!accessToken && (access.mode !== 'lan' || isLoopback(req.socket.remoteAddress))) return true
    if (req.method === 'GET' && OPEN_FILES.has(url.pathname)) return true
    const pictureOf = req.method === 'GET' ? framePictureOf(url.pathname) : null
    if (pictureOf && tokensEqual(url.searchParams.get('fk') ?? '', avatarKey(pictureOf))) return true
    const token = accessToken ?? (await store.ensureAccessToken())
    // Before the cookie is looked at: a link opened from another app (a QR scanner) brings the page without the
    // SameSite=Strict cookie, and the page's own request then carries it, so a signed-in phone gets here too.
    if (req.method === 'POST' && url.pathname === '/api/access/unlock') {
      // Asked before the token is known: a few bytes are all it takes.
      const body = await readBody(req, 4096)
      if (!tokensEqual(body.token, token)) {
        sendJson(res, 403, { error: msg`口令不对` })
        return false
      }
      res.setHeader('set-cookie', accessCookie(token))
      sendJson(res, 200, { ok: true })
      return false
    }
    if (signedIn(req.headers.cookie, token) || tokensEqual(String(req.headers['x-agent-tavern-key'] ?? ''), token)) return true
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/login')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(loginPage(features.appName))
      return false
    }
    sendJson(res, 401, { error: msg`需要本机给出的链接` })
    return false
  }

  /**
   * A connection nobody configured may be made: its setting is on (when one is
   * named) and, in the public builds, the 隐私与网络 notice has been seen.
   */
  async function allowed(setting) {
    const settings = await store.getSettings()
    if (setting && settings[setting] === false) return false
    return !features.privacyNotice || settings.privacyNotice >= privacyVersion
  }

  // 设置 → 界面语言, kept here so a request does not read the settings file for it.
  let uiLanguage = null

  /** Each request runs in the language of the page that sent it (server/i18n.mjs). */
  async function handle(req, res) {
    uiLanguage ??= (await store.getSettings()).uiLanguage
    // 性能记录: a page recording asks for each request's timings (x-perf); others are not timed.
    // Whose request it is (origin.mjs): this computer's (opened by its own LAN address too: both ends are the same), or another device's.
    const remote = !isLoopback(req.socket.remoteAddress) && req.socket.remoteAddress !== req.socket.localAddress
    return traced(req.headers['x-perf'] === '1', () => withLanguage(requestLanguage(uiLanguage, req), () => runWithOrigin({ kind: 'user', remote }, () => serve(req, res))))
  }

  // Compression saves airtime on Wi-Fi. On a loopback connection (including
  // a phone's embedded server) the extra CPU costs more than sending the bytes.
  const staticCode = (req, res, body, type, cors = false) => sendStaticCode(req, res, body, type, {
    cors, compress: compressStatic ?? !isLoopback(req.socket.remoteAddress),
  })

  const files = createFiles({
    exportedCard, store, sendJson, changes, assetCache, remoteMedia, sendPiece, NO_FRAMES, frameUiOf, avatarThumbs,
    access: () => access, accessToken, features, scenes, cardCgs, lookPictures, cardImages, cardFiles, rulebooks, music, WEB_ROOT, readBody,
    saves, stickers, drawHistory, looks, palettes, themes, appearance, userAvatars, forge, media,
  })
  const drawing = createDrawing({ readBody, media, sendJson, asAsked, scenes, store, rulebooks, prompts, sendChatAnswer, viewMode, chatView, engine })
  async function serve(req, res) {
    const url = requestUrl(req)
    if (!url) return sendJson(res, 400, { error: msg`地址不对` })
    if (!(await allow(req, res, url))) return
    res.logFailures = true
    if (desktop) {
      if (leaving) {
        // Still this instance until the replacement takes the port: a launcher that got 503 here took the port for
        // free and started a second server.
        if (req.method === 'GET' && url.pathname === '/api/health') return sendJson(res, 200, { ...health(), restarting: true })
        if (req.method === 'GET' && url.pathname === '/api/boot' && isLoopback(req.socket.remoteAddress)) return sendJson(res, 200, { ...(await desktop.status()), restarting: true })
        return sendJson(res, 503, { code: 'RESTARTING' })
      }
      if (url.pathname !== '/api/boot/restart' && (req.method !== 'GET' || /\/(exports|card-packs|text-exports)\//.test(url.pathname))) {
        transfers++
        res.once('close', () => { transfers-- })
      }
    }
    if (!presence.size) armIdle()
    if (req.method === 'GET' && url.pathname === '/api/presence') return holdPresence(req, res)

    // An extension's files (extensions.mjs): a version's address never changes what it gives, so it is kept for good.
    const extensionFile = extensions && /^\/extensions\/([a-z0-9-]+)\/([0-9a-f]{16})\/(.+)$/.exec(url.pathname)
    if (req.method === 'GET' && extensionFile) {
      let rel = ''
      try { rel = decodeURIComponent(extensionFile[3]) } catch { /* no file has such a name */ }
      const found = await extensions.file(extensionFile[1], extensionFile[2], rel)
      if (!found) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
        return res.end()
      }
      res.writeHead(200, { 'content-type': found.type, 'content-length': found.body.length, 'cache-control': 'max-age=31536000, immutable' })
      return res.end(found.body)
    }

    // The page's subscription parts come with the subscription backend.
    if (req.method === 'GET' && url.pathname === '/subscription.js' && subscription) {
      return staticCode(req, res, await readFile(subscription.pageFile), 'text/javascript; charset=utf-8')
    }
    if (req.method === 'GET' && STATIC[url.pathname]) {
      const [file, type] = STATIC[url.pathname]
      // 做一套主题 shows this page in a frame of the app's own (web/theme-maker.js). 'self' is every page around it: not one
      // a card made, whose origin is none.
      if (file === 'theme-preview.html') res.setHeader('content-security-policy', "frame-ancestors 'self'")
      let body = await readFile(path.join(WEB_ROOT, file))
      if (file === 'index.html') {
        body = pageIn(body.toString('utf8'), currentLanguage())
        if (desktop && isLoopback(req.socket.remoteAddress)) {
          const info = await desktop.status()
          const marker = '<meta name="cica-boot" content="' + instance + '" data-stale="' + info.stale + '" data-restart="' + info.restart + '">'
          body = body.replace('</head>', marker + '</head>')
        }
      }
      // /script.js is also imported by the sandboxed card frame (opaque origin).
      if (type.startsWith('text/javascript') || type.startsWith('text/css')) {
        return staticCode(req, res, body, type, url.pathname === '/script.js')
      }
      res.writeHead(200, { 'content-type': type, 'cache-control': type.startsWith('font/') ? 'max-age=2592000' : 'no-cache' })
      return res.end(body)
    }
    // A card's own picture asked for with its card's key may be read by that card's frame, not only shown: a texture, a
    // canvas's pixels (crossOrigin = 'anonymous'; the frame's origin is opaque). Not its code, nor the card's whole file.
    if (req.method === 'GET' && url.searchParams.has('fk') && !url.searchParams.has('whole') && !url.pathname.endsWith('/frame-ui.js')) {
      const owner = framePictureOf(url.pathname)
      if (owner && tokensEqual(url.searchParams.get('fk'), avatarKey(owner))) res.setHeader('access-control-allow-origin', '*')
    }
    // Pictures, sounds and other files, by their addresses (routes/files.mjs).
    const filesSaid = await files(url, req, res)
    if (filesSaid !== NOT_HERE) return filesSaid

    // 附带文件 put in from the card's window, its bytes as they are: PUT /api/cards/:id/files?name=…&ext=glb.
    const cardFile = /^\/api\/cards\/([\w-]+)\/files$/.exec(url.pathname)
    if (req.method === 'PUT' && cardFile) {
      if (req.headers['x-agent-tavern'] !== '1') {
        res.logFailures = false
        return sendJson(res, 403, { error: msg`缺少请求头` })
      }
      return sendJson(res, 200, { files: await cardFiles.put(cardFile[1], url.searchParams.get('name') ?? '', url.searchParams.get('ext') ?? '', req, Number(req.headers['content-length']) || 0) })
    }
    // A zip to import, sent as it is (not as JSON: half a gigabyte would not fit a string). → what /api/cards/inspect
    // says of its card, and the token to import it by ({ pack } to /api/cards/import).
    if (req.method === 'POST' && url.pathname === '/api/card-packs') {
      // Only the page's own upload (it says so), as every other POST: another site's form cannot fill memory here.
      if (req.headers['x-agent-tavern'] !== '1') {
        res.logFailures = false
        return sendJson(res, 403, { error: msg`缺少请求头` })
      }
      const length = Number(req.headers['content-length'])
      // A little over the pack's most: the zip's own bookkeeping.
      const most = MAX_PACK + 8 * 1024 * 1024
      if (!Number.isInteger(length) || length <= 0) return sendJson(res, 411, { error: msg`缺少文件` })
      if (length > most) return sendJson(res, 413, { error: msg`文件太大（最多 500MB）` })
      clearTimeout(packUpload?.timer)
      packUpload = null
      // Into one buffer of the size said: never the file twice in memory.
      const buffer = Buffer.allocUnsafe(length)
      let filled = 0
      for await (const chunk of req) {
        if (filled + chunk.length > length) return sendJson(res, 400, { error: msg`文件和说好的大小不一样` })
        chunk.copy(buffer, filled)
        filled += chunk.length
      }
      if (filled !== length) return sendJson(res, 400, { error: msg`文件没有传完` })
      // This app's own pack, a CharX, or anything else (card-bundle.mjs): what it is says what comes back.
      const zip = openZip(buffer)
      if (zip.has(BACKUP_MANIFEST)) return sendJson(res, 400, { error: msg`这是 CicaTavern 的备份，没有导入：到 设置 → 更多 → 备份与换设备 → 从备份导入` })
      const kind = zip.has(PACK_MANIFEST) ? 'cica' : await zipKind(zip)
      const token = randomBytes(12).toString('hex')
      const keep = pack => {
        packUpload = keepFor({ token, pack }, () => {
          if (packUpload?.token === token) packUpload = null
        })
      }
      const cards = await cardRows()
      const previousOf = card => {
        const previous = previousVersion(cards, card)
        return previous ? { id: previous.id, name: previous.name } : null
      }
      if (kind === 'bundle') {
        const survey = await surveyBundle(zip)
        for (const item of survey.cards) {
          try {
            item.previous = previousOf(readCardUpload({}, { filename: item.path.split('/').pop(), buffer: await zip.file(item.path, MAX_PACK) }).card)
          } catch {
            item.previous = null
          }
        }
        keep({ kind, zip, survey })
        return sendJson(res, 200, { pack: token, kind, survey })
      }
      const pack = kind === 'cica' ? { kind, ...(await cardPacks.read(buffer)) } : { kind, zip, charx: await readCharx(zip, writeCardPng) }
      if (kind === 'charx') pack.card = pack.charx.card
      const { card } = readCardUpload({}, pack.card)
      keep(pack)
      const brings = kind === 'charx' ? { faces: Object.keys(pack.charx.faces).length, scenes: pack.charx.backgrounds.length, left: pack.charx.left } : null
      const previous = previousOf(card)
      const replaces = []
      if (previous && kind === 'cica') {
        const parts = cleanParts(pack.manifest.parts)
        if (parts.includes('files') && (await cardFiles.list(previous.id)).length) replaces.push('files')
        const images = pack.manifest.images
        if (parts.includes('images') && images && typeof images === 'object' && !Array.isArray(images) && Object.keys(await cardImages.list(previous.id)).length) replaces.push('images')
      }
      return sendJson(res, 200, { pack: token, kind, name: card.name, previous, parts: pack.manifest?.parts ?? [], replaces, ...(brings ? { brings } : {}) })
    }

    // 从文件装 mod (plans/35 第三节 1): a .cicamod sent as it is, put on the card it names (workshop/index.mjs
    // installModFile). ?name= the file's name (the try-out's id when mod.json names none); ?choice= and ?confirmMore=1
    // answer what it asked the time before (the card changed here, its code able to do more).
    if (req.method === 'POST' && url.pathname === '/api/workshop/mods/file') {
      if (req.headers['x-agent-tavern'] !== '1') {
        res.logFailures = false
        return sendJson(res, 403, { error: msg`缺少请求头` })
      }
      const length = Number(req.headers['content-length'])
      if (!Number.isInteger(length) || length <= 0) return sendJson(res, 411, { error: msg`缺少文件` })
      if (length > MAX_PACK + 8 * 1024 * 1024) return sendJson(res, 413, { error: msg`文件太大（最多 500MB）` })
      const buffer = Buffer.allocUnsafe(length)
      let filled = 0
      for await (const chunk of req) {
        if (filled + chunk.length > length) return sendJson(res, 400, { error: msg`文件和说好的大小不一样` })
        chunk.copy(buffer, filled)
        filled += chunk.length
      }
      if (filled !== length) return sendJson(res, 400, { error: msg`文件没有传完` })
      const choice = ['overwrite', 'new'].includes(url.searchParams.get('choice')) ? url.searchParams.get('choice') : null
      const done = await workshop.installModFile(buffer, String(url.searchParams.get('name') ?? '').slice(0, 200), { choice, confirmMore: url.searchParams.get('confirmMore') === '1' })
      return sendJson(res, 200, done)
    }

    // 备份与换设备's zip, written as it goes out: never whole in memory, nor on disk.
    const backupFile = /^\/api\/backup\/exports\/([0-9a-f]{24})$/.exec(url.pathname)
    if (req.method === 'GET' && backupFile) {
      if (backupExport?.token !== backupFile[1] || Date.now() - backupExport.at > TEXT_EXPORT_KEPT_MS) return sendJson(res, 404, { error: msg`导出的文件已经过期，请重新导出` })
      const stop = new AbortController()
      res.on('close', () => stop.abort())
      const made = backupExport
      made.state = 'running'
      // Its state can be asked for as long as it is being written, and a while after.
      clearTimeout(made.timer)
      const ended = (state, error = '') => {
        Object.assign(made, { state, error })
        if (backupExport === made) made.timer = keepFor({}, () => { if (backupExport === made) backupExport = null }).timer
      }
      // With the first bytes: what stops it before them is said as an error, not as half a file.
      const begin = () => res.headersSent || res.writeHead(200, { 'content-type': 'application/zip', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="${backupName()}"` })
      const write = buffer => (begin(), res.destroyed ? Promise.reject(Object.assign(new Error('closed'), { code: 'ABORTED' })) : res.write(buffer) ? undefined : new Promise(resolve => res.once('drain', resolve).once('close', resolve)))
      try {
        await backup.exportTo(made.include, write, { signal: stop.signal, passphrase: made.passphrase, expected: made.expected })
        ended('done')
        return res.end()
      } catch (error) {
        // Half a zip is no zip: the download fails rather than saving it.
        if (error.code !== 'ABORTED') diagnostics.record({ source: 'process', what: msg`导出备份`, message: error.message }).catch(() => {})
        ended('failed', error.code === 'ABORTED' ? '' : error.message)
        return res.headersSent || res.destroyed ? res.destroy() : sendJson(res, error.status ?? 500, { error: error.message })
      }
    }

    const packFile = /^\/api\/card-packs\/([0-9a-f]{24})$/.exec(url.pathname)
    if (req.method === 'GET' && packFile) {
      if (packExport?.token !== packFile[1] || Date.now() - packExport.at > TEXT_EXPORT_KEPT_MS) return sendJson(res, 404, { error: msg`导出的文件已经过期，请重新导出` })
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': packExport.size, 'cache-control': 'no-store', 'content-disposition': 'attachment' })
      for (const part of packExport.parts) {
        if (res.destroyed) return
        // Sprite packs can have many large layers. Forget the other listener after each drain.
        if (!res.write(part)) await new Promise(resolve => {
          const done = () => {
            res.off('drain', done)
            res.off('close', done)
            resolve()
          }
          res.once('drain', done).once('close', done)
        })
      }
      return res.end()
    }

    const pictureExport = /^\/api\/gallery\/exports\/([0-9a-f]{24})$/.exec(url.pathname)
    if (req.method === 'GET' && pictureExport) {
      if (galleryExport?.token !== pictureExport[1] || Date.now() - galleryExport.at > TEXT_EXPORT_KEPT_MS) return sendJson(res, 404, { error: msg`导出的文件已经过期，请重新导出` })
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': galleryExport.size, 'cache-control': 'no-store', 'content-disposition': 'attachment' })
      // Piece by piece, each waiting for the one before to drain: never the whole zip a second time in memory.
      const { parts } = galleryExport
      for (const part of parts) {
        if (res.destroyed) return
        if (!res.write(part)) await new Promise(resolve => res.once('drain', resolve).once('close', resolve))
      }
      return res.end()
    }

    const textExport = /^\/api\/text-exports\/([\w-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && textExport) {
      const file = textExports.get(textExport[1])
      if (!file || Date.now() - file.at > TEXT_EXPORT_KEPT_MS) return sendJson(res, 404, { error: msg`导出的文件已经过期，请重新导出` })
      const data = Buffer.from(file.text, 'utf8')
      res.writeHead(200, { 'content-type': `${file.type}; charset=utf-8`, 'content-length': data.length, 'cache-control': 'no-store', 'content-disposition': 'attachment' })
      return res.end(data)
    }

    const packaged = /^\/api\/chats\/([\w-]+)\/package$/.exec(url.pathname)
    if (req.method === 'GET' && packaged) {
      const chat = await store.getChat(packaged[1])
      const data = await chatPackage(store, chat.id, chat)
      const name = `${chat.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || chat.id}.tavernchat`
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': data.length, 'content-disposition': `attachment; filename="chat.tavernchat"; filename*=UTF-8''${encodeURIComponent(name)}` })
      return res.end(data)
    }

    const libraryPicture = /^\/api\/prompts\/([\w-]+)\/image$/.exec(url.pathname)
    if (req.method === 'GET' && libraryPicture) {
      const data = await prompts.image(libraryPicture[1]).catch(() => null)
      if (!data) return sendJson(res, 404, { error: msg`图片不存在` })
      const type = data[0] === 0xff ? 'image/jpeg' : data.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : 'image/png'
      res.writeHead(200, { 'content-type': type, 'cache-control': 'max-age=3600' })
      return res.end(data)
    }

    const picture = /^\/api\/media\/([\w-]+)\/([\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && picture) {
      const data = await media.readImage(picture[1], picture[2]).catch(() => null)
      if (!data) return sendJson(res, 404, { error: msg`图片不存在` })
      const type = /\.jpe?g$/.test(picture[2]) ? 'image/jpeg' : picture[2].endsWith('.webp') ? 'image/webp' : 'image/png'
      res.writeHead(200, { 'content-type': type, 'cache-control': 'max-age=86400' })
      return res.end(data)
    }

    // An agent the player lent a theme to (theme-link.mjs): from this computer, with the link's token, never a web page (a
    // browser says where a request comes from). It reaches the draft and nothing else by this path.
    const themeAgent = /^\/api\/theme-agent(\/.*)?$/.exec(url.pathname)
    if (themeAgent) {
      res.logFailures = false
      if (!isLoopback(req.socket.remoteAddress) || req.headers.origin || req.headers['sec-fetch-site']) return sendJson(res, 403, { error: msg`只能由这台电脑上的 agent 连接` })
      if (!themeLink.knows(/^Bearer ([\w-]+)$/.exec(String(req.headers.authorization ?? ''))?.[1] ?? '')) return sendJson(res, 401, { error: msg`口令不对，或者玩家已经断开了连接` })
      const answer = await themeLink.answer(req.method, (themeAgent[1] ?? '').replace(/\/$/, ''), url.searchParams, () => readBytes(req, THEME_BODY))
      if (answer.json) return sendJson(res, 200, answer.json)
      const [type, data] = answer.jpeg ? ['image/jpeg', answer.jpeg] : ['text/markdown; charset=utf-8', answer.text]
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' })
      return res.end(data)
    }

    if (req.method !== 'GET' && req.headers['x-agent-tavern'] !== '1') {
      // Not the page's own request (another site's form): not an error of the app's.
      res.logFailures = false
      return sendJson(res, 403, { error: msg`缺少请求头` })
    }
    // A GET the browser says came from somewhere else (another site, another port on this machine, a card's frame with
    // an origin of its own): what is asked here can fetch from the web, start a program or write a file (the workshop's
    // pictures and its backend, the subscription's status, a card's scripts…), so only the page's own (第五次复核 S2).
    // The files a card's frames load by address (avatar, sprites, scenes…) are served before this. A browser that does
    // not say where a request came from is let through as before: an older WebView, and any browser on a plain http
    // address that is not this machine (a phone on the LAN, 手机访问): it sends the header only to secure origins. There
    // the session cookie's SameSite holds instead (第六次复核 T5).
    const site = req.headers['sec-fetch-site']
    if (req.method === 'GET' && url.pathname.startsWith('/api/') && site && site !== 'same-origin' && site !== 'none') {
      res.logFailures = false
      return sendJson(res, 403, { error: msg`缺少请求头` })
    }

    if (desktop && req.method === 'GET' && url.pathname === '/api/boot') {
      if (!isLoopback(req.socket.remoteAddress)) return sendJson(res, 403, { code: 'LOCAL_ONLY' })
      return sendJson(res, 200, await desktop.status())
    }
    if (desktop?.prepare && onShutdown && req.method === 'POST' && url.pathname === '/api/boot/restart') {
      if (!isLoopback(req.socket.remoteAddress) || site !== 'same-origin') return sendJson(res, 403, { code: 'LOCAL_ONLY' })
      const body = await readBody(req, 256)
      if (body?.instance !== instance) return sendJson(res, 409, { code: 'CHANGED' })
      if (preparing || restartBusy()) return sendJson(res, 409, { code: 'BUSY' })
      preparing = true
      let decide
      try {
        decide = await desktop.prepare()
        if (res.destroyed || restartBusy()) {
          decide(false)
          return sendJson(res, 409, { code: 'BUSY' })
        }
        leaving = true
        await decide(true)
      } catch {
        leaving = false
        return sendJson(res, 503, { code: 'PREPARE_FAILED' })
      } finally {
        if (!leaving) preparing = false
      }
      sendJson(res, 202, { ok: true })
      // The replacement waits ten seconds for this process to go (server/boot.mjs): a stop that hangs must not hold it.
      let late
      const stopped = await Promise.race([
        sync.stop().then(() => true, () => true),
        new Promise(resolve => { late = setTimeout(resolve, RESTART_STOP_MS, false) }),
      ])
      clearTimeout(late)
      if (!stopped) {
        console.warn('restart: sync.stop() did not return in ' + RESTART_STOP_MS + ' ms, exiting anyway')
        diagnostics.note({ level: 'warn', what: msg`重启后台`, detail: msg`多端同步没能在 ${RESTART_STOP_MS / 1000} 秒内停下，后台照常重启` }).catch(() => {})
      }
      setTimeout(onShutdown, 150)
      return
    }

    // A backup to import, sent as it is and written to a file as it comes (gigabytes: never in memory). → what it
    // holds, by kind, and the token to import it by (POST /api/backup/import).
    if (req.method === 'POST' && url.pathname === '/api/backup/upload') {
      if (backup.status().state === 'running') return sendJson(res, 409, { error: msg`正在导入上一个备份，等它完成` })
      await dropBackupUpload()
      const token = randomBytes(12).toString('hex')
      const file = path.join(backupUploads, `${token}.zip`)
      await mkdir(backupUploads, { recursive: true })
      try {
        await pipeline(req, createWriteStream(file))
      } catch {
        await rm(file, { force: true }).catch(() => {})
        return sendJson(res, 400, { error: msg`文件没有传完` })
      }
      const length = Number(req.headers['content-length'])
      if (Number.isInteger(length) && length !== (await stat(file)).size) {
        await rm(file, { force: true }).catch(() => {})
        return sendJson(res, 400, { error: msg`文件没有传完` })
      }
      let found
      try {
        found = await backup.inspect(file)
      } catch (error) {
        await rm(file, { force: true }).catch(() => {})
        const why = error.code === 'NOT_BACKUP' ? msg`这不是 CicaTavern 的备份包（设置 → 更多 → 备份与换设备 导出的 zip）`
          : error.code === 'NEWER' ? msg`这个备份是更新版本的 CicaTavern 导出的，先更新这边的 CicaTavern`
            : msg`读不了这个压缩包：${error.message}`
        return sendJson(res, 400, { error: why })
      }
      holdBackupUpload({ token, file })
      return sendJson(res, 200, { upload: token, ...found })
    }

    const packagePicture = /^\/api\/chats\/([\w-]+)\/media\/([\w.-]+)$/.exec(url.pathname)
    if (req.method === 'PUT' && packagePicture) {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > MAX_BODY) throw httpError(413, msg`图片太大`)
        chunks.push(chunk)
      }
      return sendJson(res, 200, await savePackagePicture(store, packagePicture[1], packagePicture[2], Buffer.concat(chunks)))
    }

    // Slow media calls: closing the request (stop, page left) cancels the upstream work.
    const cancelOnClose = () => {
      const controller = new AbortController()
      res.on('close', () => {
        if (res.writableFinished) return
        // Stopped by the page: what the cancelled work throws is no error (499, kept out of the log).
        res.cancelled = true
        controller.abort()
      })
      return controller.signal
    }
    // Voices, and pictures drawn: given up when the request closes (routes/drawing.mjs).
    const drawingSaid = await drawing(req, url, cancelOnClose, res)
    if (drawingSaid !== NOT_HERE) return drawingSaid

    // 直连对话's tools (tools/index.mjs). Folders are added, and the switch turned on, only from this computer: a phone
    // with the access token must not be able to open this computer's disk.
    const toolRoute = /^\/api\/(?:tools(?:\/(browse|known\/[\w-]+))?|chats\/([\w-]+)\/tools(?:\/(answer|undo))?)$/.exec(url.pathname)
    if (toolRoute) {
      const local = isLoopback(req.socket.remoteAddress)
      const [, part, chatId, action] = toolRoute
      const body = req.method === 'GET' ? {} : await readBody(req)
      const directChat = async () => {
        const chat = await store.getChat(chatId)
        if (chat.cardId !== DIRECT_CARD) throw httpError(400, msg`只有直连对话能用文件工具`)
        return chat
      }
      const view = async () => sendJson(res, 200, await tools.view(chatId ?? '', { local }))
      if (chatId) {
        await directChat()
        if (req.method === 'GET' && !action) return view()
        if (req.method === 'PUT' && !action) {
          const had = (await tools.foldersOf(chatId)).length > 0
          await tools.setFolders(chatId, body.folders, { local })
          // A search goes to the provider, past anything asked here: off when the chat gets its first folder (turned on again by hand).
          let chat = null
          if (!had && (await tools.foldersOf(chatId)).length) {
            chat = await store.withChat(chatId, async () => {
              const fresh = await store.getChat(chatId)
              if (!fresh.webSearch) return null
              fresh.webSearch = false
              return store.saveChat(fresh)
            })
          }
          return sendJson(res, 200, { ...(await tools.view(chatId, { local })), ...(chat ? { searchOff: true } : {}) })
        }
        if (req.method === 'POST' && action === 'answer') {
          await tools.answer(chatId, body.id, body)
          return view()
        }
        if (req.method === 'POST' && action === 'undo') {
          if (engine.isRunning(chatId)) throw httpError(409, msg`正在生成，先停止`)
          const run = String(body.run ?? '')
          // A chat copied or brought in names runs that are not its own.
          const found = await tools.runView(run)
          if (!found || found.chatId !== chatId) throw httpError(404, msg`这一轮改动的旧版已经不在了（只留 30 天）`)
          const result = await tools.undo(run, { force: body.force === true })
          let chat = null
          if (!result.changed.length && !result.failed.length) {
            chat = await store.withChat(chatId, async () => {
              const fresh = await store.getChat(chatId)
              const node = Object.values(fresh.nodes).find(item => item.fileRun === run)
              if (!node) return null
              node.fileUndone = true
              return store.saveChat(fresh)
            })
          }
          return sendChatAnswer(viewMode(req), res, { ...result, tools: await tools.view(chatId, { local }), ...(chat ? { chat: { ...chatView(chat), running: false } } : {}) })
        }
      } else {
        if (req.method === 'GET' && !part) return view()
        if (req.method === 'PUT' && !part) {
          await tools.setOn(body.on === true, { local })
          return view()
        }
        if (req.method === 'GET' && part === 'browse') return sendJson(res, 200, await tools.browse(url.searchParams.get('path'), { local }))
        if (req.method === 'DELETE' && part?.startsWith('known/')) {
          await tools.forget(part.slice('known/'.length))
          return view()
        }
      }
      return sendJson(res, 404, { error: msg`没有这个接口` })
    }

    // 只导出文件 (发布到工坊): the 投稿 file made last, fetched once, for ten minutes.
    if (req.method === 'GET' && url.pathname.startsWith('/api/workshop/exports/')) {
      const token = url.pathname.slice('/api/workshop/exports/'.length)
      if (!submissionExport || submissionExport.token !== token || Date.now() - submissionExport.at > 10 * 60 * 1000) return sendJson(res, 410, { error: msg`导出的文件已经过期，再导出一次` })
      const { data, name } = submissionExport
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': data.length, 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}` })
      return res.end(data)
    }

    // 头像: kept here, fetched once by the server (the page never loads one from the backend's address). A reported one, for
    // the admins to look at: not kept.
    const avatarPath = req.method === 'GET' ? /^\/api\/workshop\/(moderation\/)?avatars?\/([a-f0-9]{64})$/.exec(url.pathname) : null
    if (avatarPath) {
      const reported = Boolean(avatarPath[1])
      const { bytes, type } = reported ? await workshopBackend.moderationAvatar(avatarPath[2]) : await avatars.get(avatarPath[2])
      const kind = avatarKind(Buffer.from(bytes))
      if (!kind || (reported && url.pathname.includes('/avatar/'))) throw httpError(404, msg`没有这个头像`)
      res.writeHead(200, { 'content-type': kind === 'webp' ? 'image/webp' : 'image/png', 'cache-control': reported ? 'no-store' : 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline' })
      return res.end(Buffer.from(bytes))
    }

    // 工坊's pictures, fetched by the server and kept (the page never connects out).
    if (req.method === 'GET' && url.pathname === '/api/workshop/picture') {
      const { type, bytes } = await workshop.picture(String(url.searchParams.get('source') ?? ''), String(url.searchParams.get('path') ?? ''))
      res.writeHead(200, { 'content-type': type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' })
      return res.end(bytes)
    }

    // 设置 → 更多 → 更新: any page may check; downloading, switching versions and
    // deleting old folders only from this computer, like 退出应用并停止后台服务.
    if (contentUpdates && url.pathname === '/content-recovery' && req.method === 'GET') {
      if (!isLoopback(req.socket.remoteAddress)) return sendJson(res, 403, { code: 'LOCAL_ONLY' })
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': `default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; ${NO_FRAMES}` })
      return res.end(await readFile(path.join(WEB_ROOT, 'content-recovery.html')))
    }
    if (contentUpdates && url.pathname === '/api/content-update') {
      const local = isLoopback(req.socket.remoteAddress)
      if (req.method === 'GET') {
        if (!content) return sendJson(res, 200, { error: contentError })
        const snapshot = content.snapshot()
        if (!local) delete snapshot.bootId
        return sendJson(res, 200, { snapshot, ...(local ? { status: content.status() } : {}) })
      }
      if (!local || (site && site !== 'same-origin') || req.headers.origin === 'null') return sendJson(res, 403, { code: 'LOCAL_ONLY' })
      if (req.method !== 'POST' || !content) return sendJson(res, 409, { error: contentError })
      const body = await readBody(req, 512)
      try {
        return sendJson(res, 200, await content.run(body.action, body))
      } catch (error) {
        return sendJson(res, 409, { error: error.message })
      }
    }
    if (url.pathname === '/api/update' || url.pathname.startsWith('/api/update/')) {
      const local = isLoopback(req.socket.remoteAddress)
      const action = url.pathname.slice('/api/update'.length) || '/'
      const body = req.method === 'GET' ? {} : await readBody(req)
      const view = result => sendJson(res, 200, { ...result, local })
      // The daily check by itself waits for the 隐私与网络 notice; 检查更新 is the user asking.
      if (req.method === 'GET' && action === '/') return view(await (url.searchParams.get('auto') === '1' && (await allowed()) ? updater.check() : updater.status()))
      if (req.method === 'POST' && action === '/check') return view(await updater.check({ force: true }))
      if (req.method === 'PUT' && action === '/settings') {
        // Deleting old folders after an update is this computer's choice, like deleting them by hand.
        if (body.cleanOld !== undefined && !local) return sendJson(res, 403, { error: msg`只能在这台电脑上更新` })
        return view(await updater.settings({ autoCheck: body.autoCheck, cleanOld: body.cleanOld }))
      }
      if (req.method === 'POST' && action === '/ack') return view(await updater.acknowledge())
      if (req.method === 'POST' && action === '/skip') return view(await updater.skip(body.version))
      const own = { 'GET /installs': () => updater.installs(), 'POST /folder': () => updater.chooseFolder(), 'POST /download': () => updater.download({ source: body.source, base: body.base }), 'POST /cancel': () => updater.cancel(), 'POST /apply': () => updater.apply(), 'POST /rollback': () => updater.rollback(), 'POST /remove': () => updater.remove(body.path), 'POST /clean': () => updater.clean() }[`${req.method} ${action}`]
      if (!own) return sendJson(res, 404, { error: msg`没有这个接口` })
      if (!local) return sendJson(res, 403, { error: msg`只能在这台电脑上更新` })
      return view(await own())
    }

    // 设置 → 更多 →「桌面快捷方式」: CicaTavern.exe makes it itself (IShellLink), only for this computer.
    if (req.method === 'POST' && url.pathname === '/api/shortcut') {
      if (!isLoopback(req.socket.remoteAddress)) return sendJson(res, 403, { error: msg`只能在这台电脑上创建快捷方式` })
      if (!hasLauncher()) return sendJson(res, 404, { error: msg`没有 CicaTavern.exe` })
      const body = await readBody(req)
      try {
        // Through the fixed CicaTavern folder when there is one (update/install.mjs): an update never leaves it behind.
        const fixed = fixedFor(path.dirname(LAUNCHER))
        const exe = fixed && existsSync(path.join(fixed, 'CicaTavern.exe')) ? path.join(fixed, 'CicaTavern.exe') : LAUNCHER
        return sendJson(res, 200, { file: await createShortcut(exe, { startMenu: body.startMenu === true }) })
      } catch (error) {
        return sendJson(res, 500, { error: msg`快捷方式没建成：${error.message}` })
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/shutdown') {
      if (!onShutdown) return sendJson(res, 404, { error: msg`这个服务不能从页面停止` })
      if (!isLoopback(req.socket.remoteAddress)) return sendJson(res, 403, { error: msg`只能在这台电脑上停止服务` })
      sendJson(res, 200, { ok: true })
      setTimeout(onShutdown, 150)
      return
    }

    // A model call a card's frame makes (generate / generateRaw; the page asked the player first),
    // streamed as server-sent events: { type: 'delta', text }, then { type: 'done', text } or { type: 'error' }.
    const framed = /^\/api\/chats\/([\w-]+)\/frame-generate$/.exec(url.pathname)
    if (req.method === 'POST' && framed) {
      const body = await readBody(req)
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
      const send = event => {
        if (!res.destroyed) res.write(`data: ${JSON.stringify(event)}\n\n`)
      }
      // The page stopped it (the notice clicked) or went: the model call stops too. Heard on the answer, as
      // cancelOnClose does: the request has been read to its end by now, so its own 'close' is long past.
      const signal = cancelOnClose()
      try {
        // CicaTavern.model.generate: its answer says more than the words.
        if (body.ask && typeof body.ask === 'object') {
          const plugin = typeof body.plugin === 'string' ? await apiPlugin(body.plugin, 'model') : null
          const { prompt, system, context, model, maxTokens } = body.ask
          const answer = await engine.hostGenerate(framed[1], { queue:body.queue === true, waitingFor:body.waitingFor, prompt, system, context, model, maxTokens, plugin: plugin?.id ?? null, again: body.again === true }, signal, delta => send({ type: 'delta', text: delta }))
          send({ type: 'done', ...answer })
          return res.end()
        }
        const text = await engine.frameGenerate(framed[1], { plugin: typeof body.plugin === 'string' ? body.plugin : null, raw: body.raw === true, config: body.config ?? {} }, signal, delta => send({ type: 'delta', text: delta }))
        send({ type: 'done', text })
      } catch (error) {
        send({ type: 'error', status: error.status ?? 500, message: localize(error.message), ...(error.apiCode ? { code: error.apiCode } : {}) })
      }
      return res.end()
    }

    // A card frame's own API call that failed in the browser, made from here (server/relay.mjs; the page
    // asked the player first): the API's answer as it comes. Given up when the page goes.
    if (req.method === 'POST' && url.pathname === '/api/frame-fetch') {
      const body = await readBody(req)
      const controller = new AbortController()
      res.on('close', () => {
        if (!res.writableEnded) controller.abort()
      })
      return relayRequest(body, res, { proxy: isolation.proxy, ownPort: access.port, signal: controller.signal }).catch(error => {
        // An address on this computer or the local network, or one that cannot be checked, not allowed as such yet:
        // the page asks the player and tries again, so it is not an error for the log.
        if (!error.local) throw error
        res.writeHead(403, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ error: localize(error.message), local: true, ...(error.unverified ? { unverified: true } : {}) }))
      })
    }

    // What the agent did to the theme lent to it, held until there is something (theme-maker.js asks again and again).
    const linkNext = /^\/api\/theme-link\/(\w+)\/next$/.exec(url.pathname)
    if (req.method === 'GET' && linkNext) {
      return sendJson(res, 200, await themeLink.next(linkNext[1], Number(url.searchParams.get('after')) || 0, new Promise(resolve => { res.once('close', resolve) })))
    }

    const turn = /^\/api\/chats\/([\w-]+)\/(turn|regenerate|continue)$/.exec(url.pathname)
    if (req.method === 'POST' && turn) {
      const body = await readBody(req)
      const args = turn[2] === 'turn'
        ? { parentId: String(body.parentId), preparation: body.preparation, input: body.input, ...(typeof body.resends === 'string' ? { resends: body.resends, without: Array.isArray(body.without) ? body.without.map(String) : [] } : {}), marks: turnMarks(body.marks), game: body.game ?? null, sim: body.sim ?? null, files: body.files, pictures: body.pictures, by: await turnWriters(body.by) }
        : turn[2] === 'continue' ? { continueId: String(body.nodeId) } : { userNodeId: String(body.userNodeId) }
      return streamTurn(res, turn[1], args, { shared: viewMode(req), pageScripts: body.pageScripts === true, compactor: typeof body.compactor === 'string' ? body.compactor : '', replyTicket: body.replyTicket })
    }

    for (const [method, pattern, handler] of routes) {
      if (req.method !== method) continue
      const match = pattern.exec(url.pathname)
      if (!match) continue
      const body = method === 'GET' ? {} : await readBody(req, UPLOADS.test(url.pathname) ? MAX_UPLOAD : MAX_BODY)
      const value = await handler(match.slice(1), body, url, { local: isLoopback(req.socket.remoteAddress) })
      // A chat view's states each once, for a page that puts them back (web/shared/vars.js unshareStates).
      return sendChatAnswer(viewMode(req), res, value)
    }
    res.logFailures = false
    sendJson(res, 404, { error: msg`没有这个接口` })
  }

  return {
    store,
    // 改动和回收站 (changes.mjs).
    changes,
    engine,
    diagnostics,
    isolation,
    subscription,
    features,
    network,
    sync,
    updater,
    closeContent,
    bound,
    // The workshop (tests reach what no route does, e.g. clearCache).
    workshop,
    // The plugins (tests hold one as the workshop does: hold, lock).
    plugins,
    // Their background tasks (tests: the sandboxes, whether one is running).
    background,
    /** @param host - the address to bind instead of the mode's own (tests keep a LAN-mode server on loopback). */
    async listen({ port = 8791, listen, host: bindHost } = {}) {
      await store.init()
      await recoverChatRestores(store)
      await changes.recover().catch(error => diagnostics.record({ source: 'process', what: msg`改动和回收站`, message: error.message, stack: error.stack }).catch(() => {}))
      await extensions?.settle().catch(error => diagnostics.record({ source: 'process', what: msg`整理扩展`, message: error.message }).catch(() => {}))
      await store.getCard(DIRECT_CARD).catch(() => store.saveCard(directCard()))
      await backfillEntryPositions(store)
      if (subscription) await subscription.prepareStorage()
      await initTemplates()
      const settings = await store.getSettings()
      await network.apply(settings.proxy)
      await addons?.start().catch(error => diagnostics.record({ source: 'process', what: msg`启动附加包`, message: error.message, stack: error.stack }).catch(() => {}))
      if (listen === 'lan' || listen === 'local') listenArg = listen
      const wanted = listen === 'lan' || listen === 'local' ? listen : settings.listen === 'lan' ? 'lan' : 'local'
      const mode = features.lan ? wanted : 'local'
      const host = bindHost ?? (mode === 'lan' ? '0.0.0.0' : '127.0.0.1')
      access = { mode, port, host }
      await startContent()
      const server = createServer((req, res) => {
        holdFailures(req, res)
        res.setHeader('content-security-policy', NO_FRAMES)
        handle(req, res)
          .catch(error => {
            if (res.headersSent) return res.end()
            if (res.cancelled) return sendJson(res, 499, { error: error.message })
            // Not an answer a route chose (httpError): where in this app it went wrong.
            if (!error.status) res.errorStack = error.stack
            if (error.detail) res.errorDetail = error.detail
            // ChatGPT 会员's switch for this is off (plan.mjs): as the player set it, so no error for the log.
            const notAllowed = error.code === 'chatgpt_not_allowed'
            // So is an ability of a plugin's the player turned off (holdTo), and a question for the player: which of two
            // texts to keep; and a passphrase typed wrong.
            if (notAllowed || error.apiCode === 'not-allowed' || error.apiCode === 'passphrase' || error.conflicts) res.logFailures = false
            sendJson(res, error.status ?? 500, { error: error.message, ...(error.syncFailure ? { syncFailure: error.syncFailure } : {}), ...(error.contextFull ? { contextFull: true } : {}), ...(error.replaces ? { replaces: error.replaces } : {}), ...(error.needsChoice ? { needsChoice: true, ...(error.modsOnly ? { modsOnly: true } : {}) } : {}), ...(error.needsConfirm ? { needsConfirm: true, more: error.more } : {}), ...(error.blocks ? { blocks: error.blocks } : {}), ...(error.needsAdult ? { needsAdult: true } : {}), ...(error.needsAbyss ? { needsAbyss: true } : {}), ...(error.cancelled ? { cancelled: true } : {}), ...(error.withdrawn ? { withdrawn: error.withdrawn } : {}), ...(error.storageCode ?? error.apiCode ? { code: error.storageCode ?? error.apiCode } : {}), ...(error.conflicts ? { conflicts: error.conflicts } : {}), ...(error.memoryConflict ? { code: 'memory-conflict' } : {}), ...(notAllowed ? { code: error.code } : {}) })
          })
          // Answering the error failed too: that request goes, the server stays.
          .catch(() => res.destroy())
      })
      // Node's default gives a request five minutes to arrive whole: a backup of gigabytes sent from a phone over
      // WiFi (备份与换设备) takes longer. Headers still have to come within their own limit.
      server.requestTimeout = 2 * 60 * 60 * 1000
      const unfinished = await turnKeep.left()
      let recovering = null
      await new Promise((resolve, reject) => {
        const failed = error => {
          closeContent()?.catch(() => {})
          reject(error)
        }
        server.once('error', failed)
        // On iOS relisten.mjs can drop and recreate the socket while keeping the
        // same process. The native runtime, not the socket, owns the snapshot.
        if (content && features.edition !== 'ios') server.once('close', () => closeContent()?.catch(() => {}))
        server.listen(port, host, () => {
          server.off('error', failed)
          // Only once the port is this process's own: a second start of a running app must not take its turn. No request
          // is answered before those chats count as being written.
          recovering = engine.recoverTurns(unfinished).then(async titles => {
            for (const title of titles) await diagnostics.note({ level: 'warn', what: msg`写到一半的回复`, detail: msg`应用上次关掉时，「${title}」有一条回复写到一半，写好的部分已经放回对话里` }).catch(() => {})
          })
          resolve()
        })
      })
      access.port = server.address().port
      // Done before the first page as a rule. A card's script that hangs, or asks a model, does not hold up the start.
      let slow
      await Promise.race([recovering, new Promise(resolve => { slow = setTimeout(resolve, 3000) })])
      clearTimeout(slow)
      await sync.start(access.port)
      server.on('close', () => sync.stop().catch(() => {}))
      // On iOS the socket comes and goes while the app stays.
      if (features.edition !== 'ios') server.on('close', () => background.close())
      server.on('close', () => {
        for (const backend of localBackends) if (backend !== chatgpt?.plan) backend.close?.()
        addons?.close()
      })
      if (chatgpt) {
        server.on('close', () => {
          chatgpt.login.close()
          chatgpt.plan.close()
        })
      }
      // Where a run begins, in the operations log: what came after happened in this version and mode.
      diagnostics.note({ what: msg`后台服务启动`, detail: `${VERSION} · ${features.edition} · ${mode === 'lan' ? msg`手机访问开` : msg`只限本机`}` }).catch(() => {})
      // Every card read once now, in the background, so the page's first card list does not wait for it (store.mjs
      // listCardSummaries keeps them; user 2026-12-17: 新开 8791 加载列表有点慢).
      store.listCardSummaries(cardSummary).catch(() => {})
      changes.prune().catch(() => {})
      // Covers a launch whose window never connects.
      armIdle()
      return server
    },
  }
}
