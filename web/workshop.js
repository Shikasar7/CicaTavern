// 工坊 (plans/19, M1): browse, search and install cards and content packs from the signed source, and
// update, roll back or remove what came from it. Everything is read and fetched by the server
// (/api/workshop…, server/workshop/); the page never connects out, and its pictures come from the
// server too. The first time, a page says which hosts the workshop connects to; nothing connects
// before the player says yes.
// What a source says is drawn as text, never as HTML.
import { locale, t } from '/i18n.js'
import { DIRECT_CARD } from '/shared/basic.js'
import { pluginRunnable } from '/shared/plugin-state.js'
import { compareVersions } from '/shared/whatsnew.js'
import { fileKind, kindNames, notHere } from '/shared/file-kind.js'
import { ABILITIES, abilityWords, wordsOf } from '/shared/abilities.js'
import { DISCORD } from '/shared/manual.js'
import { authorName, avatarEl, initCommunity, when } from '/workshop-community.js'
import { initProposals } from '/workshop-proposals.js'
import { initDownloads } from '/workshop-downloads.js'
import { BINNED, initUninstall } from '/workshop-uninstall.js'
import { badgeWords, initBadges, isBadge } from '/workshop-badges.js'

const MB = 1024 * 1024
const size = bytes => (bytes >= MB ? `${(bytes / MB).toFixed(bytes >= 10 * MB ? 0 : 1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)
const day = iso => (iso ? new Date(iso).toLocaleDateString(locale) : '')
const num = n => Number(n ?? 0).toLocaleString(locale)
/** An official item's daily numbers, both even at 0 (a third-party one has none: nothing said). */
const countWords = counts => (counts ? [t`装了 ${num(counts.installs)} 次`, `♥ ${num(counts.likes)}`] : [])

// 作者短名 (the backend's rule, cicatavern-workshop-backend src/profile.js): 2–32 of a–z 0–9 and -, not starting with -,
// and not one of its reserved names. Checked here so the player is told which part is wrong; the backend still decides.
const RESERVED_HANDLES = new Set(['admin', 'administrator', 'official', 'cicatavern', 'moderator', 'mod', 'owner', 'root', 'system', 'support', 'staff', 'api', 'www', 'anonymous', 'null', 'undefined', 'workshop', 'review'])
/** What was typed, as it would be sent: no spaces around, lower case, no leading @. */
export const handleOf = text => String(text ?? '').trim().toLowerCase().replace(/^@/, '')
/** null when the backend would take it (unless taken), else what is wrong, in words. */
export function handleProblem(handle) {
  if (!handle) return t`先填一个作者短名。`
  const bad = [...new Set(handle.replace(/[a-z0-9-]/g, ''))]
  if (bad.length) return t`作者短名里不能有「${bad.slice(0, 5).join(' ')}」：只能用小写字母 a–z、数字和连字符（-），不能用中文、空格、下划线或点。`
  if (handle.length < 2) return t`作者短名至少要 2 个字符。`
  if (handle.length > 32) return t`作者短名最多 32 个字符。`
  if (handle.startsWith('-')) return t`作者短名不能以连字符（-）开头。`
  if (RESERVED_HANDLES.has(handle)) return t`「${handle}」是保留名（像 admin、official、cicatavern 这类），换一个。`
  return null
}

// 头像 (plans/19 第十三节 4): what the backend takes, drawn here at this size.
export const AVATAR_BYTES = 200 * 1024
export const AVATAR_SIZE = 256
/**
 * A picture the player picked → a square of it (the middle), drawn again at AVATAR_SIZE: webp where the browser can make
 * one, else png. → a Blob, or null when it does not read as a picture.
 */
export async function squareAvatar(file, { document: doc = globalThis.document, rect = null } = {}) {
  const url = URL.createObjectURL(file)
  try {
    const image = await new Promise((resolve, reject) => {
      const one = new Image()
      one.onload = () => resolve(one)
      one.onerror = reject
      one.src = url
    }).catch(() => null)
    if (!image?.naturalWidth || !image.naturalHeight) return null
    const side = Math.min(image.naturalWidth, image.naturalHeight)
    const canvas = doc.createElement('canvas')
    canvas.width = AVATAR_SIZE
    canvas.height = AVATAR_SIZE
    // `rect`: the square the player framed (crop.js); none: the middle, as it always was.
    const from = rect ?? { x: (image.naturalWidth - side) / 2, y: (image.naturalHeight - side) / 2, w: side, h: side }
    canvas.getContext('2d').drawImage(image, from.x, from.y, from.w, from.h, 0, 0, AVATAR_SIZE, AVATAR_SIZE)
    const made = (type, quality) => new Promise(resolve => canvas.toBlob(resolve, type, quality))
    // webp first, a little smaller each try; a browser that cannot make webp gives a png for it.
    for (const quality of [0.85, 0.7, 0.55]) {
      const blob = await made('image/webp', quality)
      if (!blob || blob.type !== 'image/webp') break
      if (blob.size <= AVATAR_BYTES) return blob
    }
    return made('image/png')
  } finally {
    URL.revokeObjectURL(url)
  }
}
const blobBase64 = blob => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''))
  reader.onerror = reject
  reader.readAsDataURL(blob)
})

const TYPE_NAMES = () => ({ card: t`角色卡`, preset: t`预设`, style: t`文风`, worldbook: t`世界书`, regex: t`正则集`, mod: t`mod`, palette: t`界面配色`, theme: t`主题`, look: t`状态栏外观`, genre: t`题材包`, plugin: t`插件`, extension: t`扩展` })
// The visual novel's looks a 主题 may stand on (web/game-look.js lookNames).
const LOOK_NAMES = () => ({ plain: t`简约`, ink: t`古风`, console: t`怀旧游戏机`, bold: t`撞色`, glass: t`琉璃` })
/**
 * A row a file can be dropped on: lit while one is over it, and the drop is the row's, not the window's (app.js imports
 * what no row took). Only the first file: a row is one thing.
 */
export function dropFile(row, take) {
  const files = event => [...(event.dataTransfer?.types ?? [])].includes('Files')
  let over = 0
  const light = () => row.classList.toggle('drop-here', over > 0)
  row.addEventListener('dragenter', event => { if (files(event)) { over++; light() } })
  row.addEventListener('dragleave', event => { if (files(event)) { over = Math.max(0, over - 1); light() } })
  row.addEventListener('dragover', event => { if (files(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' } })
  row.addEventListener('drop', event => {
    over = 0
    light()
    const file = event.dataTransfer?.files?.[0]
    if (!file) return
    event.preventDefault()
    take(file)
  })
}

export const ZONE_NAMES = () => ({ sfw: t`一般向`, 'nsfw-all': t`NSFW 全性向`, 'nsfw-m': t`NSFW 男性向`, 'nsfw-f': t`NSFW 女性向`, abyss: t`深渊区` })
const FILTER_KEY = 'agentTavernWorkshopKinds'
const KIND_ORDER = ['card', 'mod', 'plugin', 'extension', 'preset', 'regex', 'style', 'worldbook', 'theme', 'palette', 'look', 'genre']
/** The kinds this app has: no 扩展 where it cannot install any (an iPhone's). `status`: the workshop's. */
export const browseKinds = status => KIND_ORDER.filter(kind => kind !== 'extension' || status?.extensions)
const ALL_ZONES = ['sfw', 'nsfw-all', 'nsfw-m', 'nsfw-f', 'abyss']
/**
 * The 分区 the list offers (设计稿第十节 3): 一般向; the three NSFW ones with 成人内容 on; 深渊区 only with it open in 源 too
 * (the player's choice 2026-12-06). `status`: the workshop's (GET /api/workshop/status).
 */
export const browseZones = status => ['sfw', ...(status?.adult ? ['nsfw-all', 'nsfw-m', 'nsfw-f'] : []), ...(status?.adult && status?.abyss ? ['abyss'] : [])]

export function readWorkshopFilters(storage) {
  let saved
  try { saved = JSON.parse((storage ?? localStorage).getItem(FILTER_KEY)) } catch {}
  const clean = (values, keys) => Object.fromEntries(keys.filter(key => ['only', 'hide'].includes(values?.[key])).map(key => [key, values[key]]))
  return { kinds: clean(saved?.kinds, KIND_ORDER), zones: clean(saved?.zones, ALL_ZONES) }
}

/** The choices kept, only those of the 分区 and kinds offered now (a 只看 NSFW kept while 成人内容 is off would show nothing). */
export function offeredChoices(choices, status) {
  const zones = browseZones(status)
  const kinds = Object.fromEntries(Object.entries(choices.kinds ?? {}).filter(([kind]) => kind !== 'extension' || status?.extensions))
  return { ...choices, kinds, zones: Object.fromEntries(Object.entries(choices.zones ?? {}).filter(([zone]) => zones.includes(zone))) }
}

/**
 * Whether an item's pictures are blurred until tapped (十.3): an 18+ one unless the player turned that off; a 深渊区 one
 * always, whatever that says (the player's choice 2026-12-06). `revealed`: the ids tapped this time.
 */
export const thumbBlurred = (item, status, revealed = new Set()) => (item?.zone === 'abyss' || (item?.rating === '18' && status?.blur18 !== false)) && !revealed.has(item?.id)

/** An item the catalog lists in 深渊区 while it is not open: only that it is there, and whose (no name, no picture). */
export const isSealed = item => Boolean(item?.sealed)

export function cycleWorkshopFilter(group, key, current = group[key]) {
  if (!key) return {}
  const next = { ...group }
  if (current === 'hide') delete next[key]
  else next[key] = current === 'only' ? 'hide' : 'only'
  return next
}

export function filterWorkshopItems(items, { kinds, zones }) {
  const match = group => {
    const only = Object.values(group).includes('only')
    return key => group[key] !== 'hide' && (!only || group[key] === 'only')
  }
  const kindMatches = match(kinds)
  const zoneMatches = match(zones)
  return items.filter(item => kindMatches(item.type) && zoneMatches(item.zone))
}

/**
 * 已安装 opens and trusts what it lists (the player's ask, 2026-12-06), on the same state 设置 → 插件 / 正则 / 预设 use:
 * a plugin's switch, and the trust card of what has one there (a plugin from the workshop; a 正则集; a preset with regex).
 * One at a time, never all at once. Nothing for what was taken down as malicious or came from a source named malicious:
 * `closed` says why. `found`: its plugin (GET /api/plugins), 正则集 (GET /api/regex) or preset (GET /api/presets/:id).
 * → { plugin: the plugin to switch | null, trust: { key, print, plugin, scripts, unreviewed } | null, closed: text | null }
 */
export function installedControls(item, found) {
  const none = { plugin: null, trust: null, closed: null, held: null }
  // An extension: its switch on this device is its own window's (extensions-window.js switchOf).
  if (item.type === 'extension') return found && !found.locked ? { ...none, extension: found } : item.locked ? { ...none, closed: t`因为被标为恶意，已在每台设备上停用，不能再打开。` } : none
  if (!found || item.status === 'missing' || !['plugin', 'regex', 'preset'].includes(item.type)) return none
  // Nobody reviewed it: from a third-party source (or a plugin its scan did not pass as reviewed).
  const unreviewed = item.thirdParty === true || (item.type === 'plugin' && found.unreviewed === true)
  const print = typeof found.workshopPrint === 'string' && found.workshopPrint ? found.workshopPrint : null
  const trust = !print ? null
    : item.type === 'plugin' ? { key: `plugin:${found.id}`, print, plugin: true, scripts: null, unreviewed }
      : item.type === 'regex' ? (found.workshop ? { key: `set:${found.id}`, print, plugin: false, scripts: Array.isArray(found.scripts) ? found.scripts : [], unreviewed } : null)
        : found.workshop && found.regexScripts ? { key: `preset:${found.id}`, print, plugin: false, scripts: null, unreviewed } : null
  if (markedMalicious(item) || (item.type === 'plugin' && found.locked)) {
    // `held`: its trust, for a 收回 if it is still trusted (given before it was named, or again in the settings).
    if (item.type === 'plugin') return { ...none, closed: t`因为被标为恶意，这里不给开关，也不给信任。`, held: trust }
    return trust ? { ...none, closed: t`因为被标为恶意，这里不给信任。`, held: trust } : none
  }
  return { plugin: item.type === 'plugin' ? found : null, trust, closed: null, held: null }
}
/** What 已安装 tells a row's trust card (regex.js workshopTrustRow): what nobody reviewed asks first, by its name. */
/**
 * Installed, with a newer version the player can take (the 更新 its row offers; changed here too, asked then). Less what
 * they ignore (wantsUpdate): 已安装's 有更新, its tab's number and the workshop button's dot. Not from a source named malicious, nor taken down.
 */
export const hasUpdate = item => Boolean(item?.newer) && !item.badSource && (item.status === 'update' || item.status === 'modified')
// 忽略这一版: a newer version the player does not want, by item, on this device; a later version is said again.
const IGNORED_KEY = 'cicatavern.workshop.ignoredUpdates'
const ignoredUpdates = () => {
  try {
    const kept = JSON.parse(localStorage.getItem(IGNORED_KEY) ?? '')
    return kept && typeof kept === 'object' ? kept : {}
  } catch {
    return {}
  }
}
/** hasUpdate, and not ignored: what is counted and marked. */
const wantsUpdate = item => hasUpdate(item) && ignoredUpdates()[item.id] !== item.newer.version
export const trustOptions = (item, trust) => ({ plugin: trust.plugin, scripts: trust.scripts, unreviewed: trust.unreviewed === true, name: item.label || item.name })
const markedMalicious = item => item.revoked?.reason === 'malicious' || Boolean(item.badSource)

/**
 * What was named malicious (taken down as such, or from a source named so) is trusted no more (the review of
 * 2026-12-06: only cards, mods and plugins were locked, and a 正则集 trusted before went on running its pages' scripts):
 * its 正则集, preset or plugin key, and any copy of its scripts (the trust of the file it came in). `trust`: render.js
 * regexTrust. → how many were taken back.
 */
export function untrustMarked(items, trust, settled = null) {
  const pending = []
  let taken = 0
  const kept = trust.all()
  for (const item of items ?? []) {
    if (!markedMalicious(item) || !item.localId) continue
    const keys = { regex: `set:${item.localId}`, preset: `preset:${item.localId}`, plugin: `plugin:${item.localId}` }
    for (const [key, print] of Object.entries(kept)) {
      if (key !== keys[item.type] && !(item.filePrint && print === item.filePrint)) continue
      const saving = trust.revoke(key)
      if (saving) pending.push(saving)
      delete kept[key]
      taken++
    }
  }
  if (settled && pending.length) Promise.all(pending).then(settled)
  return taken
}

// What a mod is, said where one is first seen (plans/19 第八节 3).
const PLUGIN_ABOUT = () => t`插件是别人写的小程序：在所有对话里运行，可以加按钮、右栏面板和自己的设置页。每个插件都写明了能做什么，应用只让它做写明的事。装上后先关着，到 设置 → 更多 → 插件 里看过再打开。`
// Only where an extension is shown: nothing more is loaded at the start for those who have none.
const extensionUses = () => import('/extension-uses.js')
const EXTENSION_ABOUT = () => t`扩展直接改应用本身，能做的比插件多，也没有插件那样的隔离。这里的扩展都有人读过代码。`
const MOD_ABOUT = () => t`mod 是给某张卡做的扩展：加人物、地点、事件、图片，也可以替换或关掉卡里原有的内容。装上后随时可以在「已安装」里关掉、调顺序或卸掉，卡会回到原来的样子。`
const PART_NAMES = () => ({ roster: t`人物表`, sprites: t`立绘和表情`, scenes: t`场景图`, cgs: t`CG`, stickers: t`表情包`, rules: t`游戏规则`, foes: t`敌人图`, skills: t`技能图` })
const FIELD_NAMES = () => ({ description: t`描述`, personality: t`性格`, scenario: t`场景`, systemPrompt: t`系统提示`, postHistory: t`历史后指令`, depthPrompt: t`角色备注`, firstMes: t`第一条开场` })
const RATING_NAMES = () => ({ all: t`全年龄`, 15: t`15+`, 18: t`18+` })
/** The features an item may need (plans/19 第十一节), as the player reads them. */
const FEATURE_NAMES = () => ({
  pluginOverlayV1: t`插件悬浮窗`,
  mvu: t`变量系统`, scripts: t`卡脚本`, frames: t`消息里的网页界面`, template: t`条目里的模板代码`, statusBar: t`状态栏`,
  cover: t`开场页`, game: t`游戏规则`, vn: t`视觉小说素材`, music: t`背景音乐`, draw: t`画图`,
})
/** What a new version can do that the last could not ({ uses, hosts }, shared/abilities.js addedBy), a line each. */
export const moreLines = ({ uses, hosts }) => [
  ...uses.filter(code => code !== 'net' || !hosts.length).map(code => USES()[code]?.[0] ?? code),
  ...(hosts.length ? [uses.includes('net') ? t`连接网络：${hosts.join(t`、`)}` : t`连接 ${hosts.join(t`、`)}`] : []),
]
/**
 * What a card's scripts may do (第八节; shared/abilities.js): what 安装 says, and the tag on the grid for the ones worth
 * seeing at a glance. { code: [words, tag?] }
 */
const USES = () => {
  const all = abilityWords({ t })
  return Object.fromEntries(ABILITIES.map(code => {
    const { words, tag } = wordsOf(code, all)
    return [code, tag ? [words, tag] : [words]]
  }))
}
const STATUS_NAMES = () => ({ latest: t`最新`, update: t`可更新`, revoked: t`已下架`, modified: t`本地改过`, missing: t`本地已删除`, gone: t`工坊里没有了`, local: t`本地 · 未审核` })
const REVOKE_NAMES = () => ({ author: t`作者撤回`, copied: t`搬运`, rating: t`分级标错`, rules: t`违反收录规则`, malicious: t`恶意内容` })
// 排序 (plans/19 第十节; the player's choice 2026-12-06: no ranking anywhere, only the order of the list). 最近回复 only when
// the backend's comment times were read this time (lastComments); the choice is remembered on this device.
const SORTS = () => [['updated', t`最近更新`], ['created', t`最新上架`], ['replied', t`最近回复`], ['likes', t`最受喜欢`], ['installs', t`装得最多`]]
const SORT_KEY = 'agentTavernWorkshopSort'
export const readWorkshopSort = (storage = globalThis.localStorage) => {
  try {
    const kept = storage.getItem(SORT_KEY)
    return SORTS().some(([key]) => key === kept) ? kept : 'updated'
  } catch {
    return 'updated'
  }
}
/** The sorts offered now: 最近回复 only with the comment times read (a Map: id → time). */
export const offeredSorts = lastComments => SORTS().filter(([key]) => key !== 'replied' || lastComments instanceof Map)
/**
 * The list in the order picked (`lastComments`: id → its last visible comment's time, or not read). What has no number
 * (no installs or likes counted, no comment) goes after, by when it was updated. A sort not offered now (最近回复
 * unread) is 最近更新.
 */
export function sortWorkshopItems(list, sort, lastComments = null) {
  // 最近更新: the later of updatedAt and createdAt (a source that stamps updatedAt older than the item, or not at all).
  const updated = item => [String(item.updatedAt ?? ''), String(item.createdAt ?? '')].sort().at(-1)
  const byUpdate = (a, b) => updated(b).localeCompare(updated(a))
  if (sort === 'installs' || sort === 'likes') {
    const count = item => item.counts?.[sort] ?? -1
    return list.sort((a, b) => count(b) - count(a) || byUpdate(a, b))
  }
  if (sort === 'replied' && lastComments instanceof Map) {
    const at = item => lastComments.get(item.id) ?? ''
    return list.sort((a, b) => String(at(b)).localeCompare(String(at(a))) || byUpdate(a, b))
  }
  if (sort === 'created') return list.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
  return list.sort(byUpdate)
}

/**
 * @param onInstalled - (types) after something was installed, updated or removed: the lists that show it read again.
 * @param onListed - (items, same) whenever what came from the workshop was read: the card list marks those cards, and the
 *   ones imported by hand that are a version the workshop reviewed (same: [{ cardId, id, name, version }]).
 * @param extensions - () → the extensions' window (extensions-window.js), which installs one and has its switch.
 */
/** The filters of 浏览 as they start (and as 重置 and 清除筛选 put them back). */
const noFilters = () => ({ tag: '', rating: '', language: '', scripts: '', feature: '', installable: false, reviewed: false, source: '' })

export function initWorkshop({ api, el, toast, guard, onInstalled = () => {}, onListed = () => {}, onDot = () => {}, saveFile = () => {}, publish = null, onReplaced = () => {}, localLists = async () => ({}), trust = null, onDownloads = () => {}, onAssetTask = () => {}, openBin = () => {}, sayDeleted = () => {}, extensions = null }) {
  const dialog = document.getElementById('workshop-dialog')
  const state = {
    status: null,
    // Logged in (the toolbar's 通知 for them), and their notices once read (readNotices).
    loggedIn: false,
    notices: null,
    items: [],
    installed: null,
    tab: 'browse',
    view: null, // null: the list; { kind: 'detail' | 'preview', id }
    query: '',
    filters: noFilters(),
    choices: readWorkshopFilters(),
    quickKind: '',
    // 深渊区 items not open (catalog stubs): kept apart, only an author's page and 关注 say they are there.
    sealed: [],
    // 18+ thumbnails shown anyway this time (a tap on one), and what I liked (when logged in).
    revealed: new Set(),
    likes: null,
    // Liked in this window: the line that says the number comes a day later (likeButton).
    likedNow: new Set(),
    // My 喜欢 and 取消 this run, by item: what the number was when made and how far it moved (+1, -1), shown until the
    // backend's hourly numbers change.
    likeShift: new Map(),
    // Updated in this window: 「刚更新」 on its row in 已安装 until the window closes.
    justUpdated: new Set(),
    // 已安装's strip: 'all', 'update' (有更新) or a kind.
    installedFilter: 'all',
    // 多选 in 已安装: the ids ticked, null while it is off.
    picking: null,
    // What is new, by where it is (setDot): the marks on the tabs and the 小喇叭, and the workshop button's dot.
    dots: { updates: 0, follow: 0, notices: 0, creator: 0 },
    // Unlocks shown as new in this window (seen by now): still cards on 等级与成就 until it is opened again.
    unlocksShown: new Set(),
    // Notices told read to the backend: a list read meanwhile may still say unread.
    readIds: new Set(),
    // Where a notice led from, and to (jump): ← 返回 there goes back to it.
    cameFrom: null,
    // The part of the page to bring into view once it is drawn (aimNow).
    aim: null,
    // 有更新 emptied by updating: 「都是最新的了」 over 全部 until another filter is picked.
    allFresh: false,
    sort: readWorkshopSort(),
    // 最近回复: id → when its last visible comment was, read when the window opens; false when it could not be.
    lastComments: null,
    // 创作者等级 (plans/19 第十三节 5): mine, when logged in (我的发布 and the dot).
    creator: null,
    showFilters: false,
    busy: false,
  }

  const picture = thumb => (thumb ? `/api/workshop/picture?source=${encodeURIComponent(thumb.source)}&path=${encodeURIComponent(thumb.path)}` : null)
  const thumbOf = item => (item.thumb ? { source: item.source, path: item.thumb } : null)
  const blockText = block => ({
    app: t`需要 ${block.need} 以上的应用，现在是 ${block.have}，先到 设置 → 更多 → 更新 更新应用`,
    feature: t`这个平台没有「${FEATURE_NAMES()[block.feature] ?? block.feature}」`,
    'unknown-feature': t`需要这个版本还不认识的功能「${block.feature}」，先更新应用`,
    'missing-item': t`需要的「${block.item}」在工坊里找不到了`,
    'dep-blocked': t`需要的「${block.item}」在这里装不了`,
    cicapack: t`带素材的卡需要更新的版本才能安装`,
    remote: t`这个条目会从网上加载代码运行，官方的工坊不收这种`,
    unread: t`这一版的脚本还没有人工读过，暂时不能安装`,
    'pack-scripts': t`带脚本的内容包还不能从工坊安装`,
    size: t`文件太大`,
    'no-extensions': t`这个版本的应用不能装扩展`,
    'third-party-extension': t`第三方源里的扩展没有人替你读过代码，不能从工坊安装。信得过作者的话，向他要 .cicaext 文件自己装`,
    'needs-extension': t`它要用扩展「${block.item}」：先把那个扩展装上`,
    'mod-version': block.newer ? t`这个 mod 适用「${block.item}」${block.range}，你装的是 ${block.have}，先更新那张卡` : t`这个 mod 适用「${block.item}」${block.range}，你装的是 ${block.have}`,
    'mods-refused': t`「${block.item}」的作者不接受别人做的 mod`,
    'no-remix': t`「${block.item}」的许可不允许改编，别人不能给它做 mod`,
  })[block.code] ?? block.code
  // The name of a mod's card, as the workshop lists it.
  const cardNameOf = id => state.items.find(item => item.id === id)?.name ?? state.installed?.items.find(item => item.id === id)?.name ?? id
  // A mod's card: in 深渊区 while that is not open, the server gives no id (the reviewer's 第 2 条 on 7f7de80).
  const forNameOf = item => (item.for?.sealed ? t`深渊区条目（未开启）` : cardNameOf(item.for.id))

  // ─── the first page ───────────────────────────────────────────────────

  function intro() {
    const show15 = el('input', { type: 'checkbox', class: 'switch', checked: state.status?.show15 !== false })
    const hosts = state.status?.hosts ?? []
    const point = (name, title, text) => el('li', { class: 'ws-intro-point' }, [icon(name), el('div', {}, [el('h3', { text: title }), el('p', { text })])])
    const toggle = (input, title, text) => el('label', { class: 'ws-toggle' }, [el('span', {}, [el('strong', { text: title }), el('span', { class: 'hint', text })]), input])
    return el('div', { class: 'ws-intro' }, [
      el('h2', { text: t`欢迎来到工坊` }),
      el('p', { class: 'ws-intro-lede', text: t`别人做好、分享出来的角色卡和内容包都在这里。打开前先看一眼它会做什么。` }),
      el('ul', { class: 'ws-intro-points' }, [
        point('browse', t`能做什么`, t`浏览和搜索角色卡、预设、文风、世界书、正则集和插件，一键装上，有新版本时更新。`),
        state.status?.extensions ? point('shield', t`扩展要多看一眼`, t`扩展直接改应用本身，能读你的所有聊天和密钥。每一版都有人读过代码才上架，用到什么写在它的详情页。`) : null,
        point('net', t`会连哪里`, t`同意之后才联网，走你设好的网络代理。浏览和安装不用登录；装好作品后会匿名记一次安装次数。`),
        point('shield', t`分级`, t`每个条目都标了全年龄、15+ 或 18+。这里只有全年龄和 15+；官方源的每个版本都经过人工审核。`),
      ].filter(Boolean)),
      el('div', { class: 'ws-intro-settings' }, [
        toggle(show15, t`显示 15+ 内容`, t`有部分轻微暴力、恐怖等描写，但不露骨。`),
      ]),
      el('details', { class: 'ws-intro-more' }, [
        el('summary', { text: t`详细说明` }),
        el('ul', {}, [
          el('li', { text: hosts.length ? t`工坊的清单、图片和文件放在：${hosts.join(t`、`)}。几处放的是同一份，谁先回应用谁。` : t`工坊的清单、图片和文件放在官方的地址上。` }),
          el('li', { text: t`联网由应用自己去做，走 设置 → 连接 → 网络代理，页面本身不连外面。` }),
          el('li', { text: t`每份清单都有发布者的签名，每个文件都有指纹（由文件内容算出来，改一个字节就对不上）。对不上的一律不用。` }),
          // The install count has no switch here (the player's choice 2026-12-07: on); it is turned off in the settings.
          el('li', { text: t`「显示 15+ 内容」以后能在 设置 → 创意工坊 或工坊的筛选里改；匿名记安装次数也在 设置 → 创意工坊 里关。` }),
        ]),
      ]),
      el('div', { class: 'ws-intro-actions' }, [
        el('button', { type: 'button', class: 'btn ghost', text: t`先不用`, onclick: () => dialog.close() }),
        el('button', {
          type: 'button', class: 'btn primary', text: t`同意，打开工坊`, onclick: guard(async event => {
            event.target.disabled = true
            state.status = await api('/api/workshop/agree', { method: 'POST', body: { show15: show15.checked } })
            await load()
          }),
        }),
      ]),
    ])
  }

  // ─── loading ──────────────────────────────────────────────────────────

  let loading = null
  function load(options) {
    loading = loadNow(options)
    return loading
  }
  async function loadNow({ force = false } = {}) {
    state.busy = true
    if (shownFacts() !== drawnAs) render()
    else refreshLabel()
    try {
      const catalog = await api(force ? '/api/workshop/refresh' : '/api/workshop/catalog', force ? { method: 'POST' } : {})
      state.status = catalog
      takeItems(catalog.items)
      setInstalled(await api('/api/workshop/installed'))
      // Who I am may have changed (logged in or out in 我的发布): read again; a moderator gets 管理.
      community.forget()
      state.moderator = await community.isModerator()
      await readLogin()
    } catch (error) {
      drawnAs = ''
      throw error
    } finally {
      state.busy = false
      if (force || shownFacts() !== drawnAs) render()
      else refreshLabel()
    }
    await showWarnings()
  }
  // What the page was last drawn from (render): read again and the same, it is left as it is.
  let drawnAs = ''
  const shownFacts = () => {
    // The catalog's answer is the status and the items (kept apart, state.items); the plain one has the kit's links (state.creatorKit).
    const { items, creatorKit, ...status } = state.status ?? {}
    return JSON.stringify([status, state.creatorKit, state.items, state.sealed, state.installed, state.moderator, state.loggedIn, state.tab, state.view, state.quickKind, state.installedFilter])
  }

  // ─── the list ─────────────────────────────────────────────────────────

  const saveChoices = () => {
    try { localStorage.setItem(FILTER_KEY, JSON.stringify(state.choices)) } catch {}
  }
  const browseChoices = () => offeredChoices(state.quickKind ? { ...state.choices, kinds: { [state.quickKind]: 'only' } } : state.choices, state.status)
  /** The catalog's items taken in: 深渊区 stubs apart from the rest (nothing else of the page reads them). */
  function takeItems(list) {
    state.items = (list ?? []).filter(item => !isSealed(item))
    state.sealed = (list ?? []).filter(isSealed)
    // What is no longer shown (下架, 成人内容 off, its source gone) is no longer new either.
    followDot()
  }

  function shown(choices) {
    const f = state.filters
    const words = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const list = filterWorkshopItems(state.items, choices).filter(item => {
      if (f.tag && !item.tags.includes(f.tag)) return false
      if (f.rating && item.rating !== f.rating) return false
      if (f.language && item.language !== f.language) return false
      if (f.scripts === 'yes' && !item.scripts) return false
      if (f.scripts === 'no' && item.scripts) return false
      if (f.feature && !item.requires.features[f.feature]) return false
      if (f.installable && !item.installable) return false
      if (f.reviewed && !item.badge.reviewed) return false
      if (f.source && item.source !== f.source) return false
      if (!words.length) return true
      const text = `${item.name}\n${item.summary}\n${item.tags.join(' ')}\n${item.author.name}\n${item.author.handle}${item.for ? `\n${forNameOf(item)}` : ''}`.toLowerCase()
      return words.every(word => text.includes(word))
    })
    // 装得最多 / 最受喜欢: the backend's daily numbers; 最近回复: its comment times; what has none goes after, by the date.
    return sortWorkshopItems(list, state.sort, state.lastComments)
  }

  function select(value, options, onchange, label) {
    const box = el('select', { 'aria-label': label, onchange: event => onchange(event.target.value) })
    for (const [v, text] of options) box.append(el('option', { value: v, text, selected: v === value }))
    return box
  }

  function filterBar() {
    const f = state.filters
    const items = state.items
    const set = (key, value) => {
      f[key] = value
      renderBody()
    }
    const tags = [...new Set(items.flatMap(item => item.tags))].sort((a, b) => a.localeCompare(b, locale))
    const languages = [...new Set(items.map(item => item.language))]
    const features = [...new Set(items.flatMap(item => Object.keys(item.requires.features)))]
    const toggle = (key, text) => el('label', { class: 'check-row' }, [el('input', { type: 'checkbox', checked: f[key], onchange: event => set(key, event.target.checked) }), text])
    const show15 = el('input', {
      type: 'checkbox', checked: state.status.show15, onchange: guard(async event => {
        await api('/api/workshop/settings', { method: 'PUT', body: { show15: event.target.checked } })
        await load()
      }),
    })
    return el('div', { class: `ws-filters${state.showFilters ? ' open' : ''}` }, [
      select(f.tag, [['', t`全部标签`], ...tags.map(tag => [tag, tag])], v => set('tag', v), t`标签`),
      select(f.rating, [['', t`全部分级`], ['all', RATING_NAMES().all], ['15', RATING_NAMES()[15]], ...(state.status.adult ? [['18', RATING_NAMES()[18]]] : [])], v => set('rating', v), t`分级`),
      state.status.sources.filter(source => !source.closed).length > 1 ? select(f.source, [['', t`全部来源`], ...state.status.sources.filter(source => !source.closed).map(source => [source.id, source.adult ? t`成人源` : source.official ? t`官方工坊` : source.name || source.id])], v => set('source', v), t`来源`) : null,
      languages.length > 1 ? select(f.language, [['', t`全部语言`], ...languages.map(lang => [lang, lang])], v => set('language', v), t`语言`) : null,
      select(f.scripts, [['', t`有没有脚本都行`], ['no', t`没有脚本`], ['yes', t`带脚本`]], v => set('scripts', v), t`脚本`),
      features.length ? select(f.feature, [['', t`需要的功能：不限`], ...features.map(code => [code, FEATURE_NAMES()[code] ?? code])], v => set('feature', v), t`需要的功能`) : null,
      select(offeredSorts(state.lastComments).some(([key]) => key === state.sort) ? state.sort : 'updated', offeredSorts(state.lastComments), v => {
        state.sort = v
        try { localStorage.setItem(SORT_KEY, v) } catch {}
        renderBody()
      }, t`排序`),
      toggle('installable', t`只看我能装的`),
      toggle('reviewed', t`只看已审核`),
      el('label', { class: 'check-row' }, [show15, t`显示 15+ 内容`]),
    ])
  }

  function choiceRow(group, label, keys, names, choices) {
    const set = key => async () => {
      state.choices[group] = cycleWorkshopFilter(state.choices[group], key, choices[key] ?? '')
      if (group === 'kinds') state.quickKind = ''
      saveChoices()
      await renderBody()
      // The one shown (on a phone the kinds are on the header's strip).
      ;[...dialog.querySelectorAll(`[data-ws-choice="${group}:${key}"]`)].find(button => button.offsetParent !== null)?.focus()
    }
    return el('div', { class: 'ws-choice-row', role: 'group', 'aria-label': label }, [
      el('span', { class: 'ws-choice-label', text: label }),
      el('button', { type: 'button', class: 'btn small ghost ws-choice', text: t`全部`, 'aria-pressed': String(!Object.keys(choices).length), 'data-ws-choice': `${group}:`, onclick: set('') }),
      ...keys.map(key => {
        const mode = choices[key]
        const status = mode === 'only' ? t`只看这一项，再点一下改成不看` : mode === 'hide' ? t`不看这一项，再点一下恢复` : t`点一下只看这一项`
        return el('button', {
          type: 'button', class: `btn small ghost ws-choice${mode ? ` ${mode}` : ''}`,
          text: mode === 'only' ? `✓ ${names[key]}` : mode === 'hide' ? `✕ ${names[key]}` : names[key], title: status,
          'aria-label': `${names[key]} · ${status}`, 'aria-pressed': String(Boolean(mode)),
          'data-ws-choice': `${group}:${key}`, onclick: set(key),
        })
      }),
    ])
  }

  function badges(item, { long = false } = {}) {
    const out = []
    if (item.revoked) out.push(el('span', { class: 'ws-badge bad', text: t`已下架`, title: item.revoked.note || REVOKE_NAMES()[item.revoked.reason] }))
    else if (item.badge.modified) out.push(el('span', { class: 'ws-badge ok', text: long ? t`已审核的版本，本地有修改` : t`已审核 · 本地改过`, title: t`装的是审核过的版本，之后在本机改过` }))
    else if (item.badge.reviewed) out.push(el('span', { class: 'ws-badge ok', text: t`已审核`, title: t`这个版本经过人工审核：不是搬运、分级准确、符合收录规则。审核时没发现问题，不是担保。` }))
    if (item.badge.scriptsRead) out.push(el('span', { class: 'ws-badge ok', text: item.type === 'extension' ? t`代码已读` : t`脚本已读`, title: item.type === 'extension' ? t`这一版的代码经过人工阅读，确认它会用到列出的这些。` : t`这一版的脚本经过人工阅读，做的事和列出的能力一致。` }))
    if (item.rating !== 'all') out.push(el('span', { class: 'ws-badge rating', text: RATING_NAMES()[item.rating] }))
    for (const code of item.scripts?.uses ?? []) {
      const tag = USES()[code]?.[1]
      if (tag) out.push(el('span', { class: 'ws-badge warn', text: tag }))
    }
    if (item.type === 'extension') for (const [code, text] of [['keys', t`用到密钥`], ['net', t`联网`], ['data', t`整机数据`]]) if (item.access[code] !== undefined) out.push(el('span', { class: 'ws-badge warn', text }))
    if (item.scripts && !item.scripts.uses.length && item.type !== 'extension') out.push(el('span', { class: 'ws-badge warn', text: t`带脚本` }))
    if (item.badge.thirdParty) out.unshift(el('span', { class: 'ws-badge muted', text: t`第三方 · 未审核`, title: t`来自第三方源「${item.sourceName}」，没有经过 CicaTavern 的审核，内容由这个源的维护者负责。` }))
    return el('span', { class: 'ws-badges' }, out)
  }

  // 18+ 缩略图打码 (十.3): blurred until tapped, unless the player turned it off; 深渊区's always, whatever that says.
  const blurred = item => thumbBlurred(item, state.status, state.revealed)
  const reveal = item => event => {
    if (!blurred(item)) return
    event.stopPropagation()
    event.preventDefault()
    state.revealed.add(item.id)
    renderBody()
  }

  function thumbBox(item, cls = 'ws-thumb') {
    const src = picture(thumbOf(item))
    const hide = blurred(item)
    // A 配色 without a picture of its own shows its colours: light on the left, dark on the right.
    const colours = item.theme?.ui ? [item.theme.ui.light, item.theme.ui.dark] : item.theme?.vn?.colors ? [item.theme.vn.colors] : null
    const swatch = !src && colours ? el('span', { class: 'ws-swatch' }, colours.map(([bg, ink, accent]) => el('span', { style: `background:${bg}` }, [el('i', { style: `background:${accent}` }), el('b', { style: `color:${ink}`, text: t`字` })]))) : !src && item.swatch ? el('span', { class: 'ws-swatch' }, ['light', 'dark'].map(mode => el('span', { style: `background:${item.swatch[mode].bg}` }, [el('i', { style: `background:${item.swatch[mode].accent}` }), el('b', { style: `color:${item.swatch[mode].ink}`, text: t`字` })]))) : null
    return el('div', { class: `${cls}${hide ? ' blur' : ''}`, ...(hide ? { title: t`点一下显示`, onclick: reveal(item) } : {}) }, [src ? el('img', { src, alt: '', loading: 'lazy', onerror: event => event.target.remove() }) : null, swatch ?? el('span', { class: 'ws-thumb-letter', text: item.name.slice(0, 1) }), hide ? el('span', { class: 'ws-blur-note', text: item.zone === 'abyss' ? t`深渊区 · 点一下显示` : t`18+ · 点一下显示` }) : null])
  }

  function tile(item) {
    // 深渊区 not open: that there is one, nothing of it.
    if (isSealed(item)) return el('div', { class: 'ws-tile sealed', title: t`在「源」里开启深渊区后才能看` }, [
      el('div', { class: 'ws-thumb blur' }, [el('span', { class: 'ws-blur-note', text: t`深渊区` })]),
      el('div', { class: 'ws-tile-body' }, [el('div', { class: 'ws-tile-name' }, [el('strong', { text: t`深渊区条目（未开启）` })]), el('p', { class: 'ws-tile-summary muted', text: t`在「源」里开启深渊区后才能看` })]),
    ])
    const installed = item.installed
    return el('button', { type: 'button', class: `ws-tile${item.installable ? '' : ' blocked'}`, onclick: () => go({ kind: 'detail', id: item.id }) }, [
      thumbBox(item),
      el('div', { class: 'ws-tile-body' }, [
        el('div', { class: 'ws-tile-name' }, [el('strong', { text: item.name }), downloads.activeOf(item.id) ? downloads.taskChip(downloads.activeOf(item.id)) : installed ? el('span', { class: 'ws-chip', text: installed.status === 'update' ? t`可更新` : t`已安装` }) : null]),
        el('div', { class: 'ws-tile-meta', text: [item.type === 'card' ? null : item.type === 'mod' ? t`给「${forNameOf(item)}」` : item.type === 'theme' ? t`主题：${themeParts(item)}` : TYPE_NAMES()[item.type], item.author.name, item.tokens.total ? t`约 ${num(item.tokens.total)} token` : null, ...countWords(item.counts && { ...item.counts, likes: likesShown(item) })].filter(Boolean).join(' · ') }),
        el('p', { class: 'ws-tile-summary', text: item.summary }),
        item.tags.length ? el('div', { class: 'ws-tags', text: item.tags.map(tag => `#${tag}`).join(' ') }) : null,
        badges(item),
      ]),
    ])
  }

  function sourceNotes() {
    const notes = []
    for (const source of state.status?.sources ?? []) {
      if (source.closed) notes.push(el('p', { class: 'ws-note', text: t`工坊还没有开放：官方的源还在准备。等它上线，新版本的应用就能直接用。` }))
      else if (source.error && !source.read) notes.push(el('p', { class: 'ws-note bad', text: t`没读到工坊：${source.error}` }))
      else if (source.error) notes.push(el('p', { class: 'ws-note warn', text: t`这次刷新没成功，显示的是上次读到的：${source.error}` }))
      if (source.expired) notes.push(el('p', { class: 'ws-note warn', text: t`这份清单很久没更新了（${day(source.expiresAt)} 已过期）。还能浏览和安装，但下架的消息可能不是最新的。` }))
      // A poll the source announced (第十三节 4) is voted on here; other notices are read.
      for (const notice of source.notices) notes.push(notice.kind === 'poll' && notice.options?.length && source.official ? community.pollBlock(notice) : el('p', { class: 'ws-note', text: notice.text }))
    }
    return notes
  }

  /** 主题 alone: those for the 界面, for the 视觉小说, or that do both. */
  function themePartRow() {
    const options = [['', t`都看`], ['ui', t`有界面的`], ['vn', t`有视觉小说的`], ['both', t`两样都有`]]
    return el('div', { class: 'ws-choice-row', role: 'group', 'aria-label': t`主题换哪里` }, [
      el('span', { class: 'ws-choice-label', text: t`换哪里` }),
      ...options.map(([key, text]) => el('button', { type: 'button', class: 'btn small ghost ws-choice', 'aria-pressed': String((state.themePart ?? '') === key), text, onclick: () => {
        state.themePart = key
        renderBody()
      } })),
    ])
  }

  function listView() {
    const choices = browseChoices()
    const onlyKinds = KIND_ORDER.filter(kind => choices.kinds[kind] === 'only')
    const onlyKind = onlyKinds.length === 1 ? onlyKinds[0] : ''
    const part = onlyKind === 'theme' ? state.themePart ?? '' : ''
    const list = shown(choices).filter(item => !part || (part === 'both' ? item.theme?.ui && item.theme.vn : item.theme?.[part]))
    const featured = !state.query.trim() && !Object.values(state.filters).some(Boolean) && !Object.keys(choices.kinds).length && !Object.keys(choices.zones).length
      ? (state.status.sources[0]?.featured ?? []).map(id => state.items.find(item => item.id === id)).filter(Boolean)
      : []
    return el('div', { class: 'ws-list' }, [
      ...sourceNotes(),
      phone() ? activeLine() : null,
      el('div', { class: 'ws-choices' }, [
        choiceRow('kinds', t`种类`, browseKinds(state.status), TYPE_NAMES(), choices.kinds),
        choiceRow('zones', t`分区`, browseZones(state.status), ZONE_NAMES(), choices.zones),
      ]),
      onlyKind === 'theme' ? themePartRow() : null,
      onlyKind === 'mod' ? el('p', { class: 'muted small', text: MOD_ABOUT() }) : null,
      onlyKind === 'plugin' ? el('p', { class: 'muted small', text: PLUGIN_ABOUT() }) : null,
      onlyKind === 'extension' ? el('p', { class: 'muted small', text: EXTENSION_ABOUT() }) : null,
      filterBar(),
      featured.length ? el('h3', { class: 'ws-section', text: t`推荐` }) : null,
      featured.length ? el('div', { class: 'ws-featured' }, featured.map(tile)) : null,
      featured.length ? el('h3', { class: 'ws-section', text: t`全部` }) : null,
      list.length ? el('div', { class: 'ws-grid' }, list.map(tile)) : browseEmpty(),
      el('p', { class: 'muted small ws-discord-end' }, [t`Discord 服务器：`, el('a', { href: DISCORD, target: '_blank', rel: 'noopener noreferrer', text: t`CicaTavern 小酒馆` }), ' ', t`求助、提意见、找卡、聊做卡，都可以来这里。`]),
    ])
  }

  // ─── details ──────────────────────────────────────────────────────────

  const row = (label, value) => (value ? el('div', { class: 'ws-row' }, [el('span', { class: 'ws-row-label', text: label }), el('span', { text: value })]) : null)

  function containsText(item) {
    const c = item.contains
    return [
      c.entries ? t`${c.entries} 条设定` : null,
      c.greetings ? t`${c.greetings} 个开场白` : null,
      c.regex ? t`${c.regex} 条正则` : null,
      c.prompts ? t`${c.prompts} 段提示词` : null,
      c.sprites ? t`${c.sprites} 张立绘` : null,
      c.scenes ? t`${c.scenes} 张场景图` : null,
      c.music ? t`${c.music} 首音乐` : null,
    ].filter(Boolean).join(t`、`)
  }

  function needsBlock(item) {
    if (!item.needs?.length && !item.lacks.length) return el('p', { class: 'muted', text: t`没有特别的要求。` })
    return el('ul', { class: 'ws-needs' }, (item.needs ?? []).map(need => {
      const text = need.kind === 'app'
        ? t`应用 ${need.need} 以上（现在是 ${need.have}）`
        : need.kind === 'feature'
          ? t`${FEATURE_NAMES()[need.code] ?? need.code}（${need.level === 'required' ? t`必须` : t`最好有`}）`
          : need.sealed
            ? need.met ? t`${need.name}，已安装` : t`${need.name}：在「源」里开启深渊区后才能装`
          : item.type === 'mod' && need.id === item.for.id
            ? need.met ? t`角色卡「${need.name}」${need.range}，已安装` : need.available ? t`角色卡「${need.name}」${need.range}，没装的话安装时一起装` : t`角色卡「${need.name}」${need.range}，工坊里找不到了`
            : need.met
              ? t`内容包「${need.name}」${need.range}，已安装`
              : need.available ? t`内容包「${need.name}」${need.range}，安装时一起装` : t`内容包「${need.name}」${need.range}，工坊里找不到了`
      const ok = need.met || (need.kind === 'item' && need.available)
      const why = need.met || ok ? '' : need.kind === 'feature' && need.level === 'optional' ? t`：没有它也能装，相应的效果没有` : need.kind === 'feature' && !need.known ? t`：这个版本不认识，先更新应用` : need.kind === 'app' ? t`：先到 设置 → 更多 → 更新 更新应用` : ''
      return el('li', { class: ok ? 'ok' : need.level === 'optional' ? 'warn' : 'bad' }, [el('span', { class: 'ws-mark', text: ok ? '✓' : need.level === 'optional' ? '–' : '✗' }), `${text}${why}`])
    }))
  }

  /** An extension's 详情: what it uses, by its author's word and the review's reading; never that it can do nothing else. */
  async function extensionBlock(item) {
    const { usesList } = await extensionUses()
    const { tested, source } = item.extension
    return el('section', { class: 'ws-block' }, [
      el('h3', { text: t`它会用到什么` }),
      usesList(el, item),
      el('p', { class: 'muted', text: t`审核时确认它会用到这些。应用没法强制限制扩展，出了问题可以退回到装它之前。` }),
      facts([
        [t`测过的版本`, tested ? t`作者在 CicaTavern ${tested} 上测过` : t`作者没写在哪一版上测过`],
        source ? [t`源代码`, el('a', { href: source, target: '_blank', rel: 'noopener noreferrer', text: source })] : null,
      ]),
    ])
  }

  function scriptsBlock(item) {
    if (item.type === 'extension') return null
    // A preset, a 文风 or regex that goes into the prompt brings no code of its own, but what it tells the model shapes
    // what the model writes, a reply with a page in it too (第五次复核 Q1, the player's choice 2026-12-05): said as it is.
    // A regex set or a preset may build a page itself (a display regex): that is code for a page, held with its scripts off
    // (第六次复核 T6). A 文风 is words for the model only.
    const promptNote = item.promptCode?.count ? el('p', { class: 'muted', text: t`这里有些文字可能让模型写出带脚本的界面。` }) : null
    const unreviewed = () => item.badge?.thirdParty ? el('p', { class: 'muted', text: t`这个源的内容没有经过 CicaTavern 的审核：装之前可以先看看它让模型写什么。` }) : null
    if (!item.scripts && (promptNote || ['preset', 'style', 'regex'].includes(item.type))) {
      return el('div', { class: 'ws-block' }, [
        el('h3', { text: t`脚本` }),
        promptNote,
        ['preset', 'style', 'regex'].includes(item.type) ? el('p', {
          class: 'muted',
          text: item.type === 'style'
            ? t`不带会运行的脚本。它的提示词会影响模型写出什么，包括带界面的回复。`
            : t`不带会运行的脚本。它拼出或改过的界面默认不运行脚本，也不会自动连清单以外的地址；它的提示词会影响模型写出什么，包括带界面的回复。`,
        }) : null,
        unreviewed(),
      ])
    }
    if (!item.scripts) return null
    const uses = item.scripts.uses
    return el('div', { class: 'ws-block' }, [
      el('h3', { text: t`脚本` }),
      el('p', { class: 'muted', text: t`这个条目带 ${item.scripts.count} 段会运行的代码。能做的事：` }),
      el('ul', { class: 'ws-uses' }, (uses.length ? uses : ['?']).map(code => el('li', {}, [
        el('span', { text: USES()[code]?.[0] ?? (code === '?' ? t`扫描时没列出具体能力` : code) }),
        item.scripts.why[code] ? el('span', { class: 'muted', text: t` —— 作者说：${item.scripts.why[code]}` }) : null,
      ]))),
      el('p', { class: 'muted', text: item.scripts.hosts.length ? t`会连接：${item.scripts.hosts.join(t`、`)}` : t`不连接任何外部地址。` }),
      // 第九次复核 X6: a plugin that tells the model things or changes settings may have it write a page with a script.
      item.type === 'plugin' && uses.some(code => code === 'inject' || code === 'book') ? el('p', { class: 'muted', text: t`它能给模型加指示或改设定：模型可能照着写出带脚本的界面，这是已知限制。` }) : null,
      promptNote,
      promptNote ? unreviewed() : null,
    ])
  }

  /** A 配色's 详情: a few lines of the page in its light and dark colours, and what installing does. */
  function paletteBlock(item) {
    const mock = p => el('div', { class: 'ws-palette-mock', style: `background:${p.bg}` }, [
      el('div', { style: `background:${p.surface}` }, [
        el('p', { style: `color:${p.ink}`, text: t`雨下得正紧，她把伞往你这边偏了偏：` }),
        el('p', { style: `color:${p.lamp}`, text: t`「今晚怕是回不去了。」` }),
        el('p', { style: `color:${p.muted}`, text: t`次要文字 · 三分钟前` }),
        el('span', { class: 'ws-palette-btn', style: `background:${p.accent}`, text: t`发送` }),
      ]),
    ])
    return el('div', { class: 'ws-block' }, [
      el('h3', { text: t`配色` }),
      el('div', { class: 'ws-palette-mocks' }, [el('div', {}, [el('span', { class: 'muted small', text: t`浅色` }), mock(item.swatch.light)]), el('div', {}, [el('span', { class: 'muted small', text: t`深色` }), mock(item.swatch.dark)])]),
      el('p', { class: 'muted small', text: item.contains?.pictures ? t`带一张背景图。装上后放进「主题 → 我的配色」，不会自动换上；用的时候可以只用颜色。` : t`装上后放进「主题 → 我的配色」，不会自动换上。` }),
    ])
  }

  /** Which parts a 主题 dresses (plans/42), in words. */
  const themeParts = ({ theme }) => (theme?.ui && theme.vn ? t`界面和视觉小说` : theme?.ui ? t`应用界面` : theme?.vn ? t`视觉小说` : '')
  /** A 主题's 详情: what it changes, its ground and colours, and what installing does. */
  function themeBlock(item) {
    const { ui, vn } = item.theme ?? {}
    const chip = (label, colors) => el('span', { class: 'ws-theme-chip', style: `background:${colors[0]};color:${colors[1]};border-color:${colors[2]}`, text: label })
    return el('div', { class: 'ws-block' }, [
      el('h3', { text: t`主题` }),
      el('p', { text: [t`换的是：${themeParts(item)}`, vn ? t`视觉小说以「${LOOK_NAMES()[vn.base]}」为底子` : null, item.contains?.pictures ? t`带 ${item.contains.pictures} 张图` : null].filter(Boolean).join(t`；`) }),
      ui || vn?.colors ? el('div', { class: 'ws-theme-chips' }, [ui ? chip(t`浅色`, ui.light) : null, ui ? chip(t`深色`, ui.dark) : null, vn?.colors ? chip(t`视觉小说`, vn.colors) : null].filter(Boolean)) : null,
      el('p', { class: 'muted small', text: t`只有颜色、数值和图片，不带代码。装上后放进「主题 → 我的主题」，不会自动换上；可以只用其中一部分。` }),
    ].filter(Boolean))
  }

  /** What a mod changes on its card, a line each (详情 and 安装 preview). */
  function modChangeLines(item) {
    const c = item.modChanges
    return [
      c.add ? t`加 ${c.add} 条设定` : null,
      c.replace.length ? t`替换原卡的设定：${c.replace.join(t`、`)}` : null,
      c.off.length ? t`关掉原卡的设定：${c.off.join(t`、`)}` : null,
      c.openings ? t`加 ${c.openings} 个开场` : null,
      c.fields.length ? t`改原卡的文字：${c.fields.map(name => FIELD_NAMES()[name] ?? name).join(t`、`)}` : null,
      c.statusBar ? t`换掉状态栏` : null,
      c.regex ? t`加 ${c.regex} 条正则` : null,
      c.regexOff ? t`关掉原卡的 ${c.regexOff} 条正则` : null,
      c.scripts ? t`加 ${c.scripts} 个脚本` : null,
      c.scriptsOff ? t`关掉原卡的 ${c.scriptsOff} 个脚本` : null,
      c.parts.length ? t`加图片或规则：${c.parts.map(part => PART_NAMES()[part] ?? part).join(t`、`)}（同名的替换原卡的）` : null,
    ].filter(Boolean)
  }

  /** A mod's 详情: the card it is for, and what it changes there. */
  function modBlock(item) {
    const lines = modChangeLines(item)
    const card = item.for.sealed ? null : state.items.find(one => one.id === item.for.id)
    return el('div', { class: 'ws-block' }, [
      el('h3', { text: t`给哪张卡` }),
      el('div', { class: 'row' }, [
        el('span', { text: t`「${forNameOf(item)}」${item.for.version ? t`，适用 ${item.for.version}` : t`，各个版本都适用`}` }),
        card ? el('button', { type: 'button', class: 'btn small ghost', text: t`看这张卡`, onclick: () => browseDetail(card.id) }) : null,
      ]),
      card && card.author.handle === item.author.handle ? el('p', { class: 'muted small', text: t`这是原卡作者自己做的 mod。` }) : el('p', { class: 'muted small', text: t`这是别人给这张卡做的 mod，不是原卡作者做的。` }),
      el('h3', { text: t`会改什么` }),
      lines.length ? el('ul', {}, lines.map(line => el('li', { text: line }))) : el('p', { class: 'muted', text: t`没写改什么。` }),
      el('p', { class: 'muted small', text: MOD_ABOUT() }),
    ])
  }

  /** A card's 详情: the mods made for it. */
  /** A related item, small and on its side (a card's mods, what it needs): picture, name, a line about it. */
  function miniCard(item, note = '') {
    const installed = item.installed
    return el('button', { type: 'button', class: 'ws-mini', onclick: () => browseDetail(item.id) }, [
      thumbBox(item, 'ws-thumb mini'),
      el('span', { class: 'ws-mini-body' }, [
        el('span', { class: 'ws-mini-name' }, [el('strong', { text: item.name }), downloads.activeOf(item.id) ? downloads.taskChip(downloads.activeOf(item.id)) : installed ? el('span', { class: 'ws-chip', text: installed.status === 'update' ? t`可更新` : t`已安装` }) : null]),
        el('span', { class: 'ws-mini-meta', text: [note || TYPE_NAMES()[item.type], item.author.name].filter(Boolean).join(' · ') }),
        item.summary ? el('span', { class: 'ws-mini-summary', text: item.summary }) : null,
      ]),
    ])
  }

  /** 关联: a card's mods, and the items it needs that the workshop lists. */
  function relatedBlock(item) {
    const mods = item.type === 'card' ? state.items.filter(one => one.type === 'mod' && one.for.id === item.id) : []
    const needs = (item.needs ?? []).filter(need => need.kind === 'item').map(need => state.items.find(one => one.id === need.id)).filter(Boolean)
    const closed = item.type === 'card' && item.mods === false
    if (!mods.length && !needs.length && !closed) return null
    return el('section', { class: 'ws-block' }, [
      el('h3', { text: t`关联` }),
      needs.length ? el('p', { class: 'ws-sub', text: item.type === 'mod' ? t`装在这张卡上` : t`要一起装的` }) : null,
      needs.length ? el('div', { class: 'ws-minis' }, needs.map(one => miniCard(one))) : null,
      mods.length ? el('p', { class: 'ws-sub', text: t`给它做的 mod（${mods.length}）` }) : null,
      mods.length ? el('div', { class: 'ws-minis' }, mods.map(one => miniCard(one, one.author.handle === item.author.handle ? t`原作者做的 mod` : t`mod`))) : null,
      closed ? el('p', { class: 'muted small', text: t`作者不接受别人给这张卡做 mod。` }) : null,
    ])
  }

  /**
   * 喜欢 (第十二节 6): the official sources' items. Not logged in, the login opens first and the like is made after. Liked
   * here in this window, the number beside it moves at once on this device, and a quiet line says others see it within
   * the hour (the backend's hourly numbers).
   */
  function likeButton(item) {
    if (!item.badge.reviewed) return null
    const liked = state.likes?.has(item.id) ?? false
    const button = el('button', {
      type: 'button', class: `btn ws-like${liked ? ' on' : ''}`, 'aria-pressed': liked ? 'true' : 'false',
      title: t`喜欢数每小时更新一次，只影响「最受喜欢」这一种排序`,
      onclick: guard(() => requireLogin(async () => {
        if (state.likes === null) state.likes = new Set((await api('/api/workshop/likes').catch(() => ({ items: [] }))).items ?? [])
        const now = state.likes.has(item.id)
        await api(`/api/workshop/likes/${encodeURIComponent(item.id)}`, { method: now ? 'DELETE' : 'PUT' })
        if (item.counts) shiftLikes(item, now ? -1 : 1)
        if (now) state.likes.delete(item.id)
        else {
          state.likes.add(item.id)
          state.likedNow.add(item.id)
        }
        renderBody()
      })),
    }, [icon('heart'), el('span', { text: liked ? t`已喜欢` : t`喜欢` })])
    return liked && state.likedNow.has(item.id) ? el('span', { class: 'ws-like-wrap' }, [button, el('span', { class: 'ws-like-note', text: t`别人看到的喜欢数一小时内更新` })]) : button
  }

  // A shift made on the numbers it was made on: + or - one more, or back to none.
  function shiftLikes(item, by) {
    const was = state.likeShift.get(item.id)
    const total = (was && was.from === item.counts.likes ? was.by : 0) + by
    if (total) state.likeShift.set(item.id, { from: item.counts.likes, by: total })
    else state.likeShift.delete(item.id)
  }
  // The likes to show: the backend's, moved by mine made here while its numbers are still the ones they were made on.
  function likesShown(item) {
    const shift = state.likeShift.get(item.id)
    return shift && shift.from === item.counts.likes ? Math.max(0, item.counts.likes + shift.by) : item.counts.likes
  }

  // ─── 举报作品 (用户 2026-12-07) ──────────────────────────────────────
  // The official sources' items (成人源 too): logged in first, one reason (required), a note (optional, 500 at most). It goes
  // to the backend's queue for the owner; nothing is taken down by reports alone.

  const REPORT_REASONS = () => [['repost', t`搬运或侵权`], ['rating', t`分级不对`], ['explicit', t`无码或露骨的图片`], ['real-person', t`涉及真人`], ['script', t`恶意脚本`], ['other', t`其他`]]

  function itemReportButton(item) {
    return el('button', { type: 'button', class: 'btn small ghost ws-report-item', text: t`举报`, title: t`这个作品有问题：告诉工坊的管理员`, onclick: guard(() => requireLogin(() => askItemReport(item))) })
  }

  function askItemReport(item) {
    const box = el('dialog', { class: 'dialog ws-choice ws-report', 'aria-label': t`举报作品` })
    box.addEventListener('close', () => box.remove())
    const reasons = el('div', { class: 'ws-report-reasons', role: 'radiogroup', 'aria-label': t`举报原因（必选）` }, REPORT_REASONS().map(([value, label]) => el('label', { class: 'check-row' }, [el('input', { type: 'radio', name: 'ws-report-reason', value }), label])))
    const note = el('textarea', { rows: 3, maxlength: 500, placeholder: t`说明（可以不写，最多 500 字）：哪里有问题、原作在哪……` })
    const send = el('button', {
      type: 'button', class: 'btn primary', text: t`提交`, onclick: guard(async () => {
        const reason = reasons.querySelector('input:checked')?.value
        if (!reason) return toast(t`先选一个举报原因`)
        send.disabled = true
        try {
          await api(`/api/workshop/items/${encodeURIComponent(item.id)}/report`, { method: 'POST', body: { reason, note: note.value } })
        } finally {
          send.disabled = false
        }
        box.close()
        toast(t`收到了，我们会尽快看`)
      }),
    })
    box.append(
      el('h2', { text: t`举报「${item.name}」` }),
      el('p', { class: 'muted small', text: t`交给工坊的管理员看，不会自动下架。同一个作品再报一次，只会换成这次写的原因和说明。每天最多举报 5 个作品。` }),
      el('h3', { text: t`原因（必选）` }),
      reasons,
      el('h3', { text: t`说明` }),
      note,
      el('div', { class: 'ws-actions' }, [el('button', { type: 'button', class: 'btn', text: t`取消`, onclick: () => box.close() }), send]),
    )
    document.body.append(box)
    box.showModal()
  }

  function actionButton(item) {
    const task = downloads.activeOf(item.id)
    if (task) return downloads.taskButton(task)
    if (item.installed) {
      if (item.installed.status === 'update') return el('button', { type: 'button', class: 'btn primary', text: t`更新`, onclick: event => runUpdate(item.id, { button: event.currentTarget }) })
      return el('button', { type: 'button', class: 'btn', text: t`已安装 · 查看`, onclick: () => { state.tab = 'installed'; go(null) } })
    }
    return el('button', { type: 'button', class: 'btn primary', text: t`安装…`, disabled: !item.installable, onclick: item.type === 'extension' ? () => installExtension(item.id) : () => go({ kind: 'preview', id: item.id }) })
  }

  /** 安装… on an extension: the extensions' own window (what it is, what it uses, one button), fed from here. */
  const installExtension = guard(async id => {
    const p = await api(`/api/workshop/items/${encodeURIComponent(id)}/preview`)
    if (p.blocks.length) throw Object.assign(new Error(p.blocks[0].text), { status: 400 })
    const { item } = p
    ;(await extensions()).installItem({
      item, replaces: p.replaces, size: size(p.size),
      also: [...p.deps.map(dep => t`一起装：${TYPE_NAMES()[dep.type]}「${dep.name}」${dep.version}`), ...p.conflicts.map(c => t`和已装的「${c.name}」不能同时用。装上后两个都在，由你决定停用哪个；应用不会替你停用。`)],
    }, async ({ device, snapshot }) => {
      const done = await withDownload(null, id, ticket => api(`/api/workshop/items/${encodeURIComponent(id)}/install`, { method: 'POST', body: { device, snapshot, replaceOther: Boolean(p.replaces), ticket } }))
      if (done) await afterChange(done.installed.map(one => one.type).filter(type => type !== 'extension'))
      return done
    })
  })

  /** Label and value pairs as a grid of facts (a value: text, or what to put there). */
  const facts = pairs => el('dl', { class: 'ws-facts' }, pairs.filter(pair => pair && pair[1]).flatMap(([label, value]) => [el('dt', { text: label }), typeof value === 'string' ? el('dd', { text: value }) : el('dd', {}, [value])]))

  /**
   * 贡献者: 名字（做了什么）、…; one with a workshop handle, on an official source's item, links to that author's page.
   * Not on the helpers' own pages (they were not asked).
   */
  function creditsLine(item) {
    const parts = []
    item.credits.forEach((one, i) => {
      if (i) parts.push(t`、`)
      parts.push(one.handle && item.badge.reviewed
        ? el('button', { type: 'button', class: 'btn-link', text: one.name, title: t`作者主页：@${one.handle}`, onclick: () => go({ kind: 'author', handle: one.handle }) })
        : el('span', { text: one.name }))
      if (one.role) parts.push(t`（${one.role}）`)
    })
    return el('span', { class: 'ws-credits-line' }, parts)
  }

  // An item's author: the list says the handle when the author chose no name (format.mjs), shown as @handle then.
  const authorLine = author => authorName(author.name !== author.handle ? author.name : '', author.handle)

  /** Its preview pictures, each a button that shows it large (blurred ones: the first press shows them, as before). */
  function previewButtons(item) {
    const sources = item.previews.map(path => picture({ source: item.source, path }))
    return sources.map((src, i) => el('button', {
      type: 'button', class: 'ws-preview-open', 'aria-label': t`看第 ${i + 1} 张预览图的大图`,
      onclick: guard(async () => {
        if (blurred(item)) return
        const { openPictures } = await import('/workshop-pictures.js')
        openPictures({ el, sources, at: i, title: item.name })
      }),
    }, [el('img', { src, alt: '', loading: 'lazy', onerror: event => event.target.closest('button')?.remove() })]))
  }

  async function detailView(id) {
    const item = await api(`/api/workshop/items/${encodeURIComponent(id)}`)
    // What I liked, read once (nothing when not logged in).
    if (state.likes === null && item.badge.reviewed) state.likes = new Set((await api('/api/workshop/likes').catch(() => ({ items: [] }))).items ?? [])
    const terms = item.terms
    // An official source's author: their 头像 before the name (plans/19 第十三节 4), once their profile has come.
    const author = item.badge.reviewed
      ? el('span', { class: 'ws-author-line' }, [community.authorAvatar(item.author.handle, authorLine(item.author), 'small'), el('button', { type: 'button', class: 'btn-link', text: authorLine(item.author), title: t`作者主页`, onclick: () => go({ kind: 'author', handle: item.author.handle }) })])
      : el('span', { text: authorLine(item.author) })
    const stats = [
      t`${item.version} · ${day(item.updatedAt)}`,
      item.counts ? t`装了 ${num(item.counts.installs)} 次` : null,
      item.counts ? t`${num(likesShown(item))} 人喜欢` : null,
    ].filter(Boolean).join(' · ')
    const extended = item.type === 'extension' ? await extensionBlock(item) : null
    return el('div', { class: 'ws-detail' }, [
      el('header', { class: 'ws-hero' }, [
        thumbBox(item, 'ws-thumb hero'),
        el('div', { class: 'ws-hero-main' }, [
          el('h2', { class: 'ws-hero-title', text: item.name }),
          el('p', { class: 'ws-hero-by' }, [
            el('span', { class: 'ws-type', text: TYPE_NAMES()[item.type] }),
            t`作者 `, author, el('span', { class: 'ws-dot', 'aria-hidden': 'true', text: '·' }),
            el('span', { text: t`来自 ${item.sourceName || t`官方工坊`}` }),
          ]),
          badges(item, { long: true }),
          item.summary ? el('p', { class: 'ws-hero-summary', text: item.summary }) : null,
          el('div', { class: 'ws-hero-actions' }, [actionButton(item), likeButton(item), el('span', { class: 'ws-hero-stats', text: stats })]),
          item.installable || item.installed ? null : el('ul', { class: 'ws-blocks' }, item.blocks.map(block => el('li', { text: blockText(block) }))),
        ]),
      ]),
      item.revoked ? el('p', { class: 'ws-note bad', text: t`已从工坊下架：${REVOKE_NAMES()[item.revoked.reason]}。${item.revoked.note}` }) : null,
      item.previews.length ? el('div', { class: `ws-previews${blurred(item) ? ' blur' : ''}`, ...(blurred(item) ? { title: t`点一下显示`, onclick: reveal(item) } : {}) }, previewButtons(item)) : null,
      item.description ? el('section', { class: 'ws-block' }, [el('h3', { text: t`介绍` }), el('p', { class: 'ws-text', text: item.description })]) : null,
      item.type === 'mod' ? modBlock(item) : null,
      item.type === 'palette' ? paletteBlock(item) : null,
      item.type === 'theme' ? themeBlock(item) : null,
      extended,
      relatedBlock(item),
      el('section', { class: 'ws-block' }, [
        el('h3', { text: t`版本和内容` }),
        facts([
          [t`当前版本`, t`${item.version}（${day(item.updatedAt)}）`],
          [t`这次改了`, item.changes],
          item.older.length ? [t`还能退回`, item.older.map(one => one.version).join(t`、`)] : null,
          [t`大小`, size(item.file.size)],
          [t`包里有`, containsText(item)],
          item.tokens.total ? [t`token 数`, t`常驻约 ${num(item.tokens.constant)}，全部约 ${num(item.tokens.total)}`] : null,
          [t`分级`, `${RATING_NAMES()[item.rating]}${item.ratingWhy.length ? t`（${item.ratingWhy.join(t`、`)}）` : ''}`],
          [t`分区`, ZONE_NAMES()[item.zone]],
          [t`语言`, item.language],
        ]),
      ]),
      el('section', { class: 'ws-block' }, [
        el('h3', { text: t`来源和许可` }),
        facts([
          [t`来源`, terms.source || t`没写`],
          item.authorSigned ? [t`作者签名`, t`已核对：这个版本是作者本人发的`] : null,
          [t`能否转载`, terms.repost ? t`可以` : t`不可以`],
          [t`能否改编`, terms.remix ? t`可以` : t`不可以`],
          [t`署名`, terms.credit ? t`转载或改编要署名` : t`不用署名`],
          terms.basedOn ? [t`改编自`, terms.basedOn] : null,
          item.credits?.length ? [t`贡献者`, creditsLine(item)] : null,
        ]),
      ]),
      proposals.detailBlock(item, { loggedIn: state.loggedIn }),
      el('section', { class: 'ws-block' }, [el('h3', { text: t`需要` }), needsBlock(item)]),
      scriptsBlock(item),
      item.badge.reviewed ? el('div', { class: 'ws-fine-row' }, [
        el('p', { class: 'muted small ws-fine', text: t`「已审核」的意思是审核时（${day(item.badge.reviewedAt)}）没发现问题，不是担保。` }),
        itemReportButton(item),
      ]) : null,
      // 评论 (第十三节): read when the page is open, without holding it up.
      community.commentsBlock(item),
    ])
  }

  async function previewView(id) {
    const p = await api(`/api/workshop/items/${encodeURIComponent(id)}/preview`)
    const item = p.item
    // A card's 世界书 and 正则集 it needs (with it, or here already): put on it once it is in, ticked; the player may
    // untick one (the player's choice, 2026-12-07).
    // One here already from another source is offered unticked (the server says: `ticked`, `fromName`).
    const onCard = new Set((p.attach ?? []).filter(one => one.ticked !== false).map(one => `${one.type}|${one.id}`))
    const attachOf = change => (p.attach ?? []).find(one => one.type === change.type && one.name === change.name) ?? null
    // What the lines say follows the box (the reviewer's 3-b on e1f3ca7): the line in 「会改动什么」 and the box's own.
    const depLine = (one, on) => (one.type === 'worldbook'
      ? on ? t`世界书列表里加一本「${one.name}」，会挂到「${item.name}」上` : t`世界书列表里加一本「${one.name}」，不挂到任何卡上`
      : on ? t`正则列表里加一个正则集「${one.name}」，会挂到「${item.name}」上` : t`正则列表里加一个正则集「${one.name}」，默认不挂到任何卡上`)
    const boxLine = (one, on) => (on ? t`${TYPE_NAMES()[one.type]}「${one.name}」会挂到「${item.name}」上` : t`${TYPE_NAMES()[one.type]}「${one.name}」不挂到「${item.name}」上`)
    const lines = new Map()
    const changeText = change => change.kind === 'replace'
      ? t`替换已有的${TYPE_NAMES()[change.type]}「${change.name}」${change.modified ? t`（本地改过，会先问你）` : ''}`
      : change.type === 'plugin' ? t`「插件」里加一个「${change.name}」：先关着，到 设置 → 更多 → 插件 里看过它能做什么再打开`
      : change.type === 'genre' ? t`「题材包」里加一个「${change.name}」：角色卡的「⋯」→ 游戏规则… → 快速配置 → 题材包里套用，不改任何卡`
      : change.type === 'look' ? t`「外观库」里加一套「${change.name}」：修改角色卡 → 状态栏 → 定制外观 → 外观库里换上`
      : change.type === 'palette' ? t`「主题 → 我的配色」里加一套「${change.name}」，不会自动换上`
      : change.type === 'theme' ? t`「主题 → 我的主题」里加一套「${change.name}」，不会自动换上`
      : change.kind === 'adopt' ? t`你自己导入的「${change.name}」和工坊里审核过的版本一模一样：mod 装在它上面，不另装一张`
      : change.type === 'mod' ? t`在角色卡「${forNameOf(item)}」上装 mod「${change.name}」，以后可以关掉或卸掉`
      : change.type === 'card' ? t`新增一张角色卡「${change.name}」`
        : change.type === 'worldbook' ? (change.type === item.type ? t`世界书列表里加一本「${change.name}」，挂到下面选的卡上` : depLine(change, Boolean(attachOf(change)) && onCard.has(`${change.type}|${attachOf(change).id}`)))
          : change.type === 'regex' ? (change.type === item.type ? t`正则列表里加一个正则集「${change.name}」，挂到下面选的卡上` : depLine(change, Boolean(attachOf(change)) && onCard.has(`${change.type}|${attachOf(change).id}`)))
            : t`${TYPE_NAMES()[change.type]}列表里加一项「${change.name}」`
    const blocked = p.blocks.length > 0
    // 正则集 and 世界书 work only on a card: which ones, chosen here (none is fine).
    const attaching = ATTACH_KINDS.includes(item.type) ? cardChecklist((await attachState()).cards) : null
    const here = () => dialog.open && state.view?.kind === 'preview' && state.view.id === id
    // Kept for 重试 in the 下载列表, with what was ticked here.
    const run = guard(async (button = el('button')) => {
      button.disabled = true
      button.textContent = t`正在下载和核对…`
      try {
        const done = await withDownload(button, id, ticket => answered(answers => api(`/api/workshop/items/${encodeURIComponent(id)}/install`, { method: 'POST', body: { ...answers, ticket } }), item.name, { modsOnly: true }))
        if (!done) {
          button.disabled = false
          button.textContent = t`安装`
          return
        }
        // The card's 世界书 and 正则集 ticked above: put on the card just installed, beside the cards they are on.
        const card = done.installed.find(one => one.id === id && one.type === 'card') ?? null
        const depsFailed = card ? await attachDeps(card.localId, p.attach ?? [], onCard, done.installed) : false
        if (depsFailed) toast(t`装好了，但它要用的世界书或正则集没能挂到「${item.name}」上：在「已安装」里再挂。`, 10000)
        // Put on the cards ticked above; installed is installed even if that fails (said, and offered again).
        const mine = done.installed.find(one => one.id === id && ATTACH_KINDS.includes(one.type)) ?? null
        const picked = mine ? attaching?.picked() ?? [] : []
        // An update in place keeps the cards it was already on.
        const before = mine ? (await attachState()).on.get(`${mine.type}|${mine.localId}`) ?? [] : []
        const ids = [...new Set([...before, ...picked])]
        const failed = picked.length ? await api(attachUrl(mine.type, mine.localId), { method: 'PUT', body: { ids } }).then(() => false, () => true) : false
        await afterChange(done.installed.map(one => one.type))
        if (mine && (failed || !ids.length)) toast(failed ? t`已安装「${item.name}」，但没能挂到卡上。` : t`已安装「${item.name}」。还没挂到卡上：挂上的卡才会用它。`, 10000, { action: { text: t`挂到卡上…`, run: guard(() => attachDialog(mine.type, mine.localId, item.name)) } })
        else toast(done.replaced === 'local' ? t`已安装「${item.name}」，替换了本地测试版` : picked.length ? t`已安装「${item.name}」，挂到了 ${ids.length} 张卡上` : t`已安装「${item.name}」`, 8000, { action: { text: t`撤销这次安装`, run: guard(undo) } })
        // Only while still on this page: the player may have gone to look at something else meanwhile.
        if (here()) go({ kind: 'detail', id })
      } catch (error) {
        button.disabled = false
        button.textContent = t`安装`
        if (!button.isConnected) throw error
        // 把这次错误发给作者: next to the button, once.
        if (!button.parentElement.querySelector('.ws-report')) button.after(Object.assign(community.reportButton(error.message, { action: 'install', id }), { className: 'btn small ghost ws-report' }))
        throw error
      }
    })
    installs.set(id, run)
    return el('div', { class: 'ws-preview' }, [
      el('h2', { text: t`安装「${item.name}」` }),
      el('div', { class: 'ws-block' }, [
        row(t`是什么`, `${TYPE_NAMES()[item.type]} · ${item.version}`),
        row(t`大小`, size(p.size)),
        row(t`来自`, item.sourceName || t`官方工坊`),
        el('div', { class: 'ws-row' }, [el('span', { class: 'ws-row-label', text: t`标识` }), badges(item, { long: true })]),
      ]),
      el('div', { class: 'ws-block' }, [el('h3', { text: t`会改动什么` }), el('ul', {}, p.changes.map(change => {
        const li = el('li', { text: changeText(change) })
        const one = change.kind === 'add' && change.type !== item.type ? attachOf(change) : null
        if (one) lines.set(`${one.type}|${one.id}`, li)
        return li
      }))]),
      (p.attach ?? []).length ? el('div', { class: 'ws-block ws-attach-pick ws-deps-attach' }, [
        el('h3', { text: t`它要用的` }),
        el('p', { class: 'hint', text: t`这张卡要用下面这些。勾着的装好后挂到「${item.name}」上；不想挂就取消勾选，以后在「已安装」里再挂。` }),
        ...p.attach.map(one => {
          const key = `${one.type}|${one.id}`
          const label = el('span', { text: boxLine(one, onCard.has(key)) })
          return el('label', { class: 'ws-cardpick' }, [
            el('input', {
              type: 'checkbox', checked: onCard.has(key), 'data-attach': key,
              onchange: event => {
                if (event.target.checked) onCard.add(key)
                else onCard.delete(key)
                label.textContent = boxLine(one, event.target.checked)
                const line = lines.get(key)
                if (line) line.textContent = depLine(one, event.target.checked)
              },
            }),
            label,
            one.fromName ? el('span', { class: 'muted small', text: t`（你装的这一份来自「${one.fromName}」，不是这张卡所在的源，所以默认不勾）` }) : null,
          ])
        }),
      ]) : null,
      attaching ? el('div', { class: 'ws-block ws-attach-pick' }, [
        el('h3', { text: t`挂到哪些卡上` }),
        el('p', { class: 'hint', text: item.type === 'regex' ? t`挂上的卡在对话里会用这个正则集。可以先不选，装好后在「已安装」里再挂。` : t`挂上的卡在对话里会读这本世界书。可以先不选，装好后在「已安装」里再挂。` }),
        attaching,
      ]) : null,
      item.type === 'mod' ? el('div', { class: 'ws-block' }, [el('h3', { text: t`这个 mod 在卡上会改什么` }), el('ul', {}, modChangeLines(item).map(line => el('li', { text: line })))]) : null,
      item.triedLocally ? el('p', { class: 'ws-note', text: t`本机装着它的本地测试版：装上工坊版会替换它，开关照旧。` }) : null,
      p.deps.length ? el('div', { class: 'ws-block' }, [el('h3', { text: item.type === 'mod' ? t`一起装的角色卡` : t`一起装的内容包` }), el('ul', {}, p.deps.map(dep => el('li', { text: t`${TYPE_NAMES()[dep.type]}「${dep.name}」${dep.version}，${size(dep.size)}` })))]) : null,
      p.conflicts.length ? el('div', { class: 'ws-block' }, [
        el('h3', { text: t`冲突` }),
        el('ul', {}, p.conflicts.map(c => el('li', { text: t`和已装的「${c.name}」不能同时用。装上后两个都在，由你决定停用哪个；应用不会替你停用。` }))),
      ]) : null,
      p.lacks.length ? el('div', { class: 'ws-block' }, [el('h3', { text: t`这些效果在你这里没有` }), el('ul', {}, p.lacks.map(code => el('li', { text: FEATURE_NAMES()[code] ?? code })))]) : null,
      scriptsBlock(item),
      blocked ? el('ul', { class: 'ws-blocks' }, p.blocks.map(block => el('li', { text: block.text }))) : null,
      item.scripts ? el('p', { class: 'muted small', text: item.type === 'plugin' ? t`这个插件只能做上面列出的事，联网请求只能发到上面列出的地址，别的会被拦下；「自己发送」「调用模型」「联网」用到时会先问你。` : item.type === 'mod' ? t`装上后，卡能做的事是原卡和 mod 合起来的；代码的联网请求只能发到列出的地址，「自己发送」「调用模型」「联网」用到时会先问你。不想让它运行，在卡的「⋯」里「关掉脚本」。` : t`这张卡的代码的联网请求只能发到上面列出的地址；「自己发送」「调用模型」「联网」用到时会先问你。不想让它运行，装好后在卡的「⋯」里「关掉脚本」。` }) : null,
      el('p', { class: 'muted small', text: t`装完后可以「撤销这次安装」一次，把这次加进来的东西全部拿掉。` }),
      el('div', { class: 'row ws-actions' }, [
        el('button', { type: 'button', class: 'btn ghost', text: t`返回`, onclick: () => go({ kind: 'detail', id }) }),
        // Come back to while it is being installed: how far it is, not a second 安装.
        downloads.activeOf(id) ? downloads.taskButton(downloads.activeOf(id), ' primary') : el('button', {
          type: 'button', class: 'btn primary', disabled: blocked,
          text: t`安装`,
          onclick: event => run(event.target),
        }),
      ]),
    ])
  }

  // ─── 挂到卡上 (the player's ask, 2026-12-06) ──────────────────────────
  // A 正则集 or a 世界书 does nothing until it is on a card. Installed from the workshop it is on none: the preview asks
  // which, and 已安装 says when it is on none yet, with a way to put it on.
  const ATTACH_KINDS = ['regex', 'worldbook']
  /**
   * A card just installed: the 世界书 and 正则集 it needs that were left ticked (`wanted`: `type|id`) put on it, where
   * they are already plus it. `attach`: the preview's; `installed`: what this install put in (their local ids).
   * → true when one could not be put on.
   */
  async function attachDeps(cardId, attach, wanted, installed) {
    let failed = false
    const state = attach.length ? await attachState() : null
    for (const one of attach) {
      if (!wanted.has(`${one.type}|${one.id}`)) continue
      const localId = one.localId ?? installed.find(record => record.id === one.id)?.localId
      if (!localId || state?.global.has(`${one.type}|${localId}`)) continue
      const ids = [...new Set([...(state?.on.get(`${one.type}|${localId}`) ?? []), cardId])]
      failed = (await api(attachUrl(one.type, localId), { method: 'PUT', body: { ids } }).then(() => false, () => true)) || failed
    }
    return failed
  }
  const attachUrl = (type, localId) => (type === 'regex' ? `/api/regex/sets/${encodeURIComponent(localId)}/cards` : `/api/worldbooks/${encodeURIComponent(localId)}/cards`)
  /** The player's cards, and for each installed 正则集 or 世界书 the cards it is on: { cards, on: Map(`type|localId` → ids) }. */
  async function attachState() {
    const [cards, regex, books] = await Promise.all([api('/api/cards').catch(() => []), api('/api/regex').catch(() => ({ sets: [] })), api('/api/worldbooks').catch(() => [])])
    const on = new Map()
    for (const set of regex.sets ?? []) on.set(`regex|${set.id}`, set.cardIds ?? [])
    for (const card of cards) for (const id of card.worldbookIds ?? []) on.set(`worldbook|${id}`, [...(on.get(`worldbook|${id}`) ?? []), card.id])
    // A 全局 世界书 is read by every card already.
    const global = new Set((Array.isArray(books) ? books : []).filter(book => book.global).map(book => `worldbook|${book.id}`))
    return { cards: cards.filter(card => card.id !== DIRECT_CARD), on, global }
  }
  /** Checkboxes of the player's cards (a long list scrolls and can be searched); `.picked()` → the ids ticked. */
  function cardChecklist(cards, picked = []) {
    const chosen = new Set(picked)
    const list = el('div', { class: 'ws-cardlist' })
    const draw = query => list.replaceChildren(...cards.filter(card => !query || card.name.toLowerCase().includes(query)).map(card => el('label', { class: 'ws-cardpick' }, [
      el('input', { type: 'checkbox', checked: chosen.has(card.id), onchange: event => (event.target.checked ? chosen.add(card.id) : chosen.delete(card.id)) }),
      el('span', { text: card.name }),
    ])))
    draw('')
    const box = el('div', { class: 'ws-cardchoose' }, [
      cards.length > 8 ? el('input', { type: 'search', class: 'ws-search', placeholder: t`按卡名找`, 'aria-label': t`按卡名找`, oninput: event => draw(event.target.value.trim().toLowerCase()) }) : null,
      cards.length ? list : el('p', { class: 'muted small', text: t`还没有角色卡。` }),
    ])
    box.picked = () => [...chosen]
    return box
  }
  /** Which cards a 正则集 or 世界书 from the workshop is on, changed in a small window. */
  async function attachDialog(type, localId, name) {
    const { cards, on } = await attachState()
    const choose = cardChecklist(cards, on.get(`${type}|${localId}`) ?? [])
    const box = el('dialog', { class: 'dialog ws-choice ws-attach' }, [
      el('h2', { text: t`「${name}」挂到哪些卡上` }),
      el('p', { class: 'hint', text: type === 'regex' ? t`挂上的卡在对话里会用这个正则集；没挂的卡不受影响。` : t`挂上的卡在对话里会读这本世界书；没挂的卡不受影响。` }),
      choose,
      el('div', { class: 'ws-actions' }, [
        el('button', { type: 'button', class: 'btn ghost', text: t`取消`, onclick: () => box.close() }),
        el('button', {
          type: 'button', class: 'btn primary', text: t`保存`, onclick: guard(async () => {
            await api(attachUrl(type, localId), { method: 'PUT', body: { ids: choose.picked() } })
            box.close()
            toast(choose.picked().length ? t`已挂到 ${choose.picked().length} 张卡上` : t`已从所有卡上摘下`)
            await onInstalled([type])
            renderBody()
          }),
        }),
      ]),
    ])
    box.addEventListener('close', () => box.remove())
    document.body.append(box)
    box.showModal()
  }

  // ─── installed ────────────────────────────────────────────────────────

  const statusClass = { latest: 'ok', update: 'accent', revoked: 'bad', modified: 'warn', missing: 'muted', gone: 'muted', local: 'warn' }

  /** 多选: a row is a tick, its name and its line; the whole of it is there to press. */
  function pickRow({ key, cls, thumb, name, chips, line }) {
    return el('label', { class: `ws-inst ws-pick-row${cls ? ` ${cls}` : ''}`, 'data-item': key }, [
      el('input', { type: 'checkbox', checked: state.picking.has(key), onchange: event => {
        if (event.target.checked) state.picking.add(key)
        else state.picking.delete(key)
        drawPickBar()
      } }),
      thumb,
      el('span', { class: 'ws-pick-text' }, [
        el('span', { class: 'ws-tile-name' }, [el('strong', { text: name }), ...chips]),
        line ? el('span', { class: `ws-fold-line ${line.tone}`, text: line.text }) : null,
      ].filter(Boolean)),
    ].filter(Boolean))
  }
  /** Under the list while picking: how many are ticked, 全选 for those shown, and 卸载. */
  function pickBar() {
    return el('div', { class: 'ws-pick-bar' }, [
      el('span', { class: 'ws-pick-count', role: 'status' }),
      el('button', { type: 'button', class: 'btn small ghost ws-pick-all', onclick: () => {
        const boxes = [...body.querySelectorAll('.ws-pick-row input')]
        const all = boxes.every(box => box.checked)
        for (const box of boxes) {
          box.checked = !all
          const { item } = box.closest('[data-item]').dataset
          if (all) state.picking.delete(item)
          else state.picking.add(item)
        }
        drawPickBar()
      } }),
      el('button', { type: 'button', class: 'btn small ghost', text: t`取消`, onclick: () => stopPicking() }),
      el('button', { type: 'button', class: 'btn small danger ws-pick-go', text: t`卸载…`, onclick: guard(async () => {
        if (await openUninstall([...state.picking])) stopPicking()
      }) }),
    ])
  }
  function drawPickBar(bar = body?.querySelector('.ws-pick-bar')) {
    if (!bar || !state.picking) return
    const boxes = [...(bar.parentElement?.querySelectorAll('.ws-pick-row input') ?? [])]
    bar.querySelector('.ws-pick-count').textContent = state.picking.size ? t`选了 ${state.picking.size} 项` : t`点一下选中`
    bar.querySelector('.ws-pick-all').textContent = boxes.length && boxes.every(box => box.checked) ? t`全不选` : t`全选`
    bar.querySelector('.ws-pick-go').disabled = !state.picking.size
  }
  function stopPicking() {
    state.picking = null
    renderBody()
  }
  const openUninstall = initUninstall({
    api, el, guard, showRow: id => showRow(id), typeName: type => TYPE_NAMES()[type],
    async done({ removed }, items) {
      for (const id of removed) state.picking?.delete(id)
      await afterChange([...new Set(items.filter(item => removed.includes(item.id)).map(item => item.type))])
      const binned = items.some(item => removed.includes(item.id) && BINNED.includes(item.type) && !item.adopted && !item.missing)
      toast(t`已卸载 ${removed.length} 项`, 6000, binned ? { action: { text: t`打开回收站`, run: openBin } } : {})
    },
  })

  /** A mod in 已安装, under its card (or on its own in 有更新 and the mod filter: `alone`): 开 / 关, its place, 更新, 卸载. */
  function modRow(mod, index, count, { alone = false } = {}) {
    const send = body => answered(answers => api(`/api/workshop/mods/${encodeURIComponent(mod.id)}`, { method: 'POST', body: { ...body, ...answers } }), mod.cardLabel, { modsOnly: true })
    const change = guard(async body => {
      if (await send(body)) await afterChange(['card'])
    })
    const missing = (mod.notes ?? []).filter(note => note.code === 'missing').map(note => note.title)
    const meta = [t`mod`, alone ? t`给「${mod.cardLabel ?? cardNameOf(mod.for)}」` : null, mod.version, mod.sourceName].filter(Boolean).join(' · ')
    return el('li', { class: 'ws-mod-li' }, [foldRow({
      key: mod.id,
      cls: `ws-mod${mod.enabled && mod.fits ? '' : ' off'}`,
      name: mod.name,
      chips: rowChips(mod),
      line: rowLine(mod, meta, !mod.fits ? { text: t`不适用现在这一版卡，先停着`, tone: 'warn' } : null),
      control: el('input', { type: 'checkbox', class: 'switch', checked: mod.enabled, title: mod.enabled ? t`关掉这个 mod` : t`打开这个 mod`, 'aria-label': t`启用「${mod.name}」`, onchange: event => change({ enabled: event.target.checked }) }),
      body: [
        el('div', { class: 'ws-tile-meta', text: meta }),
        !mod.fits ? el('p', { class: 'ws-inst-note warn', text: t`不适用现在装的这一版卡，先停着；卡换到它适用的版本会自动用上。` }) : null,
        mod.status === 'local' ? el('p', { class: 'ws-inst-note muted', text: t`从本机文件装的，没有经过审核，不会更新。改了文件就再装一次，会替换这一份。` }) : null,
        mod.wants ? el('p', { class: 'ws-inst-note warn', text: t`这个 mod 写的是给 ${mod.wants.range} 版本的，你装的是 ${mod.wants.have}` }) : null,
        missing.length ? el('p', { class: 'ws-inst-note muted', text: t`它要改的这些原卡里没有，跳过了：${missing.join(t`、`)}` }) : null,
        mod.revoked ? el('p', { class: 'ws-inst-note bad', text: t`已从工坊下架：${REVOKE_NAMES()[mod.revoked.reason]}。${mod.revoked.note}` }) : null,
        hasUpdate(mod) ? changesBlock(mod) : null,
        el('div', { class: 'ws-inst-actions' }, [
          downloads.activeOf(mod.id) ? downloads.taskButton(downloads.activeOf(mod.id), ' small primary') : hasUpdate(mod) ? el('button', { type: 'button', class: 'btn small primary', text: t`更新`, onclick: event => runUpdate(mod.id, { button: event.currentTarget }) }) : null,
          ignoreButton(mod),
          mod.back && !mod.revoked ? el('button', { type: 'button', class: 'btn small', text: t`退回 ${mod.back}`, onclick: event => runUpdate(mod.id, { back: true, button: event.currentTarget }) }) : null,
          !alone && count > 1 ? el('button', { type: 'button', class: 'btn small ghost', text: '↑', title: t`往前挪（后面的 mod 改同一处时以后面的为准）`, 'aria-label': t`往前挪`, disabled: index === 0, onclick: () => change({ move: -1 }) }) : null,
          !alone && count > 1 ? el('button', { type: 'button', class: 'btn small ghost', text: '↓', title: t`往后挪`, 'aria-label': t`往后挪`, disabled: index === count - 1, onclick: () => change({ move: 1 }) }) : null,
          !mod.revoked && !['gone', 'local'].includes(mod.status) ? el('button', { type: 'button', class: 'btn small ghost', text: t`详情`, onclick: () => browseDetail(mod.id) }) : null,
          el('button', { type: 'button', class: 'btn small ghost danger', text: t`卸载`, onclick: guard(() => removeItem(mod)) }),
        ]),
      ],
    })])
  }

  // ─── 已安装's rows: folded to one line by default (the player's ask, 2026-12-08) ──────────────────────
  // 「文字过多的插件/mod描述等我希望可以折叠只显示条目名且默认折叠」: each row is its name, its state and one short line;
  // a tap on it opens what it holds, full width under it. Which are open is kept while the page is open (not saved).
  const openRows = new Set()

  /**
   * A row that folds: its head (picture, name and chips, one short line, a switch when it has one, the chevron) opens
   * and folds it in place; nothing else is drawn again, so the focus stays where it is.
   */
  function foldRow({ key, tag = 'div', cls = '', thumb = null, name, chips = [], line = null, control = null, body = [] }) {
    if (state.picking) return pickRow({ key, cls, thumb, name, chips, line })
    const open = openRows.has(key)
    const bodyId = `ws-fold-${String(key).replace(/[^\w-]/g, '_')}`
    const row = el(tag, { class: `ws-inst ws-fold${open ? ' open' : ''}${cls ? ` ${cls}` : ''}`, 'data-item': key })
    const toggle = el('button', { type: 'button', class: 'ws-fold-toggle', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': bodyId }, [
      el('span', { class: 'ws-tile-name' }, [el('strong', { text: name }), ...chips]),
      line ? el('span', { class: `ws-fold-line ${line.tone}`, text: line.text }) : null,
    ])
    const fold = el('div', { class: 'ws-fold-body', id: bodyId }, [el('div', { class: 'ws-fold-inner' }, body.filter(Boolean))])
    fold.inert = !open
    const flip = () => {
      const now = !row.classList.contains('open')
      row.classList.toggle('open', now)
      toggle.setAttribute('aria-expanded', now ? 'true' : 'false')
      fold.inert = !now
      if (now) openRows.add(key)
      else openRows.delete(key)
    }
    // The head's own controls (its switch, a picture to show) do only their own thing.
    const head = el('div', { class: `ws-fold-head${thumb ? '' : ' no-thumb'}`, onclick: event => {
      if (event.target.closest?.('.switch, .ws-inst-switch, .ws-thumb.blur')) return
      flip()
    } }, [thumb, toggle, control, el('span', { class: 'ws-fold-chevron', 'aria-hidden': 'true', html: '<svg viewBox="0 0 20 20"><path d="m6 8 4 4 4-4"/></svg>' })])
    row.append(head, fold)
    return row
  }

  /** The chips by the name: its state, and 刚更新 when it was updated in this window. */
  const rowChips = item => [
    // The tab's mark, down to the row (the chip and the line say what it is).
    wantsUpdate(item) ? el('span', { class: 'ws-here', 'aria-hidden': 'true' }) : null,
    el('span', { class: `ws-chip ${hasUpdate(item) && !wantsUpdate(item) ? 'muted' : statusClass[item.status]}`, text: STATUS_NAMES()[item.status] }),
    state.justUpdated.has(item.id) ? el('span', { class: 'ws-chip ws-just', text: t`刚更新` }) : null,
  ]

  /**
   * The one line a folded row shows: what wants the player most (in its colour, so nothing that matters hides behind
   * the fold), else what it is. `extra`: a row's own (a mod not for this card's version, 还没挂到卡上, still trusted).
   */
  function rowLine(item, meta, extra = null) {
    if (item.badSource) return { text: t`它的源被官方标为恶意`, tone: 'bad' }
    if (item.revoked) return { text: t`已从工坊下架：${REVOKE_NAMES()[item.revoked.reason]}`, tone: 'bad' }
    if (extra?.tone === 'bad') return extra
    if (wantsUpdate(item)) return { text: t`有更新 ${item.version} → ${item.newer.version}`, tone: 'accent' }
    if (hasUpdate(item) && !extra) return { text: t`已忽略 ${item.newer.version}`, tone: 'muted' }
    return extra ?? { text: meta, tone: 'muted' }
  }

  /** 忽略这一版 on a row with a newer version, or 恢复提醒 once ignored: the marks and the button's dot follow at once. */
  function setIgnored(item, version) {
    const kept = ignoredUpdates()
    if (version) kept[item.id] = version
    else delete kept[item.id]
    try { localStorage.setItem(IGNORED_KEY, JSON.stringify(kept)) } catch {}
    countUpdates()
    renderBody()
  }
  const ignoreButton = item => (!hasUpdate(item) ? null : wantsUpdate(item)
    ? el('button', {
      type: 'button', class: 'btn small ghost ws-ignore', text: t`忽略这一版`, title: t`不再提醒这一版；以后有更新的版本照样提醒`, onclick: () => {
        setIgnored(item, item.newer.version)
        toast(t`不再提醒「${item.name}」的 ${item.newer.version}`, 6000, { action: { text: t`撤销`, run: () => setIgnored(item, null) } })
      },
    })
    : el('button', { type: 'button', class: 'btn small ghost ws-unignore', text: t`恢复提醒`, onclick: () => setIgnored(item, null) }))

  /** What the newer version changed, a block of its own: 1.0.0 → 1.1.0 and the author's words. */
  const changesBlock = item => el('div', { class: 'ws-changes' }, [
    el('div', { class: 'ws-changes-head' }, [el('span', { text: t`新版本` }), el('strong', { class: 'ws-version-arrow', text: `${item.version} → ${item.newer.version}` })]),
    el('p', { class: item.newer.changes ? '' : 'muted', text: item.newer.changes || t`没写改了什么` }),
  ])

  // ─── 开启和信任 in 已安装 (installedControls) ─────────────────────────────
  /** Each installed plugin, 正则集 and preset as its own window has it: item id → it. Read each time 已安装 is drawn. */
  async function controlsFound(items) {
    const here = type => items.filter(item => item.type === type && item.status !== 'missing')
    const [plugins, sets, presets, extended] = await Promise.all([
      here('plugin').length ? api('/api/plugins').catch(() => []) : [],
      here('regex').length ? api('/api/regex').then(list => list.sets ?? []).catch(() => []) : [],
      Promise.all(here('preset').map(item => api(`/api/presets/${encodeURIComponent(item.localId)}`).catch(() => null))),
      here('extension').length ? extensions().then(window => window.read()).then(view => view.items).catch(() => []) : [],
    ])
    const lists = { plugin: plugins, regex: sets, preset: presets, extension: extended }
    return new Map(items.map(item => [item.id, (lists[item.type] ?? []).find(one => one?.id === item.localId) ?? null]))
  }
  /** A plugin's switch in its row: 设置 → 插件's own way (plugins.js switchPlugin), then everything that shows it follows. */
  function pluginSwitch(plugin, switchPlugin) {
    const box = el('input', { type: 'checkbox', class: 'switch', checked: pluginRunnable(plugin), 'aria-label': t`启用「${plugin.name}」` })
    box.addEventListener('change', guard(async () => {
      const on = box.checked
      try {
        if (!(await switchPlugin(api, plugin, on))) return (box.checked = !on)
      } catch (error) {
        box.checked = !on
        throw error
      }
      toast(on ? t`已打开「${plugin.name}」：在所有对话里运行` : t`已关掉「${plugin.name}」`)
      await onInstalled(['plugin'])
      renderBody()
    }))
    return el('label', { class: `ws-inst-switch${pluginRunnable(plugin) ? ' on' : ''}`, title: pluginRunnable(plugin) ? t`关掉这个插件` : t`打开这个插件` }, [box, el('span', { text: pluginRunnable(plugin) ? t`开着` : t`关着` })])
  }
  /** The trust card of 设置 → 正则 / 预设 / 插件 (regex.js workshopTrustRow), asking first for what nobody reviewed. */
  function trustCard(item, trust, workshopTrustRow) {
    const changed = () => {
      dispatchEvent(new Event('agentTavernTrustChanged'))
      onInstalled([item.type])
    }
    return workshopTrustRow(el, trust.key, trust.print, changed, trustOptions(item, trust))
  }

  const stillTrusted = held => Boolean(held && trust?.trusted(held.key, held.print))
  /** An installed item's daily numbers, from the list as read (still listed by an official source). */
  const countsFor = id => state.items.find(one => one.id === id)?.counts ?? null

  async function installedView() {
    const data = state.installed ?? { items: [] }
    // A plugin's switch and the trust cards: the state as it is now, and the code that draws them (loaded only for these).
    const found = data.items.some(item => ['plugin', 'regex', 'preset', 'extension'].includes(item.type)) ? await controlsFound(data.items) : new Map()
    const controls = new Map(data.items.map(item => [item.id, installedControls(item, found.get(item.id))]))
    const kit = [...controls.values()].some(one => one.plugin || one.trust)
      ? await Promise.all([import('/regex.js'), import('/plugins.js')]).then(([regex, plugins]) => ({ workshopTrustRow: regex.workshopTrustRow, switchPlugin: plugins.switchPlugin })).catch(() => null)
      : null
    const { moreUses } = data.items.some(item => item.more) ? await extensionUses() : {}
    const extensionWindow = [...controls.values()].some(one => one.extension) ? await extensions() : null
    /** An extension's switch on this device, as its own window has it. */
    const extensionSwitch = found => el('label', { class: `ws-inst-switch${found.on ? ' on' : ''}`, title: t`只管这台设备` }, [extensionWindow.switchOf(found, { after: () => renderBody() }), el('span', { text: found.on ? t`开着` : t`关着` })])
    // 正则集 and 世界书: on which cards (they do nothing on none).
    const attach = data.items.some(item => ATTACH_KINDS.includes(item.type) && item.status !== 'missing') ? await attachState() : null
    const cardsOn = item => attach?.on.get(`${item.type}|${item.localId}`) ?? []
    // Not offered for what was taken down as malicious, or came from a source named malicious.
    const attachable = item => Boolean(attach) && ATTACH_KINDS.includes(item.type) && item.status !== 'missing' && item.revoked?.reason !== 'malicious' && !item.badSource && !attach.global.has(`${item.type}|${item.localId}`)
    const mods = data.items.filter(item => item.type === 'mod').sort((a, b) => a.order - b.order)
    const modsFor = id => mods.filter(mod => mod.for === id)
    const top = data.items.filter(item => item.type !== 'mod')

    // The strip on top (全部 · 有更新 · the kinds there are), and what it shows. 有更新 emptied (all updated): back to
    // 全部, said once; a kind with nothing left: 全部.
    const updates = data.items.filter(wantsUpdate)
    const kinds = KIND_ORDER.map(kind => [kind, data.items.filter(item => item.type === kind).length]).filter(([, n]) => n)
    if (state.installedFilter === 'update' && !updates.length) {
      state.installedFilter = 'all'
      state.allFresh = data.items.length > 0 && !data.items.some(hasUpdate)
    }
    if (updates.length) state.allFresh = false
    const fresh = state.allFresh
    if (state.installedFilter !== 'all' && state.installedFilter !== 'update' && !kinds.some(([kind]) => kind === state.installedFilter)) state.installedFilter = 'all'
    const filter = state.installedFilter
    const chip = (key, text) => el('button', {
      type: 'button', class: `ws-inst-filter${key === 'update' ? ' accent' : ''}`, 'aria-pressed': filter === key ? 'true' : 'false', 'data-filter': key,
      onclick: () => {
        state.installedFilter = key
        state.allFresh = false
        renderBody()
      },
    }, [key === 'update' ? el('span', { class: 'ws-here', 'aria-hidden': 'true' }) : null, text])
    const updateAllButton = updates.length > 1 || (filter === 'update' && updates.length)
      ? el('button', { type: 'button', class: 'btn small primary ws-update-all', text: t`全部更新（${updates.length}）`, title: t`不用再问的都更新；本地改过的、新版本能做的事变多的留着，一个个点`, onclick: guard(updateAll) })
      : null
    // Ticked, and gone since (another page's, or taken out here).
    if (state.picking) for (const id of [...state.picking]) if (!data.items.some(item => item.id === id)) state.picking.delete(id)
    const pickButton = data.items.length > 1 && !state.picking
      ? el('button', { type: 'button', class: 'btn small ghost ws-pick-start', text: t`多选`, title: t`勾选几项，一次卸载`, onclick: () => { state.picking = new Set(); renderBody() } })
      : null
    const strip = data.items.length ? el('div', { class: 'ws-inst-filterbar' }, [
      el('div', { class: 'ws-inst-filters', role: 'group', 'aria-label': t`筛选已安装` }, [
        chip('all', t`全部（${data.items.length}）`),
        updates.length ? chip('update', t`有更新（${updates.length}）`) : null,
        ...(kinds.length > 1 ? kinds.map(([kind, n]) => chip(kind, t`${TYPE_NAMES()[kind]}（${n}）`)) : []),
      ]),
      state.picking ? null : updateAllButton,
    ]) : null

    /** An item's row, with its card's mods under it unless they are shown on their own. */
    const itemRow = (item, withMods) => {
      const held = stillTrusted(controls.get(item.id).held)
      const loose = attachable(item) && !cardsOn(item).length
      const meta = [TYPE_NAMES()[item.type], item.version, item.label && item.label !== item.name ? t`本地叫「${item.label}」` : null, item.sourceName, ...countWords(countsFor(item.id))].filter(Boolean).join(' · ')
      return el('li', { class: 'ws-inst-group' }, [
        foldRow({
          key: item.id,
          thumb: thumbBox({ ...item, name: item.name, thumb: item.thumb?.path, source: item.thumb?.source }, 'ws-thumb small'),
          name: item.name,
          chips: rowChips(item),
          line: rowLine(item, meta, held ? { text: t`你仍然信任着它`, tone: 'bad' } : loose ? { text: t`还没挂到卡上`, tone: 'warn' } : null),
          control: kit && controls.get(item.id).plugin ? pluginSwitch(controls.get(item.id).plugin, kit.switchPlugin) : controls.get(item.id).extension ? extensionSwitch(controls.get(item.id).extension) : null,
          body: [
            el('div', { class: 'ws-tile-meta', text: meta }),
            item.revoked ? el('p', { class: 'ws-inst-note bad', text: t`已从工坊下架：${REVOKE_NAMES()[item.revoked.reason]}。${item.revoked.note}${item.revoked.reason === 'malicious' ? '' : t` 已装的照常能用，不再有更新。`}` }) : null,
            // Its source named malicious by the official 下架表: no updates from it; scripts and plugins off (设计稿第八节 5).
            item.badSource ? el('p', { class: 'ws-inst-note bad', text: t`这个源被官方标为恶意：${item.badSource.note || t`没写原因`}。不能再从它更新；卡的脚本和插件已关，要用得自己确认后再打开。` }) : null,
            // Text that may lead the model to write a page with a script (专门复核 W3, a known limit), read from its file.
            item.promptCode?.count ? el('p', { class: 'ws-inst-note muted', text: t`这里有些文字可能让模型写出带脚本的界面。` }) : null,
            hasUpdate(item) ? changesBlock(item) : null,
            hasUpdate(item) && item.more ? el('p', { class: 'ws-inst-note warn', text: t`新版本多用到：${moreUses(item.more).join(t`；`)}` }) : null,
            item.stale ? el('p', { class: 'ws-inst-note muted', text: t`清单已过期，下架的消息可能不是最新的。` }) : null,
            attachable(item) ? el('p', { class: `ws-inst-note${cardsOn(item).length ? ' muted' : ' warn'}`, text: cardsOn(item).length ? t`挂在 ${cardsOn(item).length} 张卡上` : t`还没挂到卡上：挂上的卡才会用它。` }) : null,
            controls.get(item.id).closed ? el('p', { class: 'ws-inst-note muted', text: controls.get(item.id).closed }) : null,
            held ? el('div', { class: 'ws-inst-note bad ws-held' }, [
              el('span', { text: t`你仍然信任着它（在设置里重新信任过）。` }),
              el('button', { type: 'button', class: 'btn small ghost', text: t`收回`, onclick: async () => {
                await trust.revoke(controls.get(item.id).held.key)
                dispatchEvent(new Event('agentTavernTrustChanged'))
                onInstalled([item.type])
                renderBody()
              } }),
            ]) : null,
            kit && controls.get(item.id).trust ? trustCard(item, controls.get(item.id).trust, kit.workshopTrustRow) : null,
            el('div', { class: 'ws-inst-actions' }, [
              downloads.activeOf(item.id) ? downloads.taskButton(downloads.activeOf(item.id), ' small primary') : hasUpdate(item) ? el('button', { type: 'button', class: 'btn small primary', text: t`更新`, onclick: event => runUpdate(item.id, { button: event.currentTarget }) }) : null,
              ignoreButton(item),
              item.back && !item.revoked ? el('button', { type: 'button', class: 'btn small', text: t`退回 ${item.back}`, onclick: event => runUpdate(item.id, { back: true, button: event.currentTarget }) }) : null,
              attachable(item) ? el('button', { type: 'button', class: `btn small${cardsOn(item).length ? ' ghost' : ' primary'}`, text: cardsOn(item).length ? t`改挂到哪些卡…` : t`挂到卡上…`, onclick: guard(() => attachDialog(item.type, item.localId, item.label || item.name)) }) : null,
              !item.revoked && item.status !== 'gone' ? el('button', { type: 'button', class: 'btn small ghost', text: t`详情`, onclick: () => browseDetail(item.id) }) : null,
              item.type === 'extension' ? el('button', { type: 'button', class: 'btn small ghost', text: t`管理`, title: t`设置 → 更多 → 扩展：退回、设置页、出错记录`, onclick: guard(async () => { dialog.close(); await (await extensions()).open() }) }) : null,
              item.type === 'card' && item.status !== 'gone' && state.items.some(one => one.type === 'mod' && one.for.id === item.id) ? el('button', { type: 'button', class: 'btn small ghost', text: t`找 mod`, onclick: () => { state.tab = 'browse'; state.quickKind = 'mod'; state.query = cardNameOf(item.id); state.view = null; render() } }) : null,
              el('button', { type: 'button', class: 'btn small ghost danger', text: t`删除`, onclick: guard(() => removeItem(item)) }),
            ]),
          ],
        }),
        withMods && item.type === 'card' && modsFor(item.id).length ? el('ul', { class: 'ws-mods' }, modsFor(item.id).map((mod, i, list) => modRow(mod, i, list.length))) : null,
      ])
    }
    // 全部 and a kind: as listed, a card's mods under it; 有更新 and mod: each on its own, a mod saying whose it is.
    const rows = filter === 'all' ? top.map(item => itemRow(item, true))
      : filter === 'update' ? updates.map(item => (item.type === 'mod' ? modRow(item, 0, 1, { alone: true }) : itemRow(item, false)))
        : filter === 'mod' ? mods.map(mod => modRow(mod, 0, 1, { alone: true }))
          : top.filter(item => item.type === filter).map(item => itemRow(item, filter === 'card'))

    const listed = el('div', { class: 'ws-list' }, [
      ...sourceNotes(),
      data.undo && !state.picking ? el('div', { class: 'ws-note row' }, [
        el('span', { text: t`刚才装了 ${data.undo.ids.length} 项。` }),
        el('button', { type: 'button', class: 'btn small', text: t`撤销这次安装`, onclick: guard(undo) }),
      ]) : null,
      // 从文件装 mod (plans/35 第三节 1): onto a card installed from the workshop, to try it before handing it in.
      (top.some(item => item.type === 'card') || pickButton) && !state.picking ? el('div', { class: 'row ws-actions ws-mod-file' }, [
        top.some(item => item.type === 'card') ? el('button', { type: 'button', class: 'btn small ghost', text: t`从文件装 mod…`, title: t`把本机的 .cicamod 装到它写的那张卡上试一试；装上的标「本地 · 未审核」`, onclick: pickModFile }) : null,
        pickButton,
      ].filter(Boolean)) : null,
      strip,
      fresh ? el('p', { class: 'ws-inst-fresh', text: t`都是最新的了` }) : null,
      data.items.length ? el('ul', { class: 'ws-installed ws-folds' }, rows) : emptyState({
        icon: 'box', title: t`还没有装过东西`, text: t`在「浏览」里找到喜欢的作品，点「安装…」，装好的会列在这里。`,
        actions: [el('button', { type: 'button', class: 'btn primary', text: t`去浏览`, onclick: () => { state.tab = 'browse'; state.view = null; render() } })],
      }),
      state.picking ? pickBar() : null,
    ])
    drawPickBar(listed.querySelector('.ws-pick-bar'))
    return listed
  }

  // ─── 源 (第九节、十.5) ──────────────────────────────────────────────────

  /** 成人内容's confirmation (十.5): true only on 我已成年. */
  function askAdult() {
    return new Promise(resolve => {
      const box = el('dialog', { class: 'dialog ws-choice' })
      const done = value => {
        box.close()
        box.remove()
        resolve(value)
      }
      box.addEventListener('cancel', event => {
        event.preventDefault()
        done(false)
      })
      box.append(
        el('h2', { text: t`打开成人内容` }),
        el('ul', {}, [
          el('li', { text: t`成人源里是 18+ 的内容（露骨的性描写）。` }),
          el('li', { text: t`我已成年，并且所在地区允许查看这类内容。` }),
          el('li', { text: t`成人源单独存放，部分网络可能连不上。` }),
        ]),
        el('div', { class: 'ws-choice-list' }, [
          el('button', { type: 'button', class: 'btn', text: t`我已成年，打开`, onclick: () => done(true) }),
          el('button', { type: 'button', class: 'btn primary', text: t`不打开`, onclick: () => done(false) }),
        ]),
      )
      document.body.append(box)
      box.showModal()
    })
  }

  /** 深渊区's own confirmation, once more after 成人内容's: true only on 我确认，开启. */
  function askAbyss() {
    return new Promise(resolve => {
      const box = el('dialog', { class: 'dialog ws-choice' })
      const done = value => {
        box.close()
        box.remove()
        resolve(value)
      }
      box.addEventListener('cancel', event => {
        event.preventDefault()
        done(false)
      })
      box.append(
        el('h2', { text: t`开启深渊区` }),
        el('ul', {}, [
          el('li', { text: t`深渊区和三个 NSFW 分区是同一套内容标准，放的是题材更重的作品（猎奇、血腥之类）。` }),
          el('li', { text: t`它的缩略图一律打码，点一下才显示，不管上面的打码开关。` }),
          el('li', { text: t`关掉成人内容时，深渊区也一起关；再开要再确认一次。` }),
        ]),
        el('div', { class: 'ws-choice-list' }, [
          el('button', { type: 'button', class: 'btn', text: t`我确认，开启`, onclick: () => done(true) }),
          el('button', { type: 'button', class: 'btn primary', text: t`不开启`, onclick: () => done(false) }),
        ]),
      )
      document.body.append(box)
      box.showModal()
    })
  }

  async function setSettings(body) {
    state.status = await api('/api/workshop/settings', { method: 'PUT', body })
    takeItems((await api('/api/workshop/catalog')).items)
    renderBody()
  }

  function sourceLine(source) {
    const what = source.adult ? t`成人源` : source.official ? t`官方工坊` : source.name || source.id
    const note = source.closed ? t`还没有开放` : source.error ? t`这次没读到：${source.error}` : source.read ? t`第 ${source.serial} 版，${day(source.updatedAt)} 更新` : t`还没读过`
    return el('li', { class: 'ws-inst' }, [
      el('div', { class: 'ws-inst-body' }, [
        // 官方 only on the official workshop: the 成人源 is not called that anywhere (the player's choice, 2026-12-07).
        el('div', { class: 'ws-tile-name' }, [el('strong', { text: what }), source.thirdParty ? el('span', { class: 'ws-badge muted', text: t`第三方 · 未审核` }) : source.adult ? null : el('span', { class: 'ws-badge ok', text: t`官方` })]),
        el('div', { class: `ws-tile-meta${source.error ? ' bad' : ''}`, text: note }),
        source.thirdParty ? el('div', { class: 'ws-tile-meta', text: t`地址：${source.address}　钥匙指纹：${source.print}` }) : null,
        source.bad ? el('p', { class: 'ws-inst-note bad', text: t`官方的下架表把这个源标为恶意：${source.bad.note || t`没写原因`}。建议删掉；从它装的东西删不删由你。` }) : null,
      ]),
      source.thirdParty ? el('div', { class: 'ws-inst-actions' }, [el('button', {
        type: 'button', class: 'btn small ghost danger', text: t`删掉`, onclick: guard(async () => {
          if (!confirm(t`删掉第三方源「${what}」？从它装的东西会留着。`)) return
          state.status = await api(`/api/workshop/sources/${encodeURIComponent(source.id)}`, { method: 'DELETE' })
          takeItems((await api('/api/workshop/catalog')).items)
          renderBody()
        }),
      })]) : null,
    ])
  }

  /** 源: the official source, 成人内容 and its 打码, the third-party sources and 添加源. */
  function sourcesView() {
    const status = state.status
    const link = el('input', { type: 'url', class: 'ws-search', placeholder: 'https://…/source.json#key=…', value: state.sourceLink ?? '', oninput: event => { state.sourceLink = event.target.value.trim() } })
    const found = state.sourceFound
    const add = guard(async adultConfirmed => {
      try {
        state.status = await api('/api/workshop/sources', { method: 'POST', body: { link: state.sourceLink, adultConfirmed, print: state.sourceFound?.print } })
      } catch (error) {
        if (error.needsAdult && !adultConfirmed) {
          if (await askAdult()) return add(true)
          return
        }
        throw error
      }
      state.sourceFound = null
      state.sourceLink = ''
      takeItems((await api('/api/workshop/catalog')).items)
      toast(t`已添加`)
      renderBody()
    })
    return el('div', { class: 'ws-list ws-sources' }, [
      el('h2', { text: t`源` }),
      el('p', { class: 'muted small', text: t`源就是一份签了名的内容清单。官方的源由 CicaTavern 的作者审核；第三方源是别人自己搭的。` }),
      el('ul', { class: 'ws-installed' }, status.sources.filter(source => !source.thirdParty).map(sourceLine)),
      status.adultOffered ? el('div', { class: 'ws-block ws-form' }, [
        el('h3', { text: t`成人内容` }),
        el('label', { class: 'check-row' }, [
          el('input', {
            type: 'checkbox', checked: status.adult, onchange: guard(async event => {
              const on = event.target.checked
              if (on && !(await askAdult())) {
                event.target.checked = false
                return
              }
              await setSettings(on ? { adult: true, adultConfirmed: true } : { adult: false })
            }),
          }),
          t`显示 18+ 内容（成人源，以及第三方源里的 18+ 条目）`,
        ]),
        el('label', { class: 'check-row' }, [el('input', { type: 'checkbox', checked: status.blur18, onchange: guard(event => setSettings({ blur18: event.target.checked })) }), t`18+ 的缩略图打码（点一下才显示）`]),
        // 深渊区: one more door, only with 成人内容 on (it goes off with it). Not open yet (format.mjs ABYSS_OPEN): its
        // switch shown, greyed out, 暂未开放.
        status.adult ? el('label', { class: `check-row ws-abyss${status.abyssAvailable === false ? ' muted' : ''}` }, [
          el('input', {
            type: 'checkbox', checked: status.abyss === true, disabled: status.abyssAvailable === false, onchange: guard(async event => {
              const on = event.target.checked
              if (on && !(await askAbyss())) {
                event.target.checked = false
                return
              }
              await setSettings(on ? { abyss: true, abyssConfirmed: true } : { abyss: false })
            }),
          }),
          t`显示深渊区（题材更重的 18+ 作品，缩略图一律打码）`,
          status.abyssAvailable === false ? el('span', { class: 'ws-chip muted', text: t`暂未开放` }) : null,
        ]) : null,
        el('p', { class: 'hint', text: t`默认关。打开时要确认已成年；成人源单独存放，地址打开时才向工坊后端要。` }),
      ]) : null,
      el('div', { class: 'ws-block' }, [
        el('h3', { text: t`第三方源（${status.sources.filter(source => source.thirdParty).length}/10）` }),
        el('ul', { class: 'ws-installed' }, status.sources.filter(source => source.thirdParty).map(sourceLine)),
        el('div', { class: 'row' }, [
          link,
          el('button', {
            type: 'button', class: 'btn small', text: t`查看`, onclick: guard(async () => {
              state.sourceFound = await api('/api/workshop/sources/inspect', { method: 'POST', body: { link: state.sourceLink } })
              renderBody()
            }),
          }),
        ]),
        el('p', { class: 'hint', text: t`粘贴源的链接（源的维护者给的，形如 https://…/source.json#key=钥匙指纹）。应用不推荐任何第三方源。` }),
        found ? el('div', { class: 'ws-block ws-add-source' }, [
          el('h3', { text: t`添加第三方源` }),
          row(t`名称`, found.name || t`（没写）`),
          row(t`维护者`, found.maintainer || t`（没写）`),
          row(t`地址`, found.base),
          row(t`钥匙指纹`, found.matched ? t`${found.print}（已和链接里的核对一致）` : t`${found.print}（链接里没带指纹，请向维护者核对这一串）`),
          found.adult ? row(t`分级`, t`含 18+：添加时要确认已成年，18+ 条目照样受「成人内容」开关管`) : null,
          found.bad ? el('p', { class: 'ws-note bad', text: t`官方的下架表把这个源标为恶意：${found.bad.note || t`没写原因`}` }) : null,
          el('p', { class: 'ws-note warn', text: t`这个源不是 CicaTavern 官方的。里面的内容由它的维护者负责，没有经过 CicaTavern 作者的审核，和 CicaTavern 作者无关。从这个源安装的角色卡，脚本默认是关着的。` }),
          el('div', { class: 'row ws-actions' }, [
            el('button', { type: 'button', class: 'btn ghost', text: t`不加了`, onclick: () => { state.sourceFound = null; renderBody() } }),
            el('button', { type: 'button', class: 'btn primary', text: t`添加`, onclick: () => add(false) }),
          ]),
        ]) : null,
      ]),
    ])
  }

  async function removeItem(item) {
    const name = item.label ?? item.name
    // What goes to the bin is not asked about, as in its own window: said after, with 撤销.
    const what = item.adopted ? t`「${item.name}」和你原来就有的一项相同，只去掉工坊的记录，不删它。`
      : item.type === 'mod' ? t`卸载 mod「${item.name}」？「${item.cardLabel}」会回到没装它的样子。`
      : item.type === 'plugin' ? t`删除插件「${name}」？localStorage 和所有对话的分批数据都会删除，请先在插件管理里导出。`
      // Said after, with 撤销, as in its own window.
      : item.type === 'extension' ? ''
      : BINNED.includes(item.type) ? '' : t`删除${TYPE_NAMES()[item.type]}「${name}」？`
    if (what && !confirm(what)) return
    const done = await answered(answers => api(`/api/workshop/installed/${encodeURIComponent(item.id)}`, { method: 'DELETE', body: answers }), item.cardLabel ?? item.name, { modsOnly: true })
    if (!done) return
    await afterChange([item.type])
    if (item.type === 'extension') return (await extensions()).sayDeleted(item.localId, name)
    if (done.changeId) return sayDeleted({ text: t`已删除「${name}」，在回收站里留 30 天。还原后是你自己的一份，不再收到工坊的更新`, changeId: done.changeId })
    toast(item.type === 'mod' ? t`已卸载「${item.name}」` : t`已删除「${item.name}」`)
  }

  /**
   * A request asked again with the player's answers: 本地改过 (`choice`), then code that can do more (`confirmMore`).
   * → its result, or null when the player said no.
   * @param modsOnly - stacking mods on a card again: only 覆盖 or not.
   */
  /**
   * While `work(ticket)` runs, `button` says how far its downloads have got (文件包 and mods, up to 500 MB, a
   * dependency's too: the server fetches them one at a time and tags each with the request's `ticket`), with 取消
   * beside it for the one under way. → what `work` gives.
   */
  async function withDownload(button, id, work) {
    const ticket = Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => byte.toString(16).padStart(2, '0')).join('')
    ownTickets.add(ticket)
    downloads.started()
    let running = true
    let seen = false
    // 取消, beside the button while it downloads (or waits for the one before it): stops it, and what it wrote goes.
    let cancel = null
    const watch = async () => {
      while (running) {
        await new Promise(resolve => setTimeout(resolve, 700))
        const one = running && button ? (await downloads.look(400)).downloads.find(entry => entry.ticket === ticket) : null
        if (!running) break
        // Downloaded: what is left is checking it and putting it in.
        if (!one) {
          if (seen) button.textContent = t`正在核对和安装…`
          cancel?.remove()
          cancel = null
          continue
        }
        seen = true
        // A size the listing does not give: how much has come, with no share of a whole.
        const share = one.total ? Math.floor((one.received / one.total) * 100) : 0
        button.textContent = one.waiting ? t`等前一个下载完…`
          : !one.total ? (one.itemId === id ? t`正在下载（已下 ${size(one.received)}）` : t`正在下载「${one.name}」（已下 ${size(one.received)}）`)
          : one.itemId === id ? t`正在下载 ${share}%（${size(one.received)} / ${size(one.total)}）` : t`正在下载「${one.name}」${share}%（${size(one.received)} / ${size(one.total)}）`
        // 取消 stops the download under way now (a dependency's, then the item's).
        if (cancel && cancel.dataset.download !== one.id) {
          cancel.remove()
          cancel = null
        }
        if (!cancel) {
          cancel = el('button', {
            type: 'button', class: 'btn small ghost', text: t`取消`, 'data-download': one.id,
            onclick: () => {
              cancel.disabled = true
              api(`/api/workshop/downloads/${encodeURIComponent(one.id)}/cancel`, { method: 'POST' }).catch(() => {})
            },
          })
          button.after(cancel)
        }
      }
    }
    watch()
    try {
      return await work(ticket)
    } catch (error) {
      // Stopped by the player: nothing to say but that.
      if (error.cancelled) {
        toast(t`已取消下载`)
        return null
      }
      throw error
    } finally {
      running = false
      cancel?.remove()
      // How it ended, in the list at once.
      downloads.look()
    }
  }

  async function answered(send, name, { isCard = false, modsOnly = false } = {}) {
    const answers = { choice: null, confirmMore: false, snapshot: true }
    for (;;) {
      try {
        return await send(answers)
      } catch (error) {
        if (error.needsChoice && !answers.choice) {
          answers.choice = await askChoice(name, isCard, modsOnly && error.modsOnly)
          if (!answers.choice) return null
        } else if (error.needsConfirm && !answers.confirmMore) {
          if (!(await askMore(name, error.more))) return null
          answers.confirmMore = true
        } else if (error.code === 'snapshot-failed' && answers.snapshot) {
          // An extension's: what its own window says when it is installed.
          if (!confirm(t`${error.message}。仍然更新的话，以后就不能退回到更新它之前。要继续吗？`)) return null
          answers.snapshot = false
        } else throw error
      }
    }
  }

  /** 从文件装 mod: a .cicamod picked here, sent as it is; what it asks (the card changed here, more its code can do) asked. */
  function pickModFile() {
    const input = el('input', { type: 'file', accept: '.cicamod', hidden: true })
    input.addEventListener('change', guard(async () => {
      const file = input.files[0]
      input.remove()
      if (file) await installModFile(file)
    }))
    document.body.append(input)
    input.click()
  }

  /** A .cicamod put on the card it names (picked above, or dropped on the window: app.js importFiles). */
  async function installModFile(file) {
    const send = async answers => {
      const query = new URLSearchParams({ name: file.name, ...(answers.choice ? { choice: answers.choice } : {}), ...(answers.confirmMore ? { confirmMore: '1' } : {}) })
      const res = await fetch(`/api/workshop/mods/file?${query}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-agent-tavern': '1' }, body: file })
      const sent = await res.json().catch(() => ({}))
      if (!res.ok) throw Object.assign(new Error(sent.error || t`请求失败（${res.status}）`), sent, { status: res.status })
      return sent
    }
    const done = await answered(send, file.name, { modsOnly: true })
    if (!done) return
    await afterChange(['card'])
    toast([t`已把「${done.installed.name}」装到「${done.installed.cardLabel}」上（本地 · 未审核）`, ...(done.notices ?? [])].join(t`。`), 10000)
  }

  /**
   * 全部更新: what was updated (from → to) and what was left with why, in a sheet, each a way to its row; just one
   * updated and nothing left, a toast.
   */
  async function updateAll() {
    downloads.started()
    const was = new Map((state.installed?.items ?? []).map(one => [one.id, one.version]))
    const fromUpdates = state.installedFilter === 'update'
    const { updated, skipped } = await api('/api/workshop/update-all', { method: 'POST', body: { except: (state.installed?.items ?? []).filter(one => hasUpdate(one) && !wantsUpdate(one)).map(one => one.id) } })
    for (const one of updated) state.justUpdated.add(one.id)
    await afterChange(['card', 'preset', 'style', 'worldbook', 'regex', 'plugin', 'mod', ...(updated.some(one => itemNamed(one.id)?.type === 'extension') ? ['extension'] : [])])
    // Nothing left to update from 有更新: 全部 with 「都是最新的了」, set here from the list just read, not by whichever
    // drawing comes first (a line of the sheet clicked before the list was drawn again put the strip on 全部 already).
    if (fromUpdates && !(state.installed?.items ?? []).some(wantsUpdate)) {
      state.installedFilter = 'all'
      state.allFresh = !(state.installed?.items ?? []).some(hasUpdate)
      if (state.tab === 'installed' && !state.view) renderBody()
    }
    if (!skipped.length && updated.length <= 1) return toast(updated.length ? t`「${updated[0].name}」已更新到 ${updated[0].version}` : t`没有更新`)
    updatedSheet(updated, skipped, was)
  }

  function updatedSheet(updated, skipped, was) {
    const why = { modified: t`本地改过`, more: t`能做的事变多了，要你点`, error: t`出错了` }
    const box = el('dialog', { class: 'dialog ws-choice ws-updated-sheet', 'aria-label': t`全部更新的结果` })
    box.addEventListener('close', () => box.remove())
    const line = (one, text, tone) => el('li', {}, [el('button', {
      type: 'button', class: `ws-updated-row ${tone}`, title: t`到它那一行`,
      onclick: () => {
        box.close()
        showRow(one.id)
      },
    }, [el('strong', { text: one.name }), el('span', { text })])])
    box.append(...[
      el('h2', { text: t`全部更新` }),
      updated.length ? el('h3', { text: t`已更新（${updated.length}）` }) : null,
      updated.length ? el('ul', { class: 'ws-updated-list' }, updated.map(one => line(one, `${was.get(one.id) ?? '?'} → ${one.version}${one.paused?.length ? t`（这些 mod 先停着：${one.paused.join(t`、`)}）` : ''}`, 'ok'))) : null,
      skipped.length ? el('h3', { text: t`留着没更（${skipped.length}）` }) : null,
      skipped.length ? el('ul', { class: 'ws-updated-list' }, skipped.map(one => line(one, why[one.why] ?? why.error, one.why === 'error' ? 'bad' : 'warn'))) : null,
      skipped.length ? el('p', { class: 'muted small', text: t`留着的到它那一行点「更新」，会问你怎么处理。` }) : null,
      el('div', { class: 'row ws-actions' }, [el('button', { type: 'button', class: 'btn primary', text: t`知道了`, onclick: () => box.close() })]),
    ].filter(Boolean))
    document.body.append(box)
    box.showModal()
  }

  /** An installed item's row in 已安装 (全部), opened, scrolled to and lit for a moment. */
  async function showRow(id) {
    state.tab = 'installed'
    state.view = null
    state.installedFilter = 'all'
    state.picking = null
    openRows.add(id)
    markTabs()
    await renderBody()
    const row = body?.querySelector(`.ws-fold[data-item="${CSS.escape(id)}"]`)
    if (!row) return
    row.scrollIntoView({ block: 'center' })
    row.classList.add('ws-flash')
    setTimeout(() => row.classList.remove('ws-flash'), 2400)
  }

  async function undo() {
    const extended = (state.installed?.undo?.ids ?? []).some(id => itemNamed(id)?.type === 'extension')
    const { removed } = await api('/api/workshop/undo', { method: 'POST' })
    await afterChange(['card', 'preset', 'style', 'worldbook', 'regex', ...(extended ? ['extension'] : [])])
    toast(t`已撤销，拿掉了 ${removed.length} 项`)
  }

/** A newer version's code can do more (plans/19 第八节 2.4): true to go on, false to stay on the one installed. */
  async function askMore(name, more) {
    // An extension's is what its author wrote and the review checked: nothing holds it to that, and nothing asks later.
    const uses = Array.isArray(more?.access)
    const { moreUses } = uses ? await extensionUses() : {}
    return new Promise(resolve => {
      const box = el('dialog', { class: 'dialog ws-choice' })
      const done = value => {
        box.close()
        box.remove()
        resolve(value)
      }
      box.addEventListener('cancel', event => {
        event.preventDefault()
        done(false)
      })
      box.append(
        el('h2', { text: uses ? t`「${name}」的新版本会多用到这些` : t`「${name}」的新版本能做的事变多了` }),
        el('ul', {}, uses ? moreUses(more).map(text => el('li', { text })) : [
          ...(more?.code ? [el('li', { text: t`带了脚本（现在的版本没有）` })] : []),
          ...(more?.uses ?? []).map(code => el('li', { text: USES()[code]?.[0] ?? code })),
          ...(more?.hosts ?? []).map(host => el('li', { text: t`连接 ${host}` })),
        ]),
        el('p', { class: 'muted small', text: uses ? t`审核时确认它会用到这些。应用没法强制限制扩展，不想要就留在现在的版本。` : t`更新后，你以前的选择都照旧；新多出来的会花钱或替你发送的事，第一次用到时再问你。` }),
        el('div', { class: 'ws-choice-list' }, [
          el('button', { type: 'button', class: 'btn', text: t`同意，更新`, onclick: () => done(true) }),
          el('button', { type: 'button', class: 'btn primary', text: t`留在现在的版本`, onclick: () => done(false) }),
        ]),
      )
      document.body.append(box)
      box.showModal()
    })
  }

  /** 本地改过: the player's choice, or null for 不更新. */
  function askChoice(name, isCard, modsOnly = false) {
    return new Promise(resolve => {
      const box = el('dialog', { class: 'dialog ws-choice' })
      const done = value => {
        box.close()
        box.remove()
        resolve(value)
      }
      box.addEventListener('cancel', event => {
        event.preventDefault()
        done(null)
      })
      if (modsOnly) {
        // The card is rebuilt from the version installed with its mods: what was changed here since cannot stay.
        box.append(
          el('h2', { text: t`「${name}」在本地改过` }),
          el('p', { text: t`装上 mod 之后你改过这张卡（文字或图片）。重新叠 mod 会把这些修改撤掉。` }),
          el('div', { class: 'ws-choice-list' }, [
            el('button', { type: 'button', class: 'btn', text: t`撤掉我的修改，继续`, onclick: () => done('overwrite') }),
            el('button', { type: 'button', class: 'btn primary', text: t`先不动`, onclick: () => done(null) }),
          ]),
        )
        document.body.append(box)
        box.showModal()
        return
      }
      box.append(
        el('h2', { text: t`「${name}」在本地改过` }),
        el('p', { text: t`装好之后你改过它。工坊的新版本要怎么处理？` }),
        el('div', { class: 'ws-choice-list' }, [
          el('button', { type: 'button', class: 'btn', text: t`覆盖我的修改`, onclick: () => done('overwrite') }),
          el('button', { type: 'button', class: 'btn', text: isCard ? t`装成一张新卡，留着我改的这张` : t`另装一份，留着我改的这份`, onclick: () => done('new') }),
          el('button', { type: 'button', class: 'btn primary', text: t`不更新`, onclick: () => done(null) }),
        ]),
      )
      document.body.append(box)
      box.showModal()
    })
  }

  const runUpdate = guard(async (id, { back = false, button = null } = {}) => {
    const item = state.installed?.items.find(one => one.id === id) ?? state.items.find(one => one.id === id)
    // Changed here (覆盖 / 新卡 / 不更新), then a version whose code can do more (同意 / 留在旧版): each asked once.
    let ticket = ''
    const send = answers => api(`/api/workshop/items/${encodeURIComponent(id)}/${back ? 'rollback' : 'update'}`, { method: 'POST', body: { ...answers, ticket } })
    const label = button?.textContent
    if (button) button.disabled = true
    let result
    try {
      result = await withDownload(button, id, given => {
        ticket = given
        return answered(send, item?.type === 'mod' ? item.cardLabel ?? item.name : item?.name ?? id, { isCard: item?.type === 'card', modsOnly: true })
      })
    } finally {
      if (button) {
        button.disabled = false
        button.textContent = label
      }
    }
    if (!result) return
    if (!back) state.justUpdated.add(id)
    await afterChange([result.installed.type])
    toast(back ? t`已退回 ${result.installed.version}` : t`已更新到 ${result.installed.version}`)
    // Mods not for the version the card is now: they wait, said once here.
    if (result.paused?.length) toast(t`这些 mod 不适用新版本，先停着：${result.paused.join(t`、`)}`, 8000)
  })

  async function afterChange(types) {
    setInstalled(await api('/api/workshop/installed'))
    takeItems((await api('/api/workshop/catalog')).items)
    // A mod changes its card.
    onInstalled(types.map(type => (type === 'mod' ? 'card' : type)))
    render()
  }

  /** An extension deleted, brought back or replaced by a file in its own window: the lists here follow. */
  async function installedElsewhere() {
    if (!state.installed) return
    setInstalled(await api('/api/workshop/installed'))
    const catalog = await api('/api/workshop/catalog?cached=1').catch(() => null)
    if (catalog?.items) takeItems(catalog.items)
    if (dialog.open) render()
  }

  /** 恶意 下架 of something installed: said once. */
  async function showWarnings() {
    const warnings = state.installed?.warnings ?? []
    if (!warnings.length) return
    const box = el('dialog', { class: 'dialog ws-choice' })
    box.append(
      el('h2', { class: 'bad', text: t`有装过的条目被标为恶意` }),
      ...warnings.map(w => el('div', { class: 'ws-block' }, [
        el('strong', { text: w.label ?? w.name }),
        el('p', { text: w.revoked ? w.revoked.note || REVOKE_NAMES().malicious : t`它的源被官方标为恶意：${w.badSource?.note || t`没写原因`}` }),
      ])),
      el('p', { text: t`应用没有删除任何东西。建议不要再用它们；要删的话在「工坊 → 已安装」里删。` }),
      el('div', { class: 'row ws-actions' }, [el('button', { type: 'button', class: 'btn primary', text: t`知道了`, onclick: () => box.close() })]),
    )
    box.addEventListener('close', () => box.remove())
    document.body.append(box)
    box.showModal()
    for (const w of warnings) await api(`/api/workshop/installed/${encodeURIComponent(w.id)}/seen`, { method: 'POST' }).catch(() => {})
    state.installed.warnings = []
  }

  // ─── the window ───────────────────────────────────────────────────────

  let body = null
  const community = initCommunity({ api, el, toast, guard, go: view => go(view), render: () => renderBody(), tile: item => tile(item), requireLogin: action => requireLogin(action), icon: name => icon(name), emptyState: options => emptyState(options), onFollowSeen: () => followDot(), onComments: id => commentsDrawn(id), editBadges: () => editBadges() })
  // 共同更新 (plans/19 第五节): 「提交更新…」 on an item's page; in 我的发布 the updates handed in, and its dot.
  const proposals = initProposals({
    api, el, toast, guard,
    askLogin: () => askLogin(() => renderBody()),
    openPublish: options => publish?.open(options),
    onReplaced: (type, localId) => onReplaced(type, localId),
    onInstalled: types => onInstalled(types),
    localLists: options => localLists(options),
    setDot: (kind, count) => setDot(kind, count),
    goMine: () => {
      state.tab = 'mine'
      state.view = null
      render()
    },
  })
  const medals = initBadges({ el, toast, guard })

  // ─── 需要登录的操作 (用户 2026-12-06) ──────────────────────────────────
  // 喜欢、评论、关注、举报、投票、投稿: not logged in, the login opens over where the player is; once logged in the action
  // goes on (the like is made, the comment sent); closed without logging in, nothing happens.

  /** The login over the page, then `then` (nothing when it is closed first). */
  function askLogin(then = null) {
    const sheet = el('dialog', { class: 'dialog ws-login-sheet', 'aria-label': t`登录` })
    let done = false
    const finish = () => {
      clearInterval(login.polling)
      if (sheet.open) sheet.close()
    }
    sheet.addEventListener('close', () => {
      clearInterval(login.polling)
      sheet.remove()
    })
    sheet.append(
      el('div', { class: 'ws-sheet-head' }, [
        el('h2', { text: then ? t`登录后继续` : t`登录` }),
        el('button', { type: 'button', class: 'btn small ghost ws-close', text: '×', title: t`关闭`, 'aria-label': t`关闭`, onclick: finish }),
      ]),
      loginPanel({
        sheet: true,
        onDone: guard(async () => {
          if (done) return
          done = true
          finish()
          community.forget()
          state.likes = null
          if (then) await then()
          renderBody()
        }),
      }),
    )
    document.body.append(sheet)
    sheet.showModal()
  }

  /** `action` now when logged in; else the login first, then it. A login that ran out on the way asks again. */
  async function requireLogin(action) {
    if (!(await community.me()).loggedIn) return askLogin(action)
    try {
      await action()
    } catch (error) {
      if (error.status !== 401) throw error
      community.forget()
      askLogin(action)
    }
  }

  // Icons drawn here (one stroke, the text's colour): the workshop's own few.
  const ICONS = {
    browse: '<path d="M4 5.5h5v5H4zM11 5.5h5v5h-5zM4 12.5h5v3H4zM11 12.5h5v3h-5z"/>',
    net: '<circle cx="10" cy="10" r="6.5"/><path d="M3.5 10h13M10 3.5c2.2 2 2.2 11 0 13M10 3.5c-2.2 2-2.2 11 0 13"/>',
    shield: '<path d="M10 3 4.5 5v4.6c0 3.5 2.4 6 5.5 7.4 3.1-1.4 5.5-3.9 5.5-7.4V5z"/><path d="m7.6 10 1.7 1.7 3.2-3.4"/>',
    heart: '<path d="M10 16s-6-3.6-6-8a3.3 3.3 0 0 1 6-1.9A3.3 3.3 0 0 1 16 8c0 4.4-6 8-6 8z"/>',
    user: '<circle cx="10" cy="7.2" r="3"/><path d="M4.5 16c.8-3 2.9-4.6 5.5-4.6s4.7 1.6 5.5 4.6"/>',
    key: '<circle cx="7" cy="10" r="3"/><path d="M10 10h6.5M14 10v2.5M16.5 10v2"/>',
    send: '<path d="M4 10 16 4l-4 12-2.5-5z"/><path d="m9.5 11 6.5-7"/>',
    bell: '<path d="M6 13V9a4 4 0 0 1 8 0v4l1.2 1.6H4.8zM8.5 16.5a1.6 1.6 0 0 0 3 0"/>',
    box: '<path d="m10 3 6 3v8l-6 3-6-3V6z"/><path d="m4 6 6 3 6-3M10 9v8"/>',
    link: '<path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.2-2.2a3 3 0 0 0-4.2-4.2l-.8.8M11.5 8.5a3 3 0 0 0-4.2 0l-2.2 2.2a3 3 0 0 0 4.2 4.2l.8-.8"/>',
    filter: '<path d="M3.5 6h13M6 10h8M8.5 14h3"/>',
    refresh: '<path d="M15.6 9.4A5.6 5.6 0 1 1 13.7 5.2"/><path d="M16 3.4v3.4h-3.4"/>',
    layers: '<path d="m10 3.5 6.5 3.2L10 10 3.5 6.7z"/><path d="m3.5 10 6.5 3.2 6.5-3.2M3.5 13.3 10 16.5l6.5-3.2"/>',
    close: '<path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/>',
    plus: '<path d="M10 4.5v11M4.5 10h11"/>',
    download: '<path d="M10 3.5v9M6.4 9.2 10 12.8l3.6-3.6M4 16.2h12"/>',
    search: '<circle cx="9" cy="9" r="5"/><path d="m13 13 3.5 3.5"/>',
    chat: '<path d="M4 4.5h12v8.6H9.4L6 16v-2.9H4z"/><path d="M7.4 8.8h.01M10 8.8h.01M12.6 8.8h.01"/>',
    megaphone: '<path d="M4 8.2h2.6L13 4.8v10.4L6.6 11.8H4z"/><path d="M6.6 11.8 7.6 15.5h1.8l-.6-3.2"/><path d="M15.5 8.2a2.4 2.4 0 0 1 0 3.6"/>',
  }
  const icon = name => el('span', { class: 'ws-icon', 'aria-hidden': 'true', html: `<svg viewBox="0 0 20 20">${ICONS[name] ?? ''}</svg>` })

  // ─── 下载列表 (web/workshop-downloads.js) ─────────────────────────────

  // An item's 安装 as its page was left (what was ticked on it), for 重试: id → run.
  const installs = new Map()
  // The tickets asked from this page: what follows them is done where they were asked (toasts, the lists read again).
  const ownTickets = new Set()
  const itemNamed = id => state.items.find(one => one.id === id) ?? state.installed?.items.find(one => one.id === id) ?? null
  const downloads = initDownloads({
    api, el, toast, guard, icon, size, dialog,
    itemOf: itemNamed,
    picture: item => thumbBox({ ...item, thumb: typeof item.thumb === 'string' ? item.thumb : item.thumb?.path, source: item.thumb?.source ?? item.source }, 'ws-thumb small'),
    openItem: id => (state.items.some(one => one.id === id) ? browseDetail(id) : (state.tab = 'installed', state.view = null, render())),
    retry: task => {
      if (task.kind !== 'install') return runUpdate(task.itemId, { back: task.kind === 'rollback' })
      if (itemNamed(task.itemId)?.type === 'extension') return installExtension(task.itemId)
      const again = installs.get(task.itemId)
      if (again) return again()
      state.tab = 'browse'
      state.view = { kind: 'preview', id: task.itemId }
      render()
    },
    onTurn: ended => {
      // One this page did not ask for (the app was loaded again since): what it changed is read here.
      for (const task of ended) if (task.kind === 'assets') onAssetTask(task)
      const strange = ended.filter(task => task.kind !== 'assets' && task.state === 'done' && !ownTickets.has(task.ticket))
      if (strange.length) return afterChange(['card', 'preset', 'style', 'worldbook', 'regex', 'plugin', 'mod', ...(strange.some(task => itemNamed(task.itemId)?.type === 'extension') ? ['extension'] : [])]).catch(() => {})
      if (!dialog.open || !state.status?.agreed) return
      // The install page keeps what is ticked on it; come back to, it shows the button of the one under way: drawn anew.
      if (state.view?.kind === 'preview') return body?.querySelector('.ws-task-btn') && ended.length ? renderBody() : null
      if (!state.view ? ['browse', 'installed'].includes(state.tab) : state.view.kind === 'detail') renderBody()
    },
    onShare: onDownloads,
  })

  function go(view) {
    state.view = view
    renderBody()
    body?.scrollTo?.(0, 0)
  }

  function browseDetail(id) {
    const view = { kind: 'detail', id }
    if (state.tab === 'browse') return go(view)
    state.tab = 'browse'
    state.quickKind = ''
    state.view = view
    render()
  }

  /**
   * The tab shown as current: none while a page the toolbar opens is up (发布作品, 源), which is no tab's; else the
   * tab. Marked again at each draw of the body (markTabs): going there and back draws only the body.
   */
  const activeTab = () => (['publish', 'sources'].includes(state.view?.kind) ? '' : state.tab)
  function markTabs() {
    for (const button of dialog?.querySelectorAll?.('.ws-tabs [data-tab]') ?? []) {
      const on = button.dataset.tab === activeTab()
      button.classList.toggle('active', on)
      button.setAttribute('aria-selected', on ? 'true' : 'false')
    }
    // A phone's search row and the floating 发布 are 浏览's own (我的发布 has its own 发布作品 block; the designer's call
    // 2026-12-07, the button lay over its text there). The stylesheet reads these.
    dialog?.classList?.toggle('ws-browsing', !state.view && state.tab === 'browse')
    dialog?.classList?.toggle('ws-fab-on', !state.view && state.tab === 'browse')
  }

  // A tool of the toolbar: its words on a computer; on a phone (≤600px) its icon, the words kept for the ear and the tests.
  const toolIcon = name => {
    const box = icon(name)
    box.classList.add('ws-tool-icon')
    return box
  }
  /** A phone's width (the designer's layout, 2026-12-07): the kinds on a strip, the filters in a sheet from the bottom. */
  const phone = () => globalThis.matchMedia?.('(max-width: 600px)').matches === true
  globalThis.matchMedia?.('(max-width: 600px)').addEventListener?.('change', () => {
    if (dialog.open && state.status?.agreed) renderBody()
  })
  function toggleFilters() {
    if (phone()) return openFilterSheet()
    state.showFilters = !state.showFilters
    renderBody()
  }

  function head() {
    // 关注 for everyone (it says how to start when logged out); 管理 only for a moderator (第十三节 3). On a phone the
    // tabs share the width evenly: 我的发布 says 我的 there (data-short, drawn by the stylesheet; the words stay).
    // What is new is marked on each tab and the 小喇叭 (drawDots).
    const tabs = [['browse', t`浏览`], ['installed', t`已安装`], ['following', t`关注`], ['mine', t`我的发布`, t`我的`], ...(state.moderator ? [['moderate', t`管理`]] : [])]
    const search = el('input', {
      type: 'search', class: 'ws-search', placeholder: t`搜名字、简介、标签、作者`, 'aria-label': t`搜索工坊`, value: state.query,
      oninput: event => {
        state.query = event.target.value
        if (state.view) state.view = null
        renderBody()
      },
    })
    const reading = state.busy || state.freshening
    return el('header', { class: 'ws-head' }, [
      // 创意工坊 on a phone, where the title has a row of its own (data-phone, drawn by the stylesheet).
      el('h2', { class: 'ws-title', text: t`工坊`, 'data-phone': t`创意工坊` }),
      el('nav', { class: 'ws-tabs', role: 'tablist' }, tabs.map(([key, text, short]) => el('button', {
        type: 'button', role: 'tab', class: activeTab() === key ? 'active' : '', 'aria-selected': activeTab() === key ? 'true' : 'false', 'data-tab': key, title: text,
        ...(short ? { 'data-short': short } : {}),
        onclick: guard(async () => {
          state.cameFrom = null
          state.aim = null
          state.tab = key
          state.quickKind = ''
          state.view = null
          // A login or logout in 我的发布 since: who I am read again.
          community.forget()
          // The tab at once, with what is known; what has changed since is read behind it and drawn only then.
          // 已安装 not read yet (the window is still opening): only its tab, not a list that says there is nothing.
          if (key === 'installed' && !state.installed) markTabs()
          else {
            renderBody()
            body?.scrollTo?.(0, 0)
          }
          const facts = () => JSON.stringify([key === 'installed' ? state.installed : null, state.moderator, state.loggedIn])
          const had = facts()
          // 已安装 says how things are now: changed here, deleted here, a newer version read since.
          if (key === 'installed') setInstalled(await api('/api/workshop/installed'))
          state.moderator = await community.isModerator()
          await readLogin()
          if (facts() !== had) render()
          readNotices()
        }),
      }, [el('span', { class: 'ws-tab-text', text }), TAB_DOTS[key] ? el('span', { class: 'ws-count-dot', 'data-dot': TAB_DOTS[key], ...(TAB_ALSO[key] ? { 'data-also': TAB_ALSO[key] } : {}), 'aria-hidden': 'true', hidden: true }) : null]))),
      el('div', { class: 'ws-tools' }, [
        search,
        el('button', { type: 'button', class: 'btn small ghost ws-filter-toggle', title: t`筛选和排序`, 'aria-label': t`筛选和排序`, onclick: toggleFilters }, [toolIcon('filter'), el('span', { class: 'ws-tool-text', text: t`筛选` }), el('span', { class: 'ws-filter-count', hidden: true })]),
        el('button', { type: 'button', class: 'btn small primary ws-publish-open', title: t`把自己的角色卡、插件或内容包发到工坊`, onclick: openPublish }, [icon('send'), el('span', { text: t`发布` })]),
        // On a phone the row has no room for one more: 我的发布 and the end of 浏览 have it there.
        el('a', { class: 'btn small ghost ws-discord-open', href: DISCORD, target: '_blank', rel: 'noopener noreferrer', title: t`Discord 服务器：求助、提意见、找卡、聊做卡`, 'aria-label': 'Discord' }, [toolIcon('chat'), el('span', { class: 'ws-tool-text', text: 'Discord' })]),
        el('button', { type: 'button', class: 'btn small ghost ws-sources-open', title: t`官方源、成人内容、第三方源`, 'aria-label': t`源`, onclick: () => go({ kind: 'sources' }) }, [toolIcon('layers'), el('span', { class: 'ws-tool-text', text: t`源` })]),
        el('button', { type: 'button', class: 'btn small ghost ws-refresh', title: t`刷新`, 'aria-label': reading ? t`刷新中…` : t`刷新`, disabled: reading, onclick: guard(() => load({ force: true })) }, [toolIcon('refresh'), el('span', { class: 'ws-tool-text', text: reading ? t`刷新中…` : t`刷新` })]),
        // 下载: what is being installed and updated, like a browser's (the user, 2026-12-19).
        downloads.toolbarButton(toolIcon),
        // 通知 (logged in only): a count of the unread on it, opened as a small panel under it (a phone's: from the bottom).
        state.loggedIn ? el('button', { type: 'button', class: 'btn small ghost ws-notices-open', title: t`通知`, 'aria-label': t`通知`, 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: guard(toggleNotices) }, [toolIcon('megaphone'), el('span', { class: 'ws-tool-text', text: t`通知` }), el('span', { class: 'ws-count-dot ws-bell-count', 'data-dot': 'notices', 'aria-hidden': 'true', hidden: true })]) : null,
        el('button', { type: 'button', class: 'btn small ghost ws-close', title: t`关闭`, 'aria-label': t`关闭`, onclick: () => dialog.close() }, [toolIcon('close'), el('span', { class: 'ws-tool-text', text: '×' })]),
      ]),
      // 浏览 on a phone: the kinds on a strip under the search, always in sight (drawBrowseBar).
      el('div', { class: 'ws-browsebar' }),
    ])
  }

  /**
   * The header's parts that follow the page: the filter button's count, and on a phone the kinds' strip (only drawn
   * there, so a computer has one row of kinds, in the list). The strip keeps where it was scrolled to.
   */
  function drawBrowseBar() {
    const count = state.status?.agreed ? activeFilters().length : 0
    const badge = dialog.querySelector('.ws-filter-count')
    if (badge) {
      badge.textContent = String(count)
      badge.hidden = !count
    }
    dialog.querySelector('.ws-filter-toggle')?.setAttribute('aria-label', count ? t`筛选和排序（${count} 项）` : t`筛选和排序`)
    const bar = dialog.querySelector('.ws-browsebar')
    if (!bar) return
    if (!phone() || state.tab !== 'browse' || state.view || !state.status?.agreed) return bar.replaceChildren()
    const left = bar.querySelector('.ws-kind-strip')?.scrollLeft ?? 0
    const strip = el('div', { class: 'ws-kind-strip' }, [choiceRow('kinds', t`种类`, browseKinds(state.status), TYPE_NAMES(), browseChoices().kinds)])
    bar.replaceChildren(strip)
    strip.scrollLeft = left
  }

  /** The filters in effect besides the kinds (those have their strip): each said short, and how to take it off. */
  function activeFilters() {
    const f = state.filters
    const out = []
    const zones = browseChoices().zones
    for (const key of browseZones(state.status)) {
      if (!zones[key]) continue
      out.push({
        text: zones[key] === 'hide' ? t`不看${ZONE_NAMES()[key]}` : ZONE_NAMES()[key],
        clear: () => {
          const next = { ...state.choices.zones }
          delete next[key]
          state.choices.zones = next
          saveChoices()
        },
      })
    }
    const sourceName = id => {
      const source = state.status?.sources.find(one => one.id === id)
      return source ? (source.adult ? t`成人源` : source.official ? t`官方工坊` : source.name || source.id) : id
    }
    const said = {
      rating: value => RATING_NAMES()[value] ?? value, source: sourceName, scripts: value => (value === 'no' ? t`没有脚本` : t`带脚本`),
      tag: value => `#${value}`, language: value => value, feature: value => t`需要${FEATURE_NAMES()[value] ?? value}`,
      installable: () => t`只看我能装的`, reviewed: () => t`只看已审核`,
    }
    for (const key of Object.keys(said)) {
      if (f[key]) out.push({ text: said[key](f[key]), clear: () => { f[key] = typeof f[key] === 'boolean' ? false : '' } })
    }
    return out
  }

  /** On a phone, above the list: the sort, then each filter in effect with its ×. */
  function activeLine() {
    const sorts = offeredSorts(state.lastComments)
    const sortName = (sorts.find(([key]) => key === state.sort) ?? sorts[0])[1]
    return el('div', { class: 'ws-active', role: 'group', 'aria-label': t`生效的筛选` }, [
      el('button', { type: 'button', class: 'ws-active-sort', text: sortName, title: t`筛选和排序`, onclick: openFilterSheet }),
      ...activeFilters().map(one => el('button', {
        type: 'button', class: 'ws-active-chip', title: t`去掉「${one.text}」`, 'aria-label': t`去掉「${one.text}」`,
        onclick: () => {
          one.clear()
          renderBody()
        },
      }, [el('span', { text: one.text }), el('span', { class: 'ws-active-x', 'aria-hidden': 'true', text: '×' })])),
    ])
  }

  /** 清除筛选: the kinds, the 分区, the filters and the search, all back to nothing (the sort stays). */
  function clearAllFilters() {
    state.filters = noFilters()
    state.choices = { kinds: {}, zones: {} }
    state.quickKind = ''
    state.query = ''
    saveChoices()
    const box = dialog.querySelector('.ws-head .ws-search')
    if (box) box.value = ''
    renderBody()
  }

  /**
   * 筛选和排序 on a phone (the designer's layout, 2026-12-07): a sheet from the bottom, each group's name above its
   * choices; 更多 as rows that open the same lists as on a computer; 看 N 个结果 closes it. The list behind follows each change.
   */
  function openFilterSheet() {
    document.querySelector('dialog.ws-sheet')?.close()
    const sheet = el('dialog', { class: 'dialog ws-sheet', 'aria-label': t`筛选和排序` })
    sheet.addEventListener('close', () => sheet.remove())
    // A tap on the dimmed page above it closes it.
    sheet.addEventListener('click', event => {
      if (event.target !== sheet) return
      const box = sheet.getBoundingClientRect()
      if (event.clientY < box.top || event.clientY > box.bottom || event.clientX < box.left || event.clientX > box.right) sheet.close()
    })
    const changed = () => {
      renderBody()
      draw()
    }
    function draw() {
      if (!state.status) return
      const f = state.filters
      const items = state.items
      const choices = browseChoices()
      const sorts = offeredSorts(state.lastComments)
      const sortNow = sorts.some(([key]) => key === state.sort) ? state.sort : 'updated'
      const chip = (text, on, onclick, more = {}) => el('button', { type: 'button', class: `ws-sheet-chip${on ? ' on' : ''}`, 'aria-pressed': String(on), text, onclick, ...more })
      const set = (key, value) => {
        f[key] = value
        changed()
      }
      // A row of 更多: its name, what it is now and an arrow; a tap opens the list (the select laid over the row).
      const pick = (label, value, options, onchange) => el('label', { class: 'ws-sheet-row' }, [
        el('span', { class: 'ws-sheet-name', text: label }),
        el('span', { class: 'ws-sheet-value', text: options.find(([key]) => key === value)?.[1] ?? options[0][1] }),
        el('span', { class: 'ws-sheet-arrow', 'aria-hidden': 'true', text: '›' }),
        select(value, options, onchange, label),
      ])
      const toggleRow = (text, input) => el('label', { class: 'ws-toggle' }, [el('span', {}, [el('strong', { text })]), input])
      const flag = key => el('input', { type: 'checkbox', class: 'switch', checked: f[key], onchange: event => set(key, event.target.checked) })
      const show15 = el('input', {
        type: 'checkbox', class: 'switch', checked: state.status.show15, onchange: guard(async event => {
          await api('/api/workshop/settings', { method: 'PUT', body: { show15: event.target.checked } })
          await load()
          draw()
        }),
      })
      const tags = [...new Set(items.flatMap(item => item.tags))].sort((a, b) => a.localeCompare(b, locale))
      const languages = [...new Set(items.map(item => item.language))]
      const features = [...new Set(items.flatMap(item => Object.keys(item.requires.features)))]
      const sources = state.status.sources.filter(source => !source.closed)
      const zoneNames = ZONE_NAMES()
      const count = shown(choices).length
      sheet.replaceChildren(
        el('div', { class: 'ws-sheet-head' }, [
          // The sheet opens on its title, not on 重置 (no ring on a button nobody chose).
          el('h2', { text: t`筛选和排序`, tabindex: '-1', autofocus: true }),
          el('button', {
            type: 'button', class: 'btn ghost ws-sheet-reset', text: t`重置`, onclick: () => {
              state.filters = noFilters()
              state.choices = { ...state.choices, zones: {} }
              saveChoices()
              state.sort = 'updated'
              try { localStorage.setItem(SORT_KEY, 'updated') } catch {}
              changed()
            },
          }),
        ]),
        el('div', { class: 'ws-sheet-body' }, [
          el('h3', { text: t`排序` }),
          el('div', { class: 'ws-sheet-chips', role: 'group', 'aria-label': t`排序` }, sorts.map(([key, text]) => chip(text, key === sortNow, () => {
            state.sort = key
            try { localStorage.setItem(SORT_KEY, key) } catch {}
            changed()
          }))),
          el('h3', { text: t`分区` }),
          el('div', { class: 'ws-sheet-chips', role: 'group', 'aria-label': t`分区` }, [
            chip(t`全部`, !Object.keys(choices.zones).length, () => {
              state.choices.zones = {}
              saveChoices()
              changed()
            }),
            ...browseZones(state.status).map(key => {
              const mode = choices.zones[key]
              const status = mode === 'only' ? t`只看这一项，再点一下改成不看` : mode === 'hide' ? t`不看这一项，再点一下恢复` : t`点一下只看这一项`
              const button = chip(mode === 'only' ? `✓ ${zoneNames[key]}` : mode === 'hide' ? `✕ ${zoneNames[key]}` : zoneNames[key], Boolean(mode), () => {
                state.choices.zones = cycleWorkshopFilter(state.choices.zones, key, choices.zones[key] ?? '')
                saveChoices()
                changed()
              }, { title: status, 'aria-label': `${zoneNames[key]} · ${status}` })
              if (mode === 'hide') button.classList.add('hide')
              return button
            }),
          ]),
          el('h3', { text: t`更多` }),
          el('div', { class: 'ws-sheet-list' }, [
            pick(t`分级`, f.rating, [['', t`全部分级`], ['all', RATING_NAMES().all], ['15', RATING_NAMES()[15]], ...(state.status.adult ? [['18', RATING_NAMES()[18]]] : [])], value => set('rating', value)),
            sources.length > 1 ? pick(t`来源`, f.source, [['', t`全部来源`], ...sources.map(source => [source.id, source.adult ? t`成人源` : source.official ? t`官方工坊` : source.name || source.id])], value => set('source', value)) : null,
            pick(t`脚本`, f.scripts, [['', t`有没有脚本都行`], ['no', t`没有脚本`], ['yes', t`带脚本`]], value => set('scripts', value)),
            tags.length ? pick(t`标签`, f.tag, [['', t`全部标签`], ...tags.map(tag => [tag, tag])], value => set('tag', value)) : null,
            languages.length > 1 ? pick(t`语言`, f.language, [['', t`全部语言`], ...languages.map(lang => [lang, lang])], value => set('language', value)) : null,
            features.length ? pick(t`需要的功能`, f.feature, [['', t`不限`], ...features.map(code => [code, FEATURE_NAMES()[code] ?? code])], value => set('feature', value)) : null,
            toggleRow(t`只看我能装的`, flag('installable')),
            toggleRow(t`只看已审核`, flag('reviewed')),
            toggleRow(t`显示 15+ 内容`, show15),
          ]),
        ]),
        el('div', { class: 'ws-sheet-foot' }, [el('button', { type: 'button', class: 'btn primary ws-sheet-done', text: t`看 ${count} 个结果`, onclick: () => sheet.close() })]),
      )
    }
    document.body.append(sheet)
    draw()
    sheet.showModal()
  }

  /** An empty page (the designer's layout, 2026-12-07): an icon, what is not here, why or what next, one or two buttons. */
  function emptyState({ icon: name = 'box', title, text = '', actions = [] }) {
    return el('div', { class: 'ws-empty-state' }, [
      icon(name),
      el('h3', { text: title }),
      text ? el('p', { text }) : null,
      actions.length ? el('div', { class: 'ws-empty-actions' }, actions) : null,
    ])
  }

  /** 浏览 with nothing to show: still reading; nothing in the sources (yet, or not read); or nothing left by the filters. */
  function browseEmpty() {
    if (state.busy) return el('p', { class: 'ws-empty', text: t`正在读工坊…` })
    const refresh = () => el('button', { type: 'button', class: 'btn', text: t`刷新`, onclick: guard(() => load({ force: true })) })
    if (state.items.length) return emptyState({ icon: 'search', title: t`没有符合筛选的作品`, text: t`换个关键词，或者去掉几项筛选看看。`, actions: [el('button', { type: 'button', class: 'btn primary', text: t`清除筛选`, onclick: clearAllFilters })] })
    if ((state.status?.sources ?? []).some(source => source.closed || (source.error && !source.read))) {
      return emptyState({ icon: 'net', title: t`还读不到工坊的作品`, text: t`看看上面的提示，网络好了以后点「刷新」。`, actions: [refresh()] })
    }
    return emptyState({ icon: 'box', title: t`工坊刚开张`, text: t`第一批作品还在审核，过几天再来看看。也可以把你的作品投进来。`, actions: [refresh(), el('button', { type: 'button', class: 'btn primary', text: t`发布作品`, onclick: openPublish })] })
  }

  function render() {
    if (!dialog.open) return
    // The 通知 panel open over the window stays open through it (the window drawn again while it reads what it reads at
    // opening, on a slow phone: the panel the player just opened went with it), put back under the new 小喇叭.
    const kept = [dialog.querySelector('.ws-notices-backdrop'), dialog.querySelector('.ws-notices-pop')]
    const downloadsBack = downloads.keep()
    const scrolled = kept[1]?.scrollTop ?? 0
    // A row's button with the focus: had again once the list is drawn (renderBody).
    refocus = focusMark() ?? refocus
    dialog.replaceChildren()
    drawnAs = shownFacts()
    // The first page is a short window of its own size; the workshop itself fills the window.
    dialog.classList.toggle('ws-intro-mode', !state.status?.agreed)
    if (!state.status?.agreed) {
      dialog.append(el('div', { class: 'ws-body' }, [intro()]))
      return
    }
    body = el('div', { class: 'ws-body' })
    // 发布 on a phone: a button floating at the bottom right of 浏览 (markTabs says when).
    const fab = el('button', { type: 'button', class: 'ws-fab', title: t`把自己的角色卡、插件或内容包发到工坊`, onclick: openPublish }, [icon('plus'), el('span', { text: t`发布` })])
    dialog.classList.toggle('ws-bell-on', Boolean(state.loggedIn))
    dialog.append(head(), body, fab)
    drawDots()
    // The player moving the page themselves: no longer moved to where a notice pointed.
    for (const move of ['wheel', 'touchmove', 'pointerdown', 'keydown']) body.addEventListener(move, () => { state.aim = null }, { passive: true })
    const bell = dialog.querySelector('.ws-notices-open')
    if (kept[1] && bell) {
      dialog.append(...kept.filter(Boolean))
      kept[1].scrollTop = scrolled
      placeNotices(kept[1], bell)
    }
    downloadsBack()
    renderBody()
  }

  let drawn = 0
  async function renderBody() {
    if (!body) return
    markTabs()
    drawBrowseBar()
    // Another page: 多选 is over.
    if (state.tab !== 'installed' || state.view) state.picking = null
    const ticket = ++drawn
    const back = state.view || atJump() ? el('button', { type: 'button', class: 'btn small ghost ws-back', 'data-back': '', text: t`← 返回`, onclick: () => (atJump() ? jumpBack() : go(state.view.kind === 'preview' ? { kind: 'detail', id: state.view.id } : null)) }) : null
    let content
    try {
      content = state.view?.kind === 'detail' ? await detailView(state.view.id)
        : state.view?.kind === 'preview' ? await previewView(state.view.id)
        : state.view?.kind === 'sources' ? sourcesView()
        : state.view?.kind === 'submissions' ? await submissionsView(state.view)
        : state.view?.kind === 'publish' ? await publishView()
        : state.view?.kind === 'author' ? await community.authorView(state.view.handle, [...state.items, ...state.sealed])
          : state.tab === 'installed' ? await installedView() : state.tab === 'mine' ? await mineView()
          : state.tab === 'following' ? await community.followingView([...state.items, ...state.sealed])
          : state.tab === 'moderate' ? await community.moderationView() : listView()
    } catch (error) {
      // 把这次错误发给作者 (第十二节 6): offered, never sent on its own.
      content = el('div', { class: 'ws-note bad' }, [el('p', { text: error.message }), community.reportButton(error.message, { view: state.view?.kind ?? state.tab, id: state.view?.id ?? null })])
    }
    if (ticket !== drawn) return
    keepPictures(body, content)
    // A row's button that had the focus (已安装's 展开) has it again in the list drawn anew (read again behind, on a
    // slow phone: the focus went to the page and a key on it did nothing).
    const mark = focusMark() ?? refocus
    refocus = null
    body.replaceChildren(...[back, content].filter(Boolean))
    aimNow()
    if (state.scrollBack !== undefined) {
      body.scrollTop = state.scrollBack
      state.scrollBack = undefined
    }
    if (mark) {
      const row = body.querySelector(`[data-item="${CSS.escape(mark.key)}"]`)
      ;(mark.toggle ? row?.querySelector('.ws-fold-toggle') : row)?.focus({ preventScroll: true })
    }
  }

  /** The page drawn anew keeps the pictures it already shows: made again, each was blank for a moment and all of it blinked. */
  function keepPictures(from, to) {
    if (!to?.querySelectorAll) return
    const had = new Map()
    for (const image of from.querySelectorAll('img[src]')) {
      const src = image.getAttribute('src')
      if (had.has(src)) had.get(src).push(image)
      else had.set(src, [image])
    }
    if (!had.size) return
    for (const image of to.querySelectorAll('img[src]')) {
      const kept = had.get(image.getAttribute('src'))
      const at = kept ? kept.findIndex(one => one.isEqualNode(image)) : -1
      if (at >= 0) image.replaceWith(kept.splice(at, 1)[0])
    }
  }

  /** The row whose button (已安装's 展开) or which itself has the focus in the window: { key, toggle }, or null. */
  let refocus = null
  function focusMark() {
    const had = document.activeElement
    if (!had || !dialog.contains(had)) return null
    const row = had.closest('[data-item]')
    const toggle = had.classList.contains('ws-fold-toggle')
    return row && (toggle || had === row) ? { key: row.dataset.item, toggle } : null
  }

  /**
   * @param type - temporarily filter 浏览 to this kind (从工坊找 in that kind's window).
   * @param filter - 已安装's strip to start on ('update': opened from the button's dot for updates).
   * @param aim - the part of the page to bring into view (aimNow); notices - with the 小喇叭's panel open.
   */
  async function open({ type = '', tab = '', filter = '', aim = null, notices = false } = {}) {
    state.quickKind = KIND_ORDER.includes(type) ? type : ''
    state.installedFilter = filter || 'all'
    state.picking = null
    state.allFresh = false
    state.tab = tab || (!state.quickKind && ['installed', 'mine'].includes(state.tab) ? state.tab : 'browse')
    state.view = null
    state.cameFrom = null
    state.aim = aim
    if (!dialog.open) {
      state.unlocksShown.clear()
      // A new window: what the last one said while open is gone (its close event may come after this).
      state.justUpdated.clear()
      state.likedNow.clear()
      dialog.showModal()
      // What was read before at once, not the page the window was closed on, and then only what has changed.
      drawnAs = ''
      if (state.status?.agreed && state.installed) render()
    }
    // Authors' pictures and names read again once a window's opening (kept while it is open: 关注 and the pages reuse them).
    community.forgetProfiles()
    state.submissionNames = null
    state.submissionList = null
    state.status = await api('/api/workshop')
    // The 创作者工具包's links (plans/35), kept apart: the catalog's answers take the place of status.
    state.creatorKit = state.status.creatorKit ?? null
    // Logged in (the login kept here, no connection): the toolbar's 小喇叭.
    if (state.status.agreed) await readLogin()
    else state.loggedIn = false
    if (shownFacts() !== drawnAs) render()
    if (!state.status.agreed) return
    readNotices().then(() => (notices && dialog.open ? openNotices() : null)).catch(() => {})
    // A new level or achievement not yet seen: its dot (logged in only; nothing asked otherwise). Here, not at the app's
    // start: the backend is reached only once the window is open (the release check on 7dbcef5).
    community.me().then(who => (who.loggedIn ? Promise.all([readCreator(), proposals.readCount()]) : null)).catch(() => {})
    downloads.watch()
    await load()
    freshen()
    readLastComments()
  }

  /** 最近回复's times, once each time the window opens; not read, that sort is not offered this time. */
  async function readLastComments() {
    const answer = await api('/api/workshop/last-comments').catch(() => null)
    const had = JSON.stringify(state.lastComments && [...state.lastComments])
    state.lastComments = answer?.items && typeof answer.items === 'object' ? new Map(Object.entries(answer.items)) : false
    if (JSON.stringify(state.lastComments && [...state.lastComments]) === had) return
    if (dialog.open && state.tab === 'browse' && !state.view) renderBody()
  }

  /**
   * Opened, the window shows what was kept at once; when the last read is over an hour old the sources are read again
   * behind it (the player's ask, 2026-12-06) and the list, the 已安装 marks (更新、下架) and the dot follow. A page with
   * something being filled in (the install preview, 发布) keeps what is on it until the player moves on.
   */
  async function freshen() {
    if (state.busy || state.freshening) return
    state.freshening = true
    refreshLabel()
    try {
      const fresh = await api('/api/workshop/refresh-if-stale', { method: 'POST' })
      if (!fresh.refreshed) return
      state.status = fresh
      takeItems(fresh.items)
      setInstalled(await api('/api/workshop/installed'))
      followDot()
      if (dialog.open && !['preview', 'publish'].includes(state.view?.kind)) renderBody()
      await showWarnings()
    } catch {
      // Not read this time: what was kept stays, and 刷新 is there.
    } finally {
      state.freshening = false
      refreshLabel()
    }
  }
  /** The 刷新 button says when the window is reading the sources behind the list. */
  function refreshLabel() {
    const button = dialog.querySelector('.ws-refresh')
    if (!button) return
    const reading = state.busy || state.freshening
    const words = reading ? t`刷新中…` : t`刷新`
    const text = button.querySelector('.ws-tool-text')
    if (text) text.textContent = words
    else button.textContent = words
    button.setAttribute('aria-label', words)
    button.disabled = reading
  }

  /** At the start: a malicious 下架 of something installed is told even if the workshop is not opened. */
  async function checkAtStart() {
    // The server reads the sources again only with something installed, 启动时检查下架 on and a day gone by.
    setInstalled(await api('/api/workshop/start', { method: 'POST' }))
    await showWarnings()
    // The authors I follow have something new since I looked: a dot on the button, from what is kept here only (cached:
    // no source read, as the settings promise for the window closed; the release check on 7dbcef5).
    const catalog = await api('/api/workshop/catalog?cached=1').catch(() => null)
    if (catalog?.items) {
      takeItems(catalog.items)
      await readLogin()
    }
    // A new level or achievement: asked of the backend when the window opens (open), not at every start.
  }

  // ─── what is new, and where (the user, 2026-12-10) ──────────────────────
  // 「让红点能够追踪到是哪一块的红点，点击哪里可以消掉」: each of the four has its mark where it is dealt with, the same
  // number on the workshop button's dot (onDot), and goes on its own: 有更新 by updating or 忽略这一版, 关注 once its page
  // shows them, a notice once its line has been in view, an unlock once its card has. The window's own marks and the
  // button's dot are one number (setDot), so neither outlives the other.
  const TAB_DOTS = { installed: 'updates', following: 'follow', mine: 'creator' }
  // A tab's mark may add up more than its own (我的发布: new unlocks, and the updates handed in that wait for me).
  const TAB_ALSO = { mine: 'proposals' }
  const DOT_WORDS = { updates: n => t`${n} 个有更新`, follow: n => t`${n} 个新作品`, notices: n => t`${n} 条未读`, creator: n => t`${n} 个新的等级或成就`, proposals: n => t`${n} 份更新提交等你处理` }
  function setDot(kind, count) {
    state.dots[kind] = count
    onDot(count, kind)
    drawDots()
  }
  function drawDots() {
    for (const mark of dialog?.querySelectorAll?.('.ws-count-dot') ?? []) {
      const kinds = [mark.dataset.dot, ...String(mark.dataset.also ?? '').split(',')].filter(kind => DOT_WORDS[kind])
      const count = kinds.reduce((sum, kind) => sum + (state.dots[kind] ?? 0), 0)
      mark.textContent = count > 9 ? '9+' : count ? String(count) : ''
      mark.hidden = !count
      // For the ear, and for a pointer resting on it: what the number is.
      const button = mark.closest('button')
      if (!button) continue
      const name = button.querySelector('.ws-tab-text, .ws-tool-text').textContent
      const words = count ? t`${name}（${kinds.filter(kind => state.dots[kind]).map(kind => DOT_WORDS[kind](state.dots[kind])).join(t`，`)}）` : name
      button.setAttribute('aria-label', words)
      button.title = words
    }
  }
  /** Opened from the workshop button: one thing new, there at once; more than one, on 浏览, each marked to go through. */
  function openLit() {
    const lit = Object.keys(state.dots).filter(kind => state.dots[kind])
    if (!lit.length) return open()
    if (lit.length > 1) return open({ tab: 'browse' })
    return open({ updates: { tab: 'installed', filter: 'update' }, follow: { tab: 'following' }, notices: { tab: 'browse', notices: true }, creator: { tab: 'mine', aim: { at: '.ws-creator' } }, proposals: { tab: 'mine', aim: { at: '.ws-proposals' } } }[lit[0]])
  }
  /** New items of followed authors since 关注 was last looked at; logged out, 关注 shows none, so none are new. */
  function followDot() {
    setDot('follow', state.loggedIn ? community.followNews(state.items).length : 0)
  }
  /** Who I am now (kept on this device, no connection). Logged out: what was the account's is no longer new. */
  async function readLogin() {
    state.loggedIn = Boolean((await community.me().catch(() => null))?.loggedIn)
    if (!state.loggedIn) {
      state.creator = null
      creatorDot()
      setDot('notices', 0)
      setDot('proposals', 0)
    }
    followDot()
  }
  function countUpdates() {
    const items = state.installed?.items ?? []
    setDot('updates', items.filter(wantsUpdate).length)
    // An ignored version is not marked on its card in the list either.
    onListed(items.map(item => (item.status === 'update' && !wantsUpdate(item) ? { ...item, status: 'latest' } : item)), state.installed?.same ?? [])
  }

  /**
   * `seen(nodes)` with those of `nodes` that have been in view in `root` (not merely drawn), a few at a time: most of one
   * in view, or, one taller than `root` (a 2000-character reason), most of `root` filled by it.
   */
  function whenSeen(root, nodes, seen) {
    if (!nodes.length) return
    if (!globalThis.IntersectionObserver) return seen(nodes)
    let batch = []
    let timer = null
    const watch = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const fills = entry.rootBounds && entry.intersectionRect.height >= entry.rootBounds.height / 2
        if (!entry.isIntersecting || (entry.intersectionRatio < 0.6 && !fills)) continue
        watch.unobserve(entry.target)
        batch.push(entry.target)
      }
      if (!batch.length || timer) return
      timer = setTimeout(() => {
        timer = null
        const now = batch
        batch = []
        seen(now)
      }, 150)
      // Told at each hundredth: how much of a tall one is in view changes by little of its own height.
    }, { root, threshold: Array.from({ length: 101 }, (_, i) => i / 100) })
    for (const node of nodes) watch.observe(node)
  }

  // ─── to a place in the window, and back ──────────────────────────────
  const placeKey = () => `${state.tab}|${state.view?.kind ?? ''}|${state.view?.id ?? state.view?.focus ?? ''}`
  const atJump = () => state.cameFrom?.at === placeKey()
  /** To `tab` and `view` from where a notice was opened; ← 返回 there goes back, the page where it was. */
  function jump({ tab, view = null, aim = null }) {
    const from = atJump() ? state.cameFrom : { tab: state.tab, view: state.view, quickKind: state.quickKind, top: body?.scrollTop ?? 0 }
    Object.assign(state, { tab, view, quickKind: '', aim })
    state.cameFrom = { ...from, at: placeKey() }
    render()
  }
  function jumpBack() {
    const { tab, view, quickKind, top } = state.cameFrom
    Object.assign(state, { tab, view, quickKind, cameFrom: null, aim: null, scrollBack: top })
    render()
  }
  /**
   * The part `state.aim` names brought into view and lit: { at: selector, first?: selector of the very thing in it }.
   * Parts come one by one (the backend's later), so again as each comes, until all have (`last`) or the player moves.
   */
  function aimNow(last = false) {
    const aim = state.aim
    if (!aim || !body) return
    const very = aim.first && body.querySelector(aim.first)
    const node = very || body.querySelector(aim.at)
    if (!node) return
    node.scrollIntoView({ block: node.matches(aim.at) ? 'start' : 'center' })
    // Lit once it is what was meant: not the whole part while the very thing in it is still to come.
    if ((very || !aim.first || last) && (!aim.lit?.isConnected || aim.lit !== node)) {
      aim.lit = node
      node.classList.add('ws-flash')
      setTimeout(() => node.classList.remove('ws-flash'), 2400)
    }
    // The window still reads what it reads at opening: drawn again after, and aimed again then.
    if (last && !state.busy) state.aim = null
  }
  function commentsDrawn(id) {
    if (state.view?.kind !== 'detail' || state.view.id !== id || !state.aim?.comments) return
    const { first } = state.aim
    if (first && !state.busy && !body.querySelector(first)) toast(t`那条评论已经不在了，这里是评论区。`)
    aimNow(true)
  }

  function setInstalled(data) {
    state.installed = data
    // Named malicious since: trusted no more, and the chat drawn again with its pages held.
    const redraw = () => dispatchEvent(new Event('agentTavernTrustChanged'))
    if (trust && untrustMarked(data.items, trust, redraw)) redraw()
    // What trust goes by may have changed with it (a 下架 read): the page reads the server's marks again.
    dispatchEvent(new Event('agentTavernWorkshopListed'))
    countUpdates()
  }

  /** 在工坊里查看 (a card's ⋯): its details, or 已安装 when the workshop no longer lists it. */
  async function openItem(id) {
    await open({ tab: 'browse' })
    if (!state.status?.agreed) return
    const listed = state.items.some(item => item.id === id)
    if (listed) {
      browseDetail(id)
    } else {
      state.tab = 'installed'
      render()
    }
  }

  // A page opened inside the window is forgotten once it closes. The event comes a moment after close(): a window opened
  // again before it came (closed and reopened at once; seen in the browser tests) keeps what was opened in it since,
  // 发布 clicked in the new one included.
  dialog.addEventListener('close', () => {
    if (dialog.open) return
    downloads.closePanel()
    state.view = null
    // What this window said only while it was open: 刚更新, the like's line.
    state.justUpdated.clear()
    state.likedNow.clear()
  })
  // The 通知 panel goes with a click outside it (its own button toggles it), and with Esc (not the window then).
  dialog.addEventListener('pointerdown', event => {
    const pop = dialog.querySelector('.ws-notices-pop')
    if (pop && !pop.contains(event.target) && !event.target.closest?.('.ws-notices-open')) closeNotices()
    if (downloads.panel() && !downloads.panel().contains(event.target) && !event.target.closest?.('.ws-downloads-open, .ws-task-btn')) downloads.closePanel()
  })
  dialog.addEventListener('cancel', event => {
    if (!dialog.querySelector('.ws-notices-pop') && !downloads.panel()) return
    event.preventDefault()
    closeNotices()
    downloads.closePanel()
  })

  // ─── 我的发布 (M3): logging in, the author key, what was handed in and its state ───

  const SUBMISSION_STATUS = () => ({ queued: t`待审核`, passed: t`已通过，等发布`, published: t`已上架`, returned: t`被退回`, rejected: t`拒收`, withdrawn: t`已撤回`, expired: t`过期`, revoked: t`已下架` })
  const statusTone = { queued: 'accent', passed: 'ok', published: 'ok', returned: 'warn', rejected: 'bad', withdrawn: 'muted', expired: 'muted', revoked: 'bad' }
  let login = { ticket: null, polling: null }

  /**
   * Discord / GitHub: the sign-in page shows a code once the player has said yes there, typed here to finish (a link
   * sent to someone else then logs no one in: the backend wants the code its page showed).
   * @param say - where the next step is told.
   * @param done - with the answer, once finished.
   * @param link - not a login: that account joined to the one logged in here (linkDiscord).
   * @param kept - the sign-in under way and its timer. The login's own outlives the page drawn again.
   * @returns confirmRow (the code's field, hidden until it is asked for) and open(provider) (the page, then the wait).
   */
  function oauthSteps({ say, done, link = false, kept = login }) {
    const poll = body => api('/api/workshop/login/oauth/poll', { method: 'POST', body: { ...body, ...(link ? { link } : {}) } })
    const confirmCode = el('input', { type: 'text', placeholder: t`网页上的确认码`, maxlength: 9, autocomplete: 'off', spellcheck: 'false', autocapitalize: 'characters', 'aria-label': t`确认码` })
    const confirmRow = el('div', { class: 'ws-login-row', hidden: !kept.oauth?.confirm }, [
      confirmCode,
      el('button', {
        type: 'button', class: 'btn primary', text: link ? t`确认关联` : t`确认登录`, onclick: guard(async () => {
          const answer = await poll({ state: kept.oauth?.state, code: confirmCode.value })
          if (answer.waiting || answer.confirm) return
          kept.oauth = null
          await done(answer)
        }),
      }),
    ])
    const open = async provider => {
      const started = await api('/api/workshop/login/oauth', { method: 'POST', body: { provider, ...(link ? { link } : {}) } })
      window.open(started.url, '_blank', 'noopener')
      const attempt = kept.oauth = { state: started.state, confirm: false }
      confirmRow.hidden = true
      say.textContent = t`在打开的网页里登录。登录好后网页上会显示一个确认码，回到这里填进去。`
      clearInterval(kept.polling)
      const until = Date.now() + 10 * 60 * 1000
      const expired = () => {
        clearInterval(kept.polling)
        kept.oauth = null
        say.textContent = t`这次登录已失效，请再点一次按钮。`
      }
      kept.polling = setInterval(async () => {
        // Asked while this is on screen: the workshop's window, or the sheet over another one.
        if (!confirmRow.isConnected) return clearInterval(kept.polling)
        if (Date.now() >= until) return expired()
        const answer = await poll({ state: started.state }).catch(error => {
          if (kept.oauth === attempt && (error.status === 400 || error.status === 403)) expired()
          return null
        })
        if (answer?.confirm && kept.oauth === attempt) {
          clearInterval(kept.polling)
          kept.oauth = { state: started.state, confirm: true }
          confirmRow.hidden = false
          say.textContent = t`把登录网页上显示的确认码填在上面。如果你没在这里点过登录，别填，也别把码告诉别人。`
          confirmCode.focus()
        }
      }, 2000)
    }
    return { confirmRow, open }
  }

  /**
   * 关联 Discord: for an account that signs in by e-mail or GitHub, whose level can then be shown there. Over the page:
   * 我的发布 is drawn again as its parts come, which would take the code's field away while it is filled in.
   */
  function linkDiscord() {
    const kept = {}
    const say = el('p', { class: 'hint ws-login-say', role: 'status' })
    const sheet = el('dialog', { class: 'dialog ws-login-sheet ws-link-sheet', 'aria-label': t`关联 Discord` })
    const { confirmRow, open } = oauthSteps({
      say, kept, link: true, done: async () => {
        sheet.close()
        toast(t`Discord 关联好了`)
        await readCreator()
        renderBody()
      },
    })
    sheet.addEventListener('close', () => {
      clearInterval(kept.polling)
      sheet.remove()
    })
    sheet.append(
      el('div', { class: 'ws-sheet-head' }, [
        el('h2', { text: t`关联 Discord` }),
        el('button', { type: 'button', class: 'btn small ghost ws-close', text: '×', title: t`关闭`, 'aria-label': t`关闭`, onclick: () => sheet.close() }),
      ]),
      el('div', { class: 'ws-login sheet' }, [
        el('p', { class: 'ws-login-lede', text: t`关联后，你在 Discord 服务器里会显示工坊等级，升级或拿到荣誉时喜报频道也会发一条，不想要的都能关掉。以后也能用 Discord 登录这个工坊账号。关联后不能自己换成别的，先看清网页上登录的是哪个 Discord 账号。` }),
        el('button', { type: 'button', class: 'btn ws-login-provider', text: t`打开 Discord 授权`, onclick: guard(() => open('discord')) }),
        confirmRow,
        say,
      ]),
    )
    document.body.append(sheet)
    sheet.showModal()
  }

  /**
   * 登录: 邮箱验证码, GitHub or Discord. In 我的发布, or over the page when an action needs it (askLogin: `sheet`).
   * @param onDone - once logged in (here: the page drawn again).
   */
  function loginPanel({ sheet = false, onDone = () => renderBody() } = {}) {
    const email = el('input', { type: 'email', placeholder: t`你的邮箱`, autocomplete: 'email', 'aria-label': t`邮箱` })
    const code = el('input', { type: 'text', inputmode: 'numeric', placeholder: t`6 位验证码`, maxlength: 6, 'aria-label': t`验证码`, autocomplete: 'one-time-code' })
    const say = el('p', { class: 'hint ws-login-say', role: 'status' })
    const welcome = done => {
      toast(done.created ? t`欢迎：发布作品前先设一个作者短名` : t`登录好了`)
      onDone(done)
    }
    const codeRow = el('div', { class: 'ws-login-row', hidden: !login.ticket }, [
      code,
      el('button', {
        type: 'button', class: 'btn primary', text: t`登录`, onclick: guard(async () => {
          const done = await api('/api/workshop/login/verify', { method: 'POST', body: { ticket: login.ticket, code: code.value } })
          login.ticket = null
          welcome(done)
        }),
      }),
    ])
    const resend = el('button', { type: 'button', class: 'btn-link small', hidden: !login.ticket, text: t`没收到？换一条路重发`, onclick: guard(async () => { await api('/api/workshop/login/resend', { method: 'POST', body: { ticket: login.ticket } }); say.textContent = t`换了一条路重发，再等一两分钟；也看看垃圾箱` }) })
    const { confirmRow, open: openOauth } = oauthSteps({ say, done: welcome })
    const oauth = provider => el('button', {
      type: 'button', class: 'btn ws-login-provider', text: provider === 'discord' ? t`用 Discord 登录` : t`用 GitHub 登录`, onclick: guard(() => openOauth(provider)),
    })
    return el('div', { class: `ws-login${sheet ? ' sheet' : ' ws-block'}` }, [
      sheet ? el('p', { class: 'ws-login-lede', text: t`这一步要登录。登录好后会接着做完刚才的事。` }) : el('div', { class: 'ws-login-head' }, [
        icon('user'),
        el('div', {}, [el('h3', { text: t`登录` }), el('p', { class: 'hint', text: t`浏览和安装不用登录。喜欢、评论、关注和发布作品要登录。` })]),
      ]),
      el('div', { class: 'ws-login-method' }, [
        el('span', { class: 'ws-login-label', text: t`邮箱验证码` }),
        el('div', { class: 'ws-login-row' }, [
          email,
          el('button', {
            type: 'button', class: 'btn', text: t`发验证码`, onclick: guard(async () => {
              const started = await api('/api/workshop/login/email', { method: 'POST', body: { email: email.value } })
              login.ticket = started.ticket
              codeRow.hidden = false
              resend.hidden = false
              say.textContent = t`验证码发出去了，10 分钟内有效`
              code.focus()
            }),
          }),
        ]),
        codeRow,
        resend,
      ]),
      el('div', { class: 'ws-login-or', text: t`或者` }),
      el('div', { class: 'ws-login-providers' }, [oauth('github'), oauth('discord')]),
      confirmRow,
      say,
      el('p', { class: 'hint ws-login-fine', text: t`不用设密码。工坊只存邮箱的摘要，不存邮箱本身。` }),
    ])
  }

  function keyPanel(account) {
    const key = account.key
    const ask = (question, again) => {
      const first = prompt(question)
      if (first === null) return null
      if (again && prompt(again) !== first) {
        toast(t`两次输入的口令不一样`)
        return null
      }
      return first
    }
    return el('section', { class: 'ws-block ws-key' }, [
      el('h3', { text: t`作者钥匙` }),
      el('p', { class: 'hint', text: t`发布时用它签名，证明作品是你发的。它只存在这台设备上；换设备时导出，在新设备上导入。` }),
      key ? el('p', { text: t`指纹：${key.print.replace(/(.{4})/g, '$1 ').trim()}` }) : el('p', { class: 'muted', text: t`还没有：第一次发布时自动生成。` }),
      el('div', { class: 'row ws-actions' }, [
        key ? el('button', {
          type: 'button', class: 'btn small', text: t`导出钥匙`, onclick: guard(async () => {
            const passphrase = ask(t`给导出的文件设一个口令（至少 8 个字）。导入时要用它，忘了就打不开。`, t`再输一遍口令`)
            if (!passphrase) return
            const made = await api('/api/workshop/key/export', { method: 'POST', body: { passphrase } })
            saveFile(made.name, made.text, t`作者钥匙已导出。在新设备的「工坊 → 我的发布 → 导入钥匙」里选这个文件。`)
          }),
        }) : null,
        el('label', { class: 'btn small' }, [t`导入钥匙`, el('input', {
          type: 'file', accept: '.json,application/json', hidden: true, onchange: guard(async event => {
            const file = event.target.files[0]
            if (!file) return
            const passphrase = prompt(t`导出时设的口令`)
            if (passphrase === null) return
            await api('/api/workshop/key/import', { method: 'POST', body: { text: await file.text(), passphrase } })
            toast(t`作者钥匙导入好了`)
            renderBody()
          }),
        })]),
        key ? el('button', {
          type: 'button', class: 'btn small ghost', text: t`换一把钥匙`, onclick: guard(async () => {
            if (!confirm(t`换一把新钥匙？旧钥匙就不能再用来发布了；登录过的设备都会收到通知。钥匙丢了或怀疑被别人拿到时用。`)) return
            await api('/api/workshop/key/rotate', { method: 'POST' })
            toast(t`换好了`)
            renderBody()
          }),
        }) : null,
      ]),
    ])
  }

  /**
   * 我的发布's 头像 (plans/19 第十三节 4): a click picks a picture, cut to a square here and drawn again at 256×256 (what
   * the file carried besides the picture, its camera details or anything after it, does not survive that), sent as webp,
   * else png, at most 200 KB; 恢复默认 puts back the first character of the nickname.
   */
  function avatarPicker(identity) {
    const input = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: guard(async event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (!file) return
      // The player places the square (it starts in the middle, where it always was).
      const { cropImage } = await import('/crop.js')
      const chosen = await cropImage(file, { aspect: 1, title: t`裁切头像` })
      if (!chosen) return
      const blob = await squareAvatar(file, { rect: chosen.moved ? chosen : null })
      if (!blob) return toast(t`这张图读不了，换一张试试`)
      if (blob.size > AVATAR_BYTES) return toast(t`头像压缩后还是超过 200 KB，换一张简单点的图`)
      const data = await blobBase64(blob)
      await api('/api/workshop/me/avatar', { method: 'PUT', body: { data } })
      community.forget()
      community.forgetProfiles(identity.handle)
      toast(t`头像换好了`)
      renderBody()
    }) })
    return el('div', { class: 'ws-avatar-edit' }, [
      el('button', { type: 'button', class: 'ws-avatar-button', title: t`换头像`, 'aria-label': t`换头像`, onclick: () => input.click() }, [avatarEl(el, identity)]),
      input,
      identity.avatar ? el('button', { type: 'button', class: 'btn-link small', text: t`恢复默认`, onclick: guard(async () => {
        await api('/api/workshop/me/avatar', { method: 'DELETE' })
        community.forget()
        community.forgetProfiles(identity.handle)
        renderBody()
      }) }) : null,
    ])
  }

  /** 我的发布's top: who I am here, a short name to pick first, and the profile in one form with one 保存. */
  function profilePanel(account) {
    const identity = account.identity ?? {}
    // No nickname yet: the handle shows where the name would (the backend says none until one is chosen).
    const shown = authorName(identity.name, identity.handle)
    const handleNote = el('p', { class: 'ws-inst-note bad', role: 'alert', hidden: true })
    const handle = el('input', { type: 'text', placeholder: 'someone', maxlength: 33, autocapitalize: 'off', spellcheck: false, 'aria-label': t`作者短名`, oninput: () => { handleNote.hidden = true } })
    const name = el('input', { type: 'text', value: identity.name ?? '', maxlength: 30, placeholder: t`还没起昵称：作品和评论上先显示你的短名` })
    const about = el('textarea', { rows: 3, maxlength: 200, placeholder: t`作者主页上的自我介绍（200 字以内）` })
    about.value = identity.about ?? ''
    // What the introduction is now, to save only a change. A backend from before it gave `about` in /me (2026-12-07):
    // read from my own author page instead, so the box is not empty while the page shows one.
    let aboutNow = identity.about ?? ''
    if (identity.about === undefined && identity.handle) {
      api(`/api/workshop/authors/${encodeURIComponent(identity.handle)}`).then(author => {
        if (typeof author?.about !== 'string' || about.value !== aboutNow) return
        about.value = author.about
        aboutNow = author.about
      }).catch(() => {})
    }
    const save = el('button', {
      type: 'button', class: 'btn primary', text: t`保存资料`, onclick: guard(async () => {
        // Only what changed: the nickname may change once in 30 days, the introduction any time.
        const body = {}
        if (name.value.trim() !== (identity.name ?? '')) body.name = name.value
        if (about.value !== aboutNow) body.about = about.value
        if (!Object.keys(body).length) return toast(t`没有改动`)
        await api('/api/workshop/me', { method: 'PUT', body })
        community.forget()
        community.forgetProfiles(identity.handle)
        toast(t`保存了`)
        renderBody()
      }),
    })
    const picker = avatarPicker(identity)
    const home = () => go({ kind: 'author', handle: identity.handle })
    const level = state.creator?.level?.name
    return el('section', { class: 'ws-block ws-profile' }, [
      el('div', { class: 'ws-profile-card' }, [
        picker,
        el('div', { class: 'ws-profile-who' }, [
          el('div', { class: 'ws-profile-line' }, [
            el('strong', { class: 'ws-profile-name', text: shown }),
            level ? el('span', { class: 'ws-badge ws-phone-only', text: level }) : null,
          ]),
          // The handle and the date each kept whole (a narrow phone breaks between them, never inside the date).
          identity.handle
            ? el('span', { class: 'muted ws-who-line' }, [el('span', { text: `@${identity.handle}` }), identity.since ? el('span', { text: t`${identity.since} 加入` }) : null])
            : el('span', { class: 'muted', text: t`还没有作者短名` }),
        ]),
        identity.handle ? el('button', { type: 'button', class: 'btn ws-profile-home', text: t`我的作者主页`, onclick: home }) : null,
      ]),
      // On a phone: 我的作者主页 and 换头像 side by side under who I am, not taking the name's width.
      el('div', { class: 'ws-profile-pair' }, [
        identity.handle ? el('button', { type: 'button', class: 'btn', text: t`我的作者主页`, onclick: home }) : null,
        el('button', { type: 'button', class: 'btn', text: t`换头像`, onclick: () => picker.querySelector('input[type=file]')?.click() }),
      ]),
      identity.handle ? null : el('div', { class: 'ws-callout' }, [
        el('p', { text: t`发布作品前先设一个作者短名：2 到 32 个字符，只用小写字母、数字和连字符（-），全站唯一，设了不能改。条目编号会是「短名.条目名」。` }),
        el('div', { class: 'ws-login-row' }, [handle, el('button', {
          type: 'button', class: 'btn primary', text: t`设定短名`, onclick: guard(async () => {
            // What is wrong is said here, before asking the backend (which says only 格式不正确).
            const wanted = handleOf(handle.value)
            const problem = handleProblem(wanted)
            handleNote.textContent = problem ?? ''
            handleNote.hidden = !problem
            if (problem) return handle.focus()
            if (!confirm(t`作者短名设为「${wanted}」？设了不能改。`)) return
            await api('/api/workshop/me', { method: 'PUT', body: { handle: wanted } })
            community.forget()
            renderBody()
          }),
        })]),
        handleNote,
      ]),
      el('div', { class: 'ws-form ws-profile-form' }, [
        el('label', { class: 'ws-field' }, [el('span', { text: t`昵称` }), name, el('span', { class: 'hint', text: t`显示在作品和评论上，30 天能改一次。` })]),
        el('label', { class: 'ws-field' }, [el('span', { text: t`自我介绍` }), about]),
        el('div', { class: 'ws-form-actions' }, [save]),
      ]),
    ])
  }

  /** 账号: the devices logged in, logging out, and 注销 last and set apart. */
  function accountPanel() {
    return el('section', { class: 'ws-block ws-account' }, [
      el('h3', { text: t`账号` }),
      el('div', { class: 'ws-account-actions' }, [
        el('button', {
          type: 'button', class: 'btn', text: t`登录过的设备`, onclick: guard(async () => {
            const { sessions } = await api('/api/workshop/sessions')
            alert(sessions.map(one => `${one.current ? '▶ ' : ''}${one.device || t`未知设备`} · ${when(one.lastUsedAt || one.createdAt)}`).join('\n') || t`（没有）`)
          }),
        }),
        el('button', { type: 'button', class: 'btn', text: t`退出登录`, onclick: guard(async () => { await api('/api/workshop/logout', { method: 'POST', body: {} }); community.forget(); renderBody() }) }),
        el('button', { type: 'button', class: 'btn', text: t`所有设备都退出`, onclick: guard(async () => { if (!confirm(t`所有登录过的设备都退出，包括这台？`)) return; await api('/api/workshop/logout', { method: 'POST', body: { all: true } }); community.forget(); renderBody() }) }),
      ]),
      el('div', { class: 'ws-danger' }, [
        el('div', {}, [el('strong', { text: t`注销账号` }), el('p', { class: 'hint', text: t`删掉登录信息和邮箱摘要，作者短名不能再用。已上架的作品可以选择一起撤回。` })]),
        el('button', {
          type: 'button', class: 'btn danger', text: t`注销…`, onclick: guard(async () => {
            if (!confirm(t`注销这个身份？登录信息和邮箱摘要都会删掉，作者短名不能再用。`)) return
            const withdrawItems = confirm(t`已经上架的作品要一起撤回吗？\n\n确定：一起撤回\n取消：留在工坊里`)
            await api('/api/workshop/me', { method: 'DELETE', body: { withdrawItems } })
            community.forget()
            toast(t`已注销`)
            renderBody()
          }),
        }),
      ]),
    ])
  }

  // ─── 发布 (the player's ask, 2026-12-06): publish from the workshop itself ──────────────
  // What can be published here, in this order (a mod is made from a card's ⋯, a 配色 or 外观 from their own windows).
  const PUBLISH_KINDS = ['card', 'plugin', 'extension', 'preset', 'style', 'worldbook', 'regex', 'theme']

  /** The 发布 button and 我的发布 lead here; not logged in, the login comes first and then this page. */
  const openPublish = guard(() => requireLogin(async () => {
    state.tab = state.tab === 'installed' || state.tab === 'mine' ? state.tab : 'browse'
    go({ kind: 'publish' })
  }))

  /** 我的发布's block: the way to the page that picks what to publish (and to the 开发教程, once it has a place). */
  function publishPanel() {
    const kit = state.creatorKit
    return el('section', { class: 'ws-block ws-publish-cta' }, [
      el('div', {}, [
        el('h3', { text: t`发布作品` }),
        el('p', { class: 'hint', text: t`把自己的角色卡、插件、预设、文风、世界书或正则集交给工坊审核，通过后别人就能找到、安装。` }),
        kit ? el('p', { class: 'hint ws-kit-link' }, [el('a', { href: kit.tutorial, target: '_blank', rel: 'noopener noreferrer', text: t`第一次做？看开发教程` })]) : null,
      ]),
      el('button', { type: 'button', class: 'btn primary', onclick: openPublish }, [icon('send'), el('span', { text: t`选择要发布的…` })]),
    ])
  }

  async function publishView() {
    const [lists, data] = await Promise.all([localLists(), api('/api/workshop/published').catch(() => ({ local: [], submissions: null }))])
    // What came from the workshop is someone else's: not offered (cards and plugins are left out in app.js).
    const installed = state.installed ?? await api('/api/workshop/installed').catch(() => ({ items: [] }))
    const theirs = new Set((installed.items ?? []).map(one => `${one.type}|${one.localId}`))
    const kindsHere = PUBLISH_KINDS.filter(one => one !== 'extension' || state.status?.extensions)
    const kind = kindsHere.includes(state.publishKind) ? state.publishKind : 'card'
    const query = (state.publishQuery ?? '').trim().toLowerCase()
    const all = (lists[kind] ?? []).filter(one => !theirs.has(`${kind}|${one.id}`))
    const list = query ? all.filter(one => String(one.name).toLowerCase().includes(query)) : all
    // Published from here before: its newest 投稿's state (logged in), else what this device remembers.
    const statusOf = one => {
      const record = (data.local ?? []).find(local => local.type === kind && local.localId === one.id)
      if (!record) return null
      const sent = (data.submissions ?? []).filter(sub => sub.itemId === record.itemId).sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))[0]
      // Handed in as a file: what the official sources kept here say (已上架, 已下架), the backend having none.
      const listed = { published: 'published', revoked: 'revoked' }[record.listed] ?? null
      return { record, version: record.version, status: sent?.status ?? (record.submission ? null : listed) }
    }
    const search = el('input', {
      type: 'search', class: 'ws-search', placeholder: t`按名字找`, value: state.publishQuery ?? '', 'aria-label': t`按名字找`,
      oninput: event => {
        state.publishQuery = event.target.value
        clearTimeout(state.publishTyping)
        state.publishTyping = setTimeout(() => renderBody().then(() => body?.querySelector('.ws-publish-search input')?.focus()), 250)
      },
    })
    const row = one => {
      const status = statusOf(one)
      const thumb = one.picture ? el('span', { class: 'ws-thumb mini' }, [el('img', { src: one.picture, alt: '', loading: 'lazy', onerror: event => event.target.remove() }), el('span', { class: 'ws-thumb-letter', text: String(one.name).slice(0, 1) })]) : el('span', { class: 'ws-thumb mini' }, [el('span', { class: 'ws-thumb-letter', text: String(one.name).slice(0, 1) })])
      const update = status ? updateFromFile(status.record) : null
      const item = el('li', { class: 'ws-pick' }, [
        thumb,
        el('span', { class: 'ws-mini-body' }, [
          el('span', { class: 'ws-mini-name' }, [
            el('strong', { text: one.name }),
            status ? el('span', { class: `ws-chip ${statusTone[status.status] ?? 'muted'}`, text: status.status ? SUBMISSION_STATUS()[status.status] ?? status.status : t`投过 ${status.version}` }) : null,
          ]),
          el('span', { class: 'ws-mini-meta', text: status ? t`上次是 ${status.version}，这次会作为新版本` : TYPE_NAMES()[kind] }),
        ]),
        el('span', { class: 'ws-pick-actions' }, [
          update ? fileButton(update, 'btn ghost') : null,
          el('button', {
            type: 'button', class: `btn${status ? '' : ' primary'}`, text: status ? t`发布新版本…` : t`发布…`,
            onclick: guard(async () => {
              // As it is installed, whatever file was picked for it before.
              if (kind === 'extension' && one.installed) await api('/api/workshop/publish/extension', { method: 'POST', body: { id: one.id } })
              return publish?.open({ type: kind, localId: one.id, ...(one.picture ? { avatar: one.picture } : {}) })
            }),
          }),
        ]),
      ])
      if (update) dropFile(item, update)
      return item
    }
    return el('div', { class: 'ws-list ws-publish-pick' }, [
      el('h2', { class: 'ws-page-title', text: t`发布作品` }),
      creatorKitBlock(),
      el('p', { class: 'muted', text: t`选一样自己的东西，接着填介绍、分级和许可，交给工坊审核。审核通过后才会上架。` }),
      el('div', { class: 'ws-choice-row', role: 'group', 'aria-label': t`要发布什么` }, kindsHere.map(key => el('button', {
        type: 'button', class: 'btn small ghost ws-choice', 'aria-pressed': key === kind ? 'true' : 'false',
        text: `${TYPE_NAMES()[key]} ${(lists[key] ?? []).filter(one => !theirs.has(`${key}|${one.id}`)).length}`,
        onclick: () => {
          state.publishKind = key
          state.publishQuery = ''
          renderBody()
        },
      }))),
      kind === 'extension' ? el('div', { class: 'ws-block' }, [
        el('p', { text: t`这里只收源码公开、自己写的代码不超过约 5000 行的扩展：审核时会有人把代码全部读完，所以比别的种类慢。超过的先来问。` }),
        el('div', { class: 'row' }, [el('button', { type: 'button', class: 'btn', text: t`选 .cicaext 文件…`, onclick: pickExtension })]),
      ]) : null,
      all.length > 6 ? el('div', { class: 'ws-publish-search' }, [search]) : null,
      list.length
        ? el('ul', { class: 'ws-picks' }, list.map(row))
        : el('div', { class: 'ws-empty-block' }, [el('p', { text: all.length ? t`没有叫这个名字的。` : PUBLISH_EMPTY()[kind] })]),
      kind === 'card' ? el('p', { class: 'hint', text: t`从工坊装的卡不在这里：别人的作品不能再投。给工坊里的卡做的改动，可以在卡的「⋯」里「做成 mod…」。` }) : null,
    ])
  }
  /**
   * The 发布 page's first block (plans/35): how to make something, from the 创作者工具包 — the 开发教程 for people, and
   * the page on letting one's own agent (Claude Code, Codex…) make it. The links are GitHub's, cnb.cool's in small
   * type for when GitHub does not open. Nothing while the kit has no place (status.creatorKit null).
   */
  function creatorKitBlock() {
    const kit = state.creatorKit
    if (!kit?.tutorial) return null
    const link = (href, text, cls) => el('a', { class: cls, href, target: '_blank', rel: 'noopener noreferrer', text })
    return el('section', { class: 'ws-block ws-kit' }, [
      el('div', {}, [
        el('h3', { text: t`还没做好？` }),
        el('p', { class: 'hint', text: t`开发教程从零讲怎么做每一种作品。也可以把创作者工具包交给你自己的 agent（Claude Code、Codex 等），它会照规矩做好、自己检查，你导入试玩后再来这里投稿。` }),
        kit.mirror ? el('p', { class: 'ws-kit-mirror' }, [
          el('span', { text: t`打不开？用国内镜像：` }),
          link(kit.mirror.tutorial, t`开发教程`),
          el('span', { text: ' · ' }),
          link(kit.mirror.agent, t`让你的 agent 来做`),
        ]) : null,
      ]),
      el('div', { class: 'ws-kit-actions' }, [
        link(kit.tutorial, t`开发教程`, 'btn'),
        link(kit.agent, t`让你的 agent 来做`, 'btn'),
      ]),
    ])
  }
  /** A .cicaext picked to be published; it need not be installed here. */
  function pickExtension() {
    const input = el('input', { type: 'file', accept: '.cicaext,.zip', hidden: true })
    input.addEventListener('change', guard(async () => {
      const [file] = input.files
      input.remove()
      if (!file) return
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(file)
      })
      const { localId } = await api('/api/workshop/publish/extension', { method: 'POST', body: { data } })
      publish?.open({ type: 'extension', localId })
    }))
    document.body.append(input)
    input.click()
  }
  const PUBLISH_EMPTY = () => ({
    extension: t`还没有自己的扩展。选一个 .cicaext 文件，或者先从文件装上。`,
    card: t`还没有自己的角色卡。导入或用「创作角色卡」做一张以后，就能在这里发布。`,
    plugin: t`还没有自己的插件。从文件装进来的插件才能在这里发布。`,
    preset: t`还没有预设。`,
    style: t`还没有写了内容的文风。`,
    worldbook: t`还没有世界书。`,
    regex: t`还没有正则集。`,
    theme: t`还没有自己的主题。在左栏「主题 → 我的主题」里做一套。`,
  })

  // ─── 投过的作品 (the user, 2026-12-08: 「数量一多有点乱列表也很长，被退回的也不能舍弃隐藏」) ───
  // 我的发布 shows a summary (the counts, what wants me: 要处理); the whole list is a page of its own
  // (go({ kind: 'submissions', status?, type?, focus? })) by kind and state, searched, 20 a page, rows hidden on this
  // device (不再显示) found again under 已隐藏.
  const SUBMISSION_PAGE = 20
  // The states the page filters by; a count of another (已通过, 已撤回…) opens the page on that one.
  const SUBMISSION_FILTERS = () => [['all', t`全部`], ['todo', t`要处理`], ['queued', t`审核中`], ['published', t`已上架`], ['file', t`已导出文件`], ['hidden', t`已隐藏`]]
  const SUBMISSION_ORDER = ['queued', 'returned', 'rejected', 'passed', 'published', 'file', 'withdrawn', 'expired', 'revoked']
  // What a row may be hidden in: done with (退回、拒收、下架、撤回、过期), not what is up or under way.
  const HIDEABLE = ['returned', 'rejected', 'revoked', 'withdrawn', 'expired']
  const stateOf = one => one.status ?? 'file'
  const stateName = key => (key === 'file' ? t`已导出文件` : SUBMISSION_STATUS()[key] ?? key)

  /**
   * Everything the 投过的作品 parts read: this device's records and works, the catalog kept here (作品页, 线上是…), what
   * is hidden here, and (logged in, `remote`) the backend's 投稿. Nothing but the last connects.
   */
  async function readSubmissions({ remote = true } = {}) {
    const [data, lists, kept, store] = await Promise.all([
      api('/api/workshop/published?remote=0'),
      localLists().catch(() => ({})),
      api('/api/workshop/catalog?cached=1').catch(() => null),
      api('/api/workshop/hidden-submissions').catch(() => ({ keys: [], answersSeen: [] })),
    ])
    const backendPart = remote && data.account?.loggedIn ? await api('/api/workshop/submissions').catch(error => ({ submissions: null, error: error.message })) : { submissions: null, error: null }
    keepSubmissionNames(backendPart.submissions)
    return {
      data: { ...data, ...backendPart },
      pending: !remote && Boolean(data.account?.loggedIn),
      lists,
      shown: new Map((kept?.items ?? []).filter(item => !item.sealed && item.version).map(item => [item.id, item.version])),
      hidden: new Set(store.keys ?? []),
      answersSeen: new Set(store.answersSeen ?? []),
    }
  }

  /**
   * The rows: one an item, its newest 投稿. One handed in as a file is the backend's too once it is up (its id `file-…`),
   * on every device of its author's; until then it is this device's record, with what the sources kept here say of it
   * (`listed`). The record is the row only while its version is above all the backend has of the item (the user,
   * 2026-12-10), `up` then the version up already, if any. Each with its kind (the backend's, else this device's record's, else 其他), the key
   * it is hidden by (a 投稿's id; one handed in as a file, 编号@版本: handed in again, the new one shows), every 投稿 id of
   * its item (a notice's ref finds its row), and whether it wants me (退回、拒收, a 申诉 answered and not yet seen).
   */
  function submissionModel(ctx) {
    const { data } = ctx
    const local = new Map(data.local.map(one => [one.itemId, one]))
    const asRow = one => ({
      id: one.submission ?? '', itemId: one.itemId, version: one.version, name: one.name, at: one.at, file: !one.submission, type: one.type,
      status: one.submission ? 'queued' : one.listed === 'published' ? 'published' : one.listed === 'revoked' ? 'revoked' : null,
    })
    const remote = data.submissions
    const ofItem = id => (remote ?? []).filter(sub => sub.itemId === id)
    // 1.0.0-beta and 1.0.0 compare alike: the later one then.
    const over = (one, sub) => compareVersions(one.version, sub.version) || (one.version === sub.version ? 0 : String(one.at ?? '').localeCompare(String(sub.at ?? '')))
    const files = data.local.filter(one => !one.submission && ofItem(one.itemId).every(sub => over(one, sub) > 0))
      .map(one => ({ ...asRow(one), up: ofItem(one.itemId).filter(sub => sub.status === 'published').map(sub => sub.version).sort(compareVersions).at(-1) ?? null }))
    const newestFirst = (a, b) => String(b.at ?? '').localeCompare(String(a.at ?? ''))
    const waiting = new Set(files.map(one => one.itemId))
    const all = (remote ? [...remote, ...files] : data.local.map(asRow)).sort(newestFirst)
    const rowOf = all.filter(one => one.file || !waiting.has(one.itemId))
    const rows = rowOf.filter((one, i) => rowOf.findIndex(other => other.itemId === one.itemId) === i).map(one => {
      const key = one.file || String(one.id).startsWith('file-') ? `${one.itemId}@${one.version}` : one.id
      const kind = [one.type, local.get(one.itemId)?.type].find(type => KIND_ORDER.includes(type)) ?? 'other'
      const hidden = ctx.hidden.has(key)
      const answered = Boolean(one.appeal?.answer) && !ctx.answersSeen.has(one.id)
      return { ...one, key, kind, hidden, todo: !hidden && (['returned', 'rejected'].includes(one.status) || answered), ids: all.filter(other => other.itemId === one.itemId).map(other => other.id).filter(Boolean) }
    })
    const newest = id => all.filter(one => one.itemId === id).map(one => one.version).sort(compareVersions).at(-1)
    return { local, rows, newest }
  }

  const goneText = type => (type === 'card' ? t`原来的卡不在了` : type === 'mod' ? t`做这个 mod 的那张卡不在了` : t`原来的${TYPE_NAMES()[type] ?? t`作品`}不在了`)

  /**
   * 选一个接着发… (the user, 2026-12-10): a published record whose work is gone from this device (deleted, imported again)
   * taken over by one picked here, of the same kind and with no record of its own; then `then(work)` (its 发布 page, as
   * that work's next version). A mod's is a card from the workshop. `record`: this device's, or (none here: another
   * computer, installed anew) what the backend says of the item; the server makes the record from that then.
   */
  async function pickWork(record, ctx, model, then) {
    const own = new Set([...model.local.values()].filter(one => !one.missing).map(one => `${one.type}|${one.localId}`))
    const installed = record.type === 'mod' ? (state.installed ?? await api('/api/workshop/installed').catch(() => ({ items: [] }))).items ?? [] : []
    const works = (record.type === 'mod'
      ? installed.filter(one => one.type === 'card' && one.localId).map(one => ({ id: one.localId, name: one.label || one.name, picture: `/api/cards/${one.localId}/avatar` }))
      : ctx.lists[record.type] ?? []).filter(one => !own.has(`${record.type}|${one.id}`))
    const box = el('dialog', { class: 'dialog ws-choice ws-relink-dialog', 'aria-label': t`选一个接着发` })
    const choose = guard(async one => {
      await api('/api/workshop/publish/relink', { method: 'POST', body: { type: record.type, localId: one.id, itemId: record.itemId } })
      box.close()
      renderBody()
      then({ type: record.type, localId: one.id, ...(one.picture && record.type !== 'mod' ? { avatar: one.picture } : {}) })
    })
    box.append(
      el('h2', { text: t`「${record.name}」接着发哪一个？` }),
      el('p', { class: 'hint', text: record.localId
        ? t`原来发布它的那一份已经不在这台设备上了。选一个接上：以后它的发布就是「${record.itemId}」的新版本，从 ${record.version} 往上加，上一版的表单和图片照旧。`
        : t`它不是从这台设备发布的。选一个接上：以后它的发布就是「${record.itemId}」的新版本，从 ${record.version} 往上加；上一版的介绍和图片，这台设备在工坊里读到过的会带出来。` }),
      works.length
        ? el('ul', { class: 'ws-picks ws-relink-list' }, works.map(one => el('li', { class: 'ws-pick' }, [
          el('span', { class: 'ws-mini-body' }, [el('strong', { class: 'ws-mini-name', text: one.name })]),
          el('button', { type: 'button', class: 'btn small primary', text: t`接着发这个`, onclick: () => choose(one) }),
        ])))
        : el('p', { class: 'ws-empty', text: record.type === 'mod' ? t`没有从工坊装的卡可以接上。` : t`这台设备上没有可以接上的：先把它导入回来。` }),
      el('div', { class: 'ws-actions' }, [el('button', { type: 'button', class: 'btn ghost', text: t`取消`, onclick: () => box.close() })]),
    )
    box.addEventListener('close', () => box.remove())
    document.body.append(box)
    box.showModal()
  }

  /**
   * 选文件更新 (plans/44 第二节 6): a file picked, or dropped on the row, put over the thing here the work was published from
   * (kept aside first), or put in and joined to its record when that is not on this device; asked first either way; then
   * its 发布更新. → take(file). Null for a mod (made from a card's changes, not from a file).
   */
  function updateFromFile(record) {
    if (!record?.itemId || record.type === 'mod') return null
    return guard(async file => {
      const plain = message => Object.assign(new Error(message), { status: 400 })
      const zip = /\.(zip|cicapack|charx)$/i.test(file.name)
      const mine = TYPE_NAMES()[record.type] ?? record.type
      // Told apart here too, before a big file is sent anywhere; the server looks again.
      if (zip && record.type !== 'card') throw plain(t`「${file.name}」是压缩包，「${record.name}」是${mine}：没有动`)
      if (/\.json$/i.test(file.name)) {
        const json = await file.text().then(JSON.parse).catch(() => null)
        const raw = typeof json?.kind === 'string' && json.raw && typeof json.raw === 'object' ? json.raw : json
        const kind = fileKind(raw)
        if (kind !== record.type) throw plain(kindNames({ t })[kind] ? t`「${file.name}」是${kindNames({ t })[kind]}，「${record.name}」是${mine}：没有动` : notHere({ t, kind, name: file.name }))
      }
      let sent
      if (zip) {
        const res = await fetch('/api/card-packs', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-agent-tavern': '1' }, body: file })
        const answer = await res.json().catch(() => ({}))
        if (!res.ok) throw Object.assign(new Error(answer.error || t`请求失败（${res.status}）`), { status: res.status })
        sent = { filename: file.name, pack: answer.pack }
      } else sent = { filename: file.name, data: await fileAsBase64(file) }
      const seen = await api('/api/workshop/publish/from-file', { method: 'POST', body: { itemId: record.itemId, ...sent, check: true } })
      if (!(await askUpdate(record, { ...seen, zip }))) return
      const done = await api('/api/workshop/publish/from-file', { method: 'POST', body: { itemId: record.itemId, ...sent } })
      onReplaced(done.type, done.localId)
      // Waited for: its 发布更新 opens on the lists as they are now.
      await onInstalled([done.type])
      if (dialog.open) renderBody()
      const line = seen.here ? t`换成了「${done.label}」，旧的留了备份` : t`装上了「${done.label}」，接上了「${record.itemId}」的发布记录`
      toast([line, ...(done.problems ?? [])].join('\n'), 6000)
      publish?.open({ type: done.type, localId: done.localId, ...(done.type === 'card' ? { avatar: `/api/cards/${done.localId}/avatar` } : {}), fresh: { version: done.version } })
    })
  }
  const fileAsBase64 = file => new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
  /** Its button: picks the file. Dropping one on the row does the same (dropFile). */
  function fileButton(take, cls) {
    return el('button', {
      type: 'button', class: `${cls} ws-from-file`, text: t`选文件更新…`, title: t`选新版的文件，换掉本机这一份（旧的留备份），接着发布更新。也可以把文件拖到这一行上`,
      onclick: () => {
        const input = el('input', { type: 'file', accept: '.json,.png,.cicapack,.cicaext,.zip,.charx,.txt,.md,application/json,image/png,application/zip,text/plain', hidden: true })
        input.addEventListener('change', () => {
          const [file] = input.files
          input.remove()
          if (file) take(file)
        })
        document.body.append(input)
        input.click()
      },
    })
  }
  /** What the file will do, asked first, as a card's new version is (app.js askReplace). → yes or no. */
  function askUpdate(record, { here, name, more, zip }) {
    return new Promise(resolve => {
      let answer = false
      const box = el('dialog', { class: 'dialog ask-replace ws-ask-update', 'aria-labelledby': 'ws-ask-update-title' })
      const added = more ? moreLines(more) : []
      const notes = !here ? [el('span', { text: t`装好以后，它的发布就是「${record.itemId}」的新版本，从 ${record.version} 往上加。` })]
        : added.length ? [el('span', { text: t`设置、权限和数据都留着，旧的那份留备份。新版能做的事多了这些：` }), el('ul', { class: 'ask-replace-more' }, added.map(text => el('li', { text })))]
          : [el('span', { text: zip ? t`对话都保留，压缩包里带的图片和设置会盖到这张卡上。旧的卡文件留备份。` : record.type === 'card' ? t`对话、配图与声音设置、角色名册和人设图都保留，旧的卡文件留备份。` : t`旧的那份留备份。` })]
      box.append(
        el('h2', { id: 'ws-ask-update-title', text: here ? (here.label === name ? t`用新文件换掉「${here.label}」？` : t`用「${name}」换掉「${here.label}」？`) : t`本机没有「${record.name}」，把「${name}」装进来？` }),
        el('div', { class: 'ask-replace-choices' }, [
          el('button', { type: 'button', class: 'ask-replace-choice primary', onclick: () => { answer = true; box.close() } }, [el('b', { text: here ? t`换掉，接着发布更新` : t`装进来，接着发布更新` }), ...notes]),
        ]),
        el('div', { class: 'row end' }, [el('button', { type: 'button', class: 'btn small', text: t`取消`, onclick: () => box.close() })]),
      )
      box.addEventListener('close', () => { box.remove(); resolve(answer) })
      document.body.append(box)
      box.showModal()
    })
  }

  /**
   * One row: name, state, the item and version, 线上是… when an older version is up, the reason, the 申诉; on the right the
   * ways on by its state (df96149): 作品页, 发布新版本 / 修改, 撤回, 申诉, and 不再显示 (恢复显示 under 已隐藏).
   * `changed` draws again what holds it.
   */
  function submissionRow(one, ctx, model, changed) {
    const { lists, shown } = ctx
    // The work this 投稿 was made from, on this device (its record here, and the work still there). A kind the lists do
    // not hold (a mod is on a card from the workshop, which they leave out): taken as there, the publishing says if not.
    const workOf = row => {
      const record = model.local.get(row.itemId)
      if (!record || record.missing) return null
      if (!lists[record.type]) return { type: record.type, localId: record.localId }
      const work = lists[record.type].find(item => item.id === record.localId)
      return work ? { type: record.type, localId: record.localId, ...(work.picture ? { avatar: work.picture } : {}) } : null
    }
    const missing = () => toast(t`这台设备上找不到原来的作品：到发布作品里选它重新发布`, 8000)
    // Its work gone from this device (deleted, imported again), or never published from here (another computer): 选一个
    // 接着发… picks the one that takes its place. No such way for a kind with no list to pick from: no button then.
    const kept = model.local.get(one.itemId)
    const gone = Boolean(kept?.missing)
    const from = kept ?? { itemId: one.itemId, type: one.type, name: one.name || one.itemId, version: model.newest(one.itemId) }
    const picks = !kept || gone
    const pickable = from.type === 'mod' || Boolean(lists[from.type])
    const withWork = (row, then) => {
      const work = workOf(row)
      if (work) return then(work)
      if (picks && pickable) return pickWork(from, ctx, model, then)
      return missing()
    }
    // 发布新版本 and 修改 alike: the work's publishing, its last 信息 filled in, the next version.
    const publishFrom = row => withWork(row, work => publish?.open(work))
    // With 选文件更新… after it: a new file for it, wherever its next version may be handed in from.
    const update = !one.hidden && pickable && !['rejected', 'revoked'].includes(one.status) ? updateFromFile(from) : null
    const publishButton = text => (picks && !pickable ? [] : [
      picks ? button(t`选一个接着发…`, () => publishFrom(one), ' ws-relink-pick') : button(text, () => publishFrom(one)),
      update ? fileButton(update, 'btn small ghost') : null,
    ])
    const button = (text, onclick, cls = '') => el('button', { type: 'button', class: `btn small ghost${cls}`, text, onclick: guard(onclick) })
    const appealButton = () => button(t`申诉`, async () => {
      const text = prompt(t`写下申诉的理由（每次只能申诉一次，答复一次即终局）：`)
      if (!text?.trim()) return
      await api('/api/workshop/appeal', { method: 'POST', body: { submission: one.id, itemId: one.itemId, text } })
      toast(t`申诉交上去了`)
      renderBody()
    })
    // 不再显示: gone from the list at once, found again under 已隐藏; 撤销 in the toast puts it back.
    const setHidden = async hide => {
      await api('/api/workshop/hidden-submissions', { method: 'POST', body: { key: one.key, hidden: hide } })
      if (hide) ctx.hidden.add(one.key)
      else ctx.hidden.delete(one.key)
      changed()
      if (hide) toast(t`已隐藏，到「已隐藏」里能找回`, 6000, { action: { text: t`撤销`, run: guard(async () => { await api('/api/workshop/hidden-submissions', { method: 'POST', body: { key: one.key, hidden: false } }); ctx.hidden.delete(one.key); changed() }) } })
    }
    const actions = () => {
      if (one.hidden) return [button(t`恢复显示`, () => setHidden(false))]
      const canAppeal = !one.appeal && !one.file
      const hide = HIDEABLE.includes(one.status) ? button(t`不再显示`, () => setHidden(true), ' ws-hide') : null
      if (one.status === 'published') {
        return [
          shown.has(one.itemId) ? button(t`作品页`, () => openItem(one.itemId)) : null,
          ...publishButton(t`发布新版本`),
          button(t`从工坊撤回`, async () => {
            const reason = prompt(t`从工坊撤回「${one.itemId}」？下次发布时生效，已经装了的玩家照常能用。\n\n可以写一句原因（可以不写）：`)
            if (reason === null) return
            await api('/api/workshop/withdraw', { method: 'POST', body: { itemId: one.itemId, reason } })
            toast(t`撤回声明已经交上去了`)
          }, ' danger'),
        ]
      }
      if (one.status === 'passed') return publishButton(t`发布新版本`)
      if (one.status === 'queued') {
        return [
          // The one being reviewed stays till the changed one is handed in (publish.mjs swap): its page says so.
          ...publishButton(t`修改`),
          button(t`撤回投稿`, async () => { if (!confirm(t`撤回这次投稿？`)) return; await api(`/api/workshop/submissions/${encodeURIComponent(one.id)}`, { method: 'DELETE' }); renderBody() }),
        ]
      }
      if (one.status === 'returned') return [...publishButton(t`修改后重投`), canAppeal ? appealButton() : null, hide]
      if (['rejected', 'revoked'].includes(one.status)) return [canAppeal ? appealButton() : null, hide]
      if (one.file && !one.status) return publishButton(t`发布新版本`)
      return [...(picks ? publishButton('') : [update ? fileButton(update, 'btn small ghost') : null]), hide]
    }
    const online = shown.get(one.itemId)
    const told = ctx.focus && ctx.focus !== one.id ? (ctx.data.submissions ?? []).find(sub => sub.id === ctx.focus && sub.itemId === one.itemId) : null
    const row = el('li', { class: 'ws-inst', 'data-item': one.itemId, 'data-submission': one.id || one.key }, [
      el('div', { class: 'ws-inst-body' }, [
        el('div', { class: 'ws-tile-name' }, [el('strong', { text: one.name || model.local.get(one.itemId)?.name || one.itemId }), one.status ? el('span', { class: `ws-chip ${statusTone[one.status] ?? ''}`, text: SUBMISSION_STATUS()[one.status] ?? one.status }) : el('span', { class: 'ws-chip muted', text: t`已导出文件，等站长审核` })]),
        el('div', { class: 'ws-tile-meta', text: [one.itemId, one.version, one.at ? day(one.at) : ''].filter(Boolean).join(' · ') }),
        // An older version still up while this one is reviewed (or another is).
        one.file && !one.status && (one.up ?? online) ? el('p', { class: 'ws-inst-note muted ws-online', text: t`已上架 ${one.up ?? online}，已导出 ${one.version} 等审核` })
          : online && online !== one.version ? el('p', { class: 'ws-inst-note muted ws-online', text: t`线上是 ${online}` }) : null,
        one.file && !one.status ? el('p', { class: 'ws-inst-note muted', text: t`文件投稿的退回和拒绝不会显示在这里，站长会直接联系你。` }) : null,
        gone && !one.hidden ? el('p', { class: 'ws-inst-note warn ws-gone', text: goneText(model.local.get(one.itemId).type) }) : null,
        one.reason ? el('p', { class: 'ws-inst-note', text: t`理由：${one.reason}` }) : null,
        // Come here from a notice about an earlier 投稿 of it: what that one was told.
        told ? el('p', { class: 'ws-inst-note ws-told', text: t`通知说的是 ${told.version}：${SUBMISSION_STATUS()[told.status] ?? told.status}` }) : null,
        told?.reason ? el('p', { class: 'ws-inst-note', text: t`理由：${told.reason}` }) : null,
        told?.appeal?.answer ? el('p', { class: 'ws-inst-note muted', text: t`申诉的答复：${told.appeal.answer}` }) : null,
        one.appeal ? el('p', { class: 'ws-inst-note muted', text: one.appeal.answer ? t`申诉的答复：${one.appeal.answer}` : t`已申诉，等答复` }) : null,
      ]),
      el('div', { class: 'ws-inst-actions' }, actions()),
    ])
    if (update) dropFile(row, update)
    return row
  }

  /**
   * 我的发布's 投过的作品: 全部（N）→ to the page, a line of counts by state (each to the page on that state), and at most
   * three rows: what wants me (要处理), else the newest. What is hidden here counts nowhere. `ctx.pending`: the backend's
   * part not here yet (what this device kept is shown meanwhile; nothing said empty yet).
   */
  function submissionsSummary(ctx) {
    const box = el('section', { class: 'ws-block ws-submissions' })
    const draw = () => {
      const model = submissionModel(ctx)
      const rows = model.rows.filter(one => !one.hidden)
      const counts = SUBMISSION_ORDER.map(key => [key, rows.filter(one => stateOf(one) === key).length]).filter(([, n]) => n)
      const todo = rows.filter(one => one.todo)
      const first = (todo.length ? todo : rows).slice(0, 3)
      // The DOM's replaceChildren, not el(): a null left in would show as the word 「null」.
      box.replaceChildren(...[
        el('div', { class: 'ws-block-head' }, [
          el('h3', { text: t`投过的作品` }),
          rows.length || model.rows.length ? el('button', { type: 'button', class: 'btn small ghost ws-subs-all', text: t`全部（${rows.length}）→`, onclick: () => go({ kind: 'submissions' }) }) : null,
        ]),
        ctx.pending ? el('p', { class: 'ws-loading', role: 'status', text: t`正在读取…` }) : null,
        ctx.data.error ? el('p', { class: 'ws-note warn', text: t`工坊后端没连上，显示的是这台设备记下的：${ctx.data.error}` }) : null,
        counts.length ? el('p', { class: 'ws-subs-counts' }, counts.flatMap(([key, n], i) => [
          i ? el('span', { class: 'muted', text: ' · ', 'aria-hidden': 'true' }) : null,
          el('button', { type: 'button', class: 'ws-link ws-subs-count', 'data-state': key, text: `${stateName(key)} ${n}`, onclick: () => go({ kind: 'submissions', status: key }) }),
        ])) : null,
        todo.length ? el('p', { class: 'hint ws-subs-todo', text: t`要你处理的：` }) : null,
        ctx.pending && !first.length ? null : first.length ? el('ul', { class: 'ws-installed' }, first.map(one => submissionRow(one, ctx, model, draw))) : el('div', { class: 'ws-empty-block' }, [
          el('p', { text: model.rows.length ? t`投过的作品都隐藏了，到「全部」里的「已隐藏」能找回。` : t`还没有投过作品。投稿以后，审核进度会出现在这里。` }),
          model.rows.length ? null : el('button', { type: 'button', class: 'btn', text: t`去发布第一张卡`, onclick: () => { dialog.close(); toast(t`在左栏选一张卡，点它的「⋯」→「发布到工坊…」`, 8000) } }),
        ]),
      ].filter(Boolean))
    }
    draw()
    return box
  }

  /**
   * 投过的作品, the page: the kinds there are (with how many), the states, a search over names and ids, 20 rows a page
   * (上一页 · 第 2/5 页 · 下一页; a new kind, state or search goes back to the first). `view.focus`: a 投稿's id (a
   * notice's ref): its row shown, scrolled to and lit a moment.
   */
  async function submissionsView(view) {
    const ctx = await readSubmissions()
    ctx.focus = view.focus ?? null
    let model = submissionModel(ctx)
    const pick = { type: view.type ?? 'all', status: view.status ?? 'all', query: '', page: 1 }
    const focused = view.focus ? model.rows.find(one => one.ids.includes(view.focus) || one.key === view.focus) : null
    if (focused) Object.assign(pick, { type: 'all', status: focused.hidden ? 'hidden' : 'all' })
    const holds = one => (pick.status === 'hidden' ? one.hidden
      : one.hidden ? false
        : pick.status === 'all' ? true
          // 要处理 here: 被退回 and 拒收 (the summary also brings up a 申诉 answered and not yet seen).
          : pick.status === 'todo' ? ['returned', 'rejected'].includes(one.status)
            : stateOf(one) === pick.status)
    const matches = one => {
      const q = pick.query.trim().toLowerCase()
      return !q || String(one.name ?? '').toLowerCase().includes(q) || String(one.itemId).toLowerCase().includes(q)
    }
    const kindsRow = el('div', { class: 'ws-choice-row ws-subs-kinds', role: 'group', 'aria-label': t`种类` })
    const statesRow = el('div', { class: 'ws-choice-row ws-subs-states', role: 'group', 'aria-label': t`状态` })
    const search = el('input', { type: 'search', class: 'ws-search ws-subs-search', placeholder: t`搜名字或编号`, 'aria-label': t`搜名字或编号`, oninput: event => { pick.query = event.target.value; pick.page = 1; draw() } })
    const list = el('div', { class: 'ws-subs-list' })
    const pager = el('div', { class: 'ws-pager', role: 'navigation', 'aria-label': t`翻页` })
    const chip = (key, text, on, onclick) => el('button', { type: 'button', class: 'btn small ghost ws-choice', 'aria-pressed': on ? 'true' : 'false', 'data-key': key, text, onclick })
    function draw() {
      model = submissionModel(ctx)
      // The answers to a 申诉 seen on this page are no longer 要处理 (from the next time).
      const fresh = model.rows.filter(one => one.appeal?.answer && one.id && !ctx.answersSeen.has(one.id) && !one.hidden)
      if (fresh.length) {
        for (const one of fresh) ctx.answersSeen.add(one.id)
        api('/api/workshop/hidden-submissions', { method: 'POST', body: { answersSeen: fresh.map(one => one.id) } }).catch(() => {})
      }
      const visible = model.rows.filter(one => !one.hidden)
      const kinds = [...KIND_ORDER, 'other'].map(key => [key, visible.filter(one => one.kind === key).length]).filter(([, n]) => n)
      if (pick.type !== 'all' && !kinds.some(([key]) => key === pick.type) && pick.status !== 'hidden') pick.type = 'all'
      const kindsLeft = kindsRow.scrollLeft
      kindsRow.replaceChildren(
        chip('all', t`全部 ${visible.length}`, pick.type === 'all', () => { pick.type = 'all'; pick.page = 1; draw() }),
        ...kinds.map(([key, n]) => chip(key, `${key === 'other' ? t`其他` : TYPE_NAMES()[key]} ${n}`, pick.type === key, () => { pick.type = key; pick.page = 1; draw() })),
      )
      kindsRow.scrollLeft = kindsLeft
      const states = SUBMISSION_FILTERS()
      if (!states.some(([key]) => key === pick.status)) states.splice(1, 0, [pick.status, stateName(pick.status)])
      statesRow.replaceChildren(...states.map(([key, text]) => chip(key, text, pick.status === key, () => { pick.status = key; pick.page = 1; draw() })))
      const rows = model.rows.filter(one => holds(one) && (pick.type === 'all' || one.kind === pick.type) && matches(one))
      const pages = Math.max(1, Math.ceil(rows.length / SUBMISSION_PAGE))
      if (focused && !draw.placed) {
        const at = rows.findIndex(one => one.itemId === focused.itemId)
        if (at >= 0) pick.page = Math.floor(at / SUBMISSION_PAGE) + 1
      }
      pick.page = Math.min(Math.max(1, pick.page), pages)
      const shownRows = rows.slice((pick.page - 1) * SUBMISSION_PAGE, pick.page * SUBMISSION_PAGE)
      list.replaceChildren(shownRows.length
        ? el('ul', { class: 'ws-installed' }, shownRows.map(one => submissionRow(one, ctx, model, draw)))
        : el('p', { class: 'ws-empty-line', text: pick.status === 'hidden' ? t`没有隐藏的投稿。` : pick.query.trim() ? t`没有找到「${pick.query.trim()}」。` : t`这里没有投稿。` }))
      const turn = by => () => { pick.page += by; draw(); body?.scrollTo?.(0, 0) }
      pager.replaceChildren(...(pages > 1 ? [
        el('button', { type: 'button', class: 'btn small ghost ws-page-prev', text: t`上一页`, disabled: pick.page <= 1, onclick: turn(-1) }),
        el('span', { class: 'ws-page-at', text: t`第 ${pick.page}/${pages} 页` }),
        el('button', { type: 'button', class: 'btn small ghost ws-page-next', text: t`下一页`, disabled: pick.page >= pages, onclick: turn(1) }),
      ] : []))
      if (focused && !draw.placed) {
        draw.placed = true
        // Once it is in the window: scrolled to, lit a moment.
        requestAnimationFrame(() => {
          const row = list.querySelector(`li[data-item="${CSS.escape(focused.itemId)}"]`)
          if (!row) return
          row.scrollIntoView({ block: 'center' })
          row.classList.add('ws-flash')
          setTimeout(() => row.classList.remove('ws-flash'), 2400)
        })
      }
    }
    draw()
    return el('div', { class: 'ws-list ws-subs-page' }, [
      el('h2', { class: 'ws-page-title', text: t`投过的作品` }),
      ctx.data.error ? el('p', { class: 'ws-note warn', text: t`工坊后端没连上，显示的是这台设备记下的：${ctx.data.error}` }) : null,
      el('div', { class: 'ws-subs-filters' }, [kindsRow, statesRow, search]),
      list,
      pager,
      el('p', { class: 'hint', text: t`「不再显示」只在这台设备上隐藏，不会删掉投稿。` }),
    ])
  }

  // ─── 通知: the toolbar's 小喇叭 (the user, 2026-12-08) ───
  // Logged in only. Read when the window opens and when a tab is chosen (no timer); the count on the button, the dot on
  // the app's 创意工坊 button. Opened: a line that has been in view is marked read (drawn as unread this once), the count
  // less by it; those further down stay unread until scrolled to.
  const countNotices = () => setDot('notices', (state.notices ?? []).filter(one => !one.read).length)
  async function readNotices() {
    if (!state.loggedIn) {
      state.notices = null
      return countNotices()
    }
    const answer = await api('/api/workshop/notices').catch(() => null)
    if (!answer) return
    state.notices = (answer.notices ?? []).map(one => (state.readIds.has(one.id) ? { ...one, read: true } : one))
    countNotices()
  }
  /** Told read (`all`: every one there is, those not listed too); not taken by the backend, unread again. */
  async function markRead(list, all = false) {
    const ids = list.filter(one => !one.read).map(one => one.id)
    if (!ids.length && !all) return
    const set = read => {
      for (const id of ids) {
        if (read) state.readIds.add(id)
        else state.readIds.delete(id)
        const one = (state.notices ?? []).find(notice => notice.id === id)
        if (one) one.read = read
      }
      countNotices()
    }
    set(true)
    try {
      await api('/api/workshop/notices/read', { method: 'POST', body: all ? { all: true } : { ids } })
    } catch (error) {
      set(false)
      if (all) throw error
    }
  }
  // The 投稿 a notice is about, by its name: the backend writes 「投稿已通过审核」 with the 投稿's id (ref) and no name
  // (the user's screenshot, 2026-12-08: ten of them alike). The names from the 投稿 list read for 投过的作品, kept for the
  // window; not read yet, read once with the notices (not read, the words as they are).
  function keepSubmissionNames(list) {
    if (!Array.isArray(list)) return
    state.submissionList = list
    // By the 投稿's id (审核) and by its 申诉's (the answer).
    state.submissionNames = new Map(list.flatMap(one => [one.id, one.appeal?.id].filter(Boolean).map(id => [id, one.name || one.itemId])))
  }
  // Read again when a notice names a 投稿 not among them (handed in since they were read).
  async function submissionNames(refs = []) {
    if (!state.submissionNames || refs.some(ref => !state.submissionNames.has(ref))) keepSubmissionNames((await api('/api/workshop/submissions').catch(() => null))?.submissions)
    return state.submissionNames ?? new Map()
  }
  /** The panel under its 小喇叭 on a computer (a phone's stylesheet lays it at the bottom), said open on it. */
  function placeNotices(pop, bell) {
    const at = bell.getBoundingClientRect()
    const box = dialog.getBoundingClientRect()
    pop.style.top = `${Math.round(at.bottom - box.top + 6)}px`
    pop.style.right = `${Math.max(8, Math.round(box.right - at.right))}px`
    bell.setAttribute('aria-expanded', 'true')
  }
  function closeNotices() {
    dialog?.querySelector?.('.ws-notices-backdrop')?.remove()
    dialog?.querySelector?.('.ws-notices-pop')?.remove()
    dialog?.querySelector?.('.ws-notices-open')?.setAttribute('aria-expanded', 'false')
  }
  const toggleNotices = () => (dialog.querySelector('.ws-notices-pop') ? closeNotices() : openNotices())
  async function openNotices() {
    if (!state.notices) await readNotices()
    const names = await submissionNames((state.notices ?? []).filter(one => ['review', 'appeal'].includes(one.kind)).map(one => one.ref).filter(Boolean))
    const notices = state.notices ?? []
    const pop = el('div', { class: 'ws-notices-pop', role: 'dialog', 'aria-label': t`通知`, tabindex: '-1' })
    const markAll = guard(async () => {
      await markRead(notices, true)
      pop.querySelectorAll('li.unread').forEach(li => li.classList.remove('unread'))
    })
    const lines = notices.map(one => {
      const goes = NOTICE_GOES[one.kind]
      // Followed: read, whether or not it was seen to be in view. Its target gone (false): its whole text here instead.
      const open = goes && (one.ref || !goes.ref) ? guard(async () => {
        markRead([one])
        line.classList.remove('unread')
        if ((await goes.go(one)) === false) line.classList.add('open')
      }) : null
      const name = names.get(one.ref) ?? (['comment', 'reply'].includes(one.kind) ? state.items.find(item => item.id === String(one.ref).split('#')[0])?.name : null)
      const line = el('li', {
        class: [one.read ? 'read' : 'unread', open ? 'ws-notice-link' : ''].filter(Boolean).join(' '), 'data-notice': one.id,
        ...(open ? { role: 'button', tabindex: '0', onclick: open, onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() } } } : {}),
      }, [
        el('span', { class: 'ws-notice-dot', 'aria-hidden': 'true' }),
        el('span', { class: 'ws-notice-day', text: day(one.at) }),
        // An unlock by its badge (a level has none).
        one.kind === 'achievement' && isBadge(one.ref) ? medals.medal(one.ref, { quiet: true, cls: 'tiny' }) : null,
        el('span', { class: 'ws-notice-main' }, [el('span', { class: 'ws-notice-text' }, [name ? el('strong', { class: 'ws-notice-name', text: t`「${name}」` }) : null, one.text])]),
        // It leads somewhere: said by an arrow at the end of the line, on a phone too.
        open ? el('span', { class: 'ws-notice-go', 'aria-hidden': 'true', text: '›' }) : null,
      ])
      return line
    })
    pop.append(
      el('div', { class: 'ws-notices-head' }, [
        el('h3', { text: t`通知` }),
        notices.length ? el('button', { type: 'button', class: 'btn small ghost ws-notices-all', text: t`全部标为已读`, onclick: markAll }) : null,
      ]),
      notices.length ? el('ul', { class: 'ws-notices' }, lines) : el('p', { class: 'ws-empty-line', text: t`没有通知。审核结果和别人对你作品的回应会出现在这里。` }),
    )
    // The 小喇叭 as it is now: the window may have been drawn again while the notices were read (none: logged out).
    const bell = dialog.querySelector('.ws-notices-open')
    if (!bell || dialog.querySelector('.ws-notices-pop')) return
    // A phone's sheet comes up over a shade (a tap on it closes, as any outside); a computer's panel needs none.
    dialog.append(el('div', { class: 'ws-notices-backdrop', 'aria-hidden': 'true' }), pop)
    placeNotices(pop, bell)
    // Three lines of each (the stylesheet); one that leads nowhere has no other place for the rest: 展开全文.
    for (const line of lines.filter(one => !one.classList.contains('ws-notice-link'))) {
      const text = line.querySelector('.ws-notice-text')
      if (text.scrollHeight <= text.clientHeight + 1) continue
      const more = el('button', {
        type: 'button', class: 'btn-link small ws-notice-more', 'aria-expanded': 'false', text: t`展开全文`, onclick: () => {
          const now = line.classList.toggle('open')
          more.setAttribute('aria-expanded', now ? 'true' : 'false')
          more.textContent = now ? t`收起` : t`展开全文`
        },
      })
      text.after(more)
    }
    pop.focus({ preventScroll: true })
    const byId = new Map(notices.map(one => [one.id, one]))
    whenSeen(pop, lines.filter((_, i) => !notices[i].read), seen => markRead(seen.map(li => byId.get(li.dataset.notice))))
  }

  // Where a notice leads, by its kind (the backend's: schema.sql's triggers and src/creator.js); a kind not here is only
  // its words. `ref`: needs what it names. What is no longer there is said, the panel left open (→ false).
  const toSubmission = async (one, is) => {
    await submissionNames([one.ref])
    const found = state.submissionList?.find(is)
    if (!found) {
      toast(state.submissionList ? t`这份投稿已经不在你的列表里了。` : t`现在读不到投过的作品，过一会儿再点。`)
      return false
    }
    closeNotices()
    jump({ tab: 'mine', view: { kind: 'submissions', focus: found.id } })
  }
  const toComments = async one => {
    const [id, comment] = String(one.ref).split('#')
    // The window just opened: what it reads first, so an item is not said gone before the list is there.
    await loading?.catch(() => {})
    if (!state.items.some(item => item.id === id)) {
      toast(state.sealed.some(item => item.id === id) ? t`「${id}」在深渊区：在「源」里开启后才能看。`
        : t`「${id}」现在在工坊里看不到：可能下架了，或者按分级没有显示（18+ 的要先在「源」里打开成人内容）。`, 8000)
      return false
    }
    closeNotices()
    jump({ tab: 'browse', view: { kind: 'detail', id }, aim: { at: '.ws-comments', comments: true, ...(comment ? { first: `[data-comment="${CSS.escape(comment)}"]` } : {}) } })
  }
  const toMine = at => () => {
    closeNotices()
    jump({ tab: 'mine', aim: { at } })
  }
  const NOTICE_GOES = {
    review: { ref: true, go: one => toSubmission(one, sub => sub.id === one.ref) },
    appeal: { ref: true, go: one => toSubmission(one, sub => sub.appeal?.id === one.ref) },
    comment: { ref: true, go: toComments },
    reply: { ref: true, go: toComments },
    level: { go: toMine('.ws-creator') },
    achievement: { go: toMine('.ws-creator') },
    key: { go: toMine('.ws-key') },
    // 共同更新: one handed in to my item, or what became of mine.
    proposal: { go: toMine('.ws-proposals') },
    'proposal-result': { go: toMine('.ws-proposals') },
  }

  // ─── 创作者等级、成就、称号、Discord (plans/19 第十三节 5) ───

  /** What an unlock says on its card: the level reached, or the achievement and the item it names (mine: named). */
  const unlockText = one => (!isBadge(one.code) ? t`升到了「${one.name}」` : one.item ? t`获得「${badgeWords(one.code, one).name}」：「${one.item.name || one.item.id}」` : t`获得「${badgeWords(one.code, one).name}」`)
  // Mine name their item, an 18+ one too; opened when this app lists it now.
  const mineOf = one => (one.item ? { text: one.item.name || one.item.id, id: state.items.some(item => item.id === one.item.id) ? one.item.id : null } : null)
  /** 编辑展示 (我的发布, and one's own author page): what is kept is read first; saved, my page is read again. */
  async function editBadges() {
    const data = await readCreator()
    if (!data || !Array.isArray(data.badges)) return toast(t`现在读不到你的成就，过一会儿再试。`)
    medals.edit(data, async badges => {
      state.creator = await api('/api/workshop/creator', { method: 'PUT', body: { badges } })
      creatorDot()
      community.forgetProfiles((await community.me().catch(() => null))?.identity?.handle)
      toast(t`主页展示的成就保存了`)
      renderBody()
    })
  }

  /** An unlock not yet seen in 我的发布: its tab's mark and the workshop button's dot. */
  function creatorDot() {
    setDot('creator', (state.creator?.achievements ?? []).filter(one => !one.seen).length)
  }
  async function readCreator() {
    const data = await api('/api/workshop/creator').catch(() => null)
    state.creator = data?.level ? data : null
    creatorDot()
    return state.creator
  }
  const putCreator = guard(async body => {
    state.creator = await api('/api/workshop/creator', { method: 'PUT', body })
    creatorDot()
    renderBody()
  })

  /**
   * 我的发布's 等级与成就: the level and how far to the next, new unlocks as small cards (seen once in
   * view, there until the window is opened again), every
   * achievement with its date and the 称号 to show.
   */
  function creatorPanel(data) {
    if (!data) return null
    const fresh = data.achievements.filter(one => !one.seen || state.unlocksShown.has(one.code))
    const cards = fresh.map(one => el('div', { class: 'ws-unlock', role: 'status', 'data-code': one.code }, [
      el('span', { class: 'ws-here', 'aria-hidden': 'true' }),
      isBadge(one.code) ? medals.medal(one.code, { quiet: true, cls: 'small' }) : null,
      el('span', { class: 'ws-unlock-text', text: unlockText(one) }),
    ]))
    // Seen: told to the backend, the marks gone; not taken (no connection), still new.
    whenSeen(body, cards.filter((_, i) => !fresh[i].seen), async seen => {
      const codes = seen.map(card => card.dataset.code).filter(code => state.creator?.achievements.some(one => one.code === code && !one.seen))
      if (!codes.length) return
      for (const code of codes) state.unlocksShown.add(code)
      const answer = await api('/api/workshop/creator', { method: 'PUT', body: { seen: codes } }).catch(() => null)
      if (!answer || !state.loggedIn) return
      state.creator = answer
      creatorDot()
    })
    const titleBox = el('select', { 'aria-label': t`称号`, onchange: event => putCreator({ title: event.target.value || null }) }, [
      el('option', { value: '', text: t`不挑（显示等级「${data.level.name}」）`, selected: !data.title }),
      ...data.titles.map(one => el('option', { value: one.code, text: one.name, selected: data.title?.code === one.code })),
    ])
    return el('section', { class: 'ws-block ws-creator' }, [
      el('h3', { text: t`等级与成就` }),
      ...cards,
      el('p', { class: 'ws-creator-level' }, [
        el('strong', { text: data.level.name }),
        el('span', { class: 'muted', text: data.next ? t` · 人气 ${data.score}，到 ${data.next.at} 升「${data.next.name}」` : t` · 人气 ${data.score}` }),
      ]),
      // How far to the next level, on a phone (none at the top level).
      data.next?.at > 0 ? el('div', {
        class: 'ws-level-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(data.next.at), 'aria-valuenow': String(Math.min(data.score, data.next.at)),
        'aria-label': t`到「${data.next.name}」的人气`,
      }, [el('span', { style: `width: ${Math.max(0, Math.min(100, (data.score / data.next.at) * 100)).toFixed(1)}%` })]) : null,
      el('p', { class: 'hint', text: t`人气按别人的喜欢、评论、安装和审核通过的条目算，每天更新一次；等级只升不降。` }),
      el('label', { class: 'ws-form-row' }, [el('span', { text: t`称号` }), titleBox]),
      data.achievements.some(one => isBadge(one.code))
        ? el('div', { class: 'ws-achievements' }, [
          // What my page shows, as others see it.
          Array.isArray(data.badges) ? el('div', { class: 'ws-medals-head' }, [el('span', { text: t`主页展示` }), el('button', { type: 'button', class: 'btn small ghost ws-medal-editor', text: t`编辑展示…`, onclick: guard(editBadges) })]) : null,
          medals.shelf(data, { itemOf: mineOf, openItem: browseDetail }) ?? el('p', { class: 'muted small', text: t`主页上一枚都不展示。` }),
          el('details', { class: 'ws-all-achievements' }, [el('summary', { text: t`全部成就（${data.achievements.filter(one => isBadge(one.code)).length}）` }), medals.list(data.achievements.filter(one => isBadge(one.code)), { itemOf: mineOf, openItem: browseDetail })]),
        ])
        : el('p', { class: 'muted small', text: t`还没有成就。第一个条目审核通过就有「开张大吉」。` }),
    ])
  }

  /**
   * 我的发布's Discord: the way into the server, for everyone. Logged in, and with Discord set up on the backend: this
   * account joined to its Discord one, the switch that shows the level there and the 喜报 one (both on once linked, as the
   * backend has it, until turned off).
   * `data`: the level's answer, or null (logged out, or not read).
   */
  function discordPanel(data, { loggedIn = true } = {}) {
    const discord = data?.discord ?? {}
    return el('section', { class: 'ws-block ws-discord' }, [
      el('h3', { text: 'Discord' }),
      el('p', { class: 'ws-discord-join' }, [
        el('span', { text: t`求助、提意见、找卡、聊做卡，都可以来这里。` }),
        el('a', { class: 'btn small', href: DISCORD, target: '_blank', rel: 'noopener noreferrer', text: t`加入服务器` }),
      ]),
      loggedIn ? null : el('p', { class: 'hint', text: t`登录工坊后能关联 Discord，在服务器里显示你的等级。` }),
      ...(discord.available ? [
        el('label', { class: 'check-row' }, [
          el('input', { type: 'checkbox', checked: discord.on === true, disabled: !discord.linked && !discord.on, onchange: event => putCreator({ discord: event.target.checked }) }),
          t`在 Discord 显示我的等级`,
        ]),
        !discord.linked ? el('p', { class: 'hint ws-discord-link' }, [
          t`先关联 Discord 账号才能打开。`,
          el('button', { type: 'button', class: 'btn small', text: t`关联 Discord…`, onclick: linkDiscord }),
        ]) : null,
        discord.on && discord.inServer === false ? el('p', { class: 'ws-note', text: t`先加入服务器，等级才显示得出来。` }) : null,
        discord.on ? el('label', { class: 'check-row' }, [
          el('input', { type: 'checkbox', checked: discord.congrats === true, onchange: event => putCreator({ congrats: event.target.checked }) }),
          t`升级或拿到荣誉时，在 Discord 的喜报频道发一条`,
        ]) : null,
      ] : []),
    ])
  }

  /**
   * 我的发布 (an Android phone's report, 2026-12-07: it took a while to come). What is on this device comes at once: who
   * I am, 发布作品, what was handed in from here, the key. The backend's three parts are asked for together and each put
   * in its place when it comes, 正在读取… there until then: the level (kept from the last time this window was open,
   * shown at once and read again behind), the 投稿 states and the notices.
   */
  async function mineView() {
    // What this device has first (its records, works, the catalog kept here, what is hidden): no connection.
    const first = await readSubmissions({ remote: false })
    const data = first.data
    const account = data.account
    // Logged in or out on this page since the toolbar was drawn: drawn again (the 小喇叭 is for the logged in).
    if (state.loggedIn !== Boolean(account.loggedIn)) {
      community.forget()
      await readLogin()
      queueMicrotask(() => { render(); readNotices() })
    }
    const pending = title => el('section', { class: 'ws-block ws-pending' }, [el('h3', { text: title }), el('p', { class: 'ws-loading', role: 'status', text: t`正在读取…` })])
    // A place a part fills when it comes (display: contents: the part is laid out as if it were there from the start).
    let waiting = 0
    const later = (first, work) => {
      const box = el('div', { class: 'ws-later' }, [first])
      waiting += 1
      work().then(node => box.replaceChildren(...(node ? [node] : [])), () => box.replaceChildren()).finally(() => {
        waiting -= 1
        // What a notice pointed at may have come now, or been moved by what came above it.
        if (box.isConnected) aimNow(!waiting)
      })
      return box
    }
    const page = el('div', { class: 'ws-list ws-mine' }, [
      account.addresses?.length ? null : el('p', { class: 'ws-note', text: t`工坊后端还没有开放：现在只能「只导出文件」交给作者。` }),
      account.loggedIn ? profilePanel(account) : loginPanel(),
      account.loggedIn ? later(state.creator ? creatorPanels(state.creator) : pending(t`等级与成就`), async () => {
        const fresh = await readCreator()
        levelOnProfile(page, fresh)
        return creatorPanels(fresh)
      }) : discordPanel(null, { loggedIn: false }),
      publishPanel(),
      // 共同更新: the updates handed in to my items (each of my items' switch), and mine.
      account.loggedIn ? later(pending(t`更新提交`), () => proposals.minePanel({
        items: [...new Map((data.local ?? []).filter(one => one.itemId && (one.submission || one.listed === 'published')).map(one => [one.itemId, { itemId: one.itemId, name: one.name }])).values()],
        redraw: () => renderBody(),
      })) : null,
      // 通知 are the toolbar's 小喇叭 now.
      account.loggedIn
        ? later(submissionsSummary(first), async () => {
          const answer = await api('/api/workshop/submissions').catch(error => ({ submissions: null, error: error.message }))
          keepSubmissionNames(answer.submissions)
          return submissionsSummary({ ...first, pending: false, data: { ...data, ...answer } })
        })
        : submissionsSummary(first),
      keyPanel(account),
      account.loggedIn ? accountPanel() : null,
    ])
    return page
  }

  const creatorPanels = creator => el('div', { class: 'ws-later' }, [creatorPanel(creator), discordPanel(creator)])

  /** The level beside my name, once it is read (none, or another, since the page was drawn). */
  function levelOnProfile(page, creator) {
    const line = page.querySelector('.ws-profile-line')
    if (!line) return
    const name = creator?.level?.name ?? ''
    let badge = line.querySelector('.ws-badge')
    if (!name) return badge?.remove()
    if (!badge) line.append(badge = el('span', { class: 'ws-badge ws-phone-only' }))
    badge.textContent = name
  }

  return { open: guard(open), openLit: guard(openLit), openItem: guard(openItem), checkAtStart: () => checkAtStart().catch(() => {}), login: then => askLogin(then), installModFile, installedElsewhere: () => installedElsewhere().catch(() => {}), watchDownloads: () => downloads.watch(), openAssets: downloads.openAssets,
    assetStarted: async ticket => {
      downloads.started()
      await downloads.watch()
      return downloads.find(ticket)
    } }
}
