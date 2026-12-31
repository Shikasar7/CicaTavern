// @ts-check
// 表情包 (plans/27): each cast member's own stickers, one picture per mood, kept with the card (server/stickers.mjs,
// cards/<id>/stickers.json). A reply sends one with 【表情包|名字|情绪】 on a line of its own; the group chat draws it
// (web/group-chat.js). What a pack holds, how a mood written by the model is matched to one of a pack's, and how a
// sticker is drawn (server/stickers.mjs) are here, for both sides. Pure functions; no \p{} or Intl.

/** The moods a new pack starts with: the word, what it looks like (for a model that draws from words), tags for one that draws from tags. */
export const MOODS = [ // i18n-ignore: the moods are words the model reads and writes
  { mood: '开心', hint: '开心地笑，眼睛弯成月牙', tags: 'laughing, closed eyes, happy' }, // i18n-ignore: words the model reads and writes
  { mood: '卖萌', hint: '歪头眨一只眼，比个剪刀手', tags: 'head tilt, one eye closed, v sign' }, // i18n-ignore: words the model reads and writes
  { mood: '害羞', hint: '双手捧着红红的脸，低头笑', tags: 'blush, hands on own cheeks, looking down, smile' }, // i18n-ignore: words the model reads and writes
  { mood: '惊讶', hint: '嘴巴张成圆形，眼睛瞪得圆圆的', tags: 'surprised, wide eyes, open mouth' }, // i18n-ignore: words the model reads and writes
  { mood: '委屈', hint: '眼泪汪汪，嘟着嘴', tags: 'teary eyes, pout' }, // i18n-ignore: words the model reads and writes
  { mood: '得意', hint: '叉腰，得意地扬起下巴', tags: 'hands on hips, smug, chin up' }, // i18n-ignore: words the model reads and writes
  { mood: '比心', hint: '双手在胸前比一个爱心', tags: 'heart hands' }, // i18n-ignore: words the model reads and writes
  { mood: '无语', hint: '半眯着眼，额头挂一滴汗，一脸无语', tags: 'half-closed eyes, sweatdrop, expressionless' }, // i18n-ignore: words the model reads and writes
  { mood: '嫌弃', hint: '皱眉撇嘴，身子往后躲', tags: 'disgusted, frown, leaning back' }, // i18n-ignore: words the model reads and writes
  { mood: '心虚', hint: '眼神飘到一边，冒冷汗干笑', tags: 'looking away, nervous smile, sweat' }, // i18n-ignore: words the model reads and writes
  { mood: '生气', hint: '鼓起脸颊，头上冒出生气的符号', tags: 'angry, puffed cheeks, anger vein' }, // i18n-ignore: words the model reads and writes
  { mood: '哭哭', hint: '放声大哭，眼泪像两条小河', tags: 'crying, streaming tears, open mouth' }, // i18n-ignore: words the model reads and writes
  { mood: '晕倒', hint: '眼睛变成蚊香圈，头晕得快倒了', tags: 'dizzy, swirly eyes' }, // i18n-ignore: words the model reads and writes
  { mood: '困了', hint: '打着哈欠，睡眼惺忪', tags: 'yawning, sleepy, half-closed eyes' }, // i18n-ignore: words the model reads and writes
  { mood: '偷看', hint: '从画面边上探出半张脸偷看', tags: 'peeking, partially visible face, from side' }, // i18n-ignore: words the model reads and writes
]

/** How a pack is drawn: its name on the page is the page's (web/stickers.js). */
export const STYLES = ['half', 'full', 'head']
export const DEFAULT_STYLE = 'half'

export const ITEMS_MAX = 40
export const MOOD_MAX = 12
export const EXTRA_MAX = 200
// At most this many stickers in one reply are shown; more is the model getting carried away.
export const SHOWN_MAX = 3

// Words a model may write for a mood, by the default moods: the first of a pack's moods they point to.
/** @type {[string, RegExp][]} */
const NEAR = [ // i18n-ignore: words the model writes
  ['开心', /高兴|快乐|大笑|哈哈|笑|开心|欢/], // i18n-ignore: words the model writes
  ['卖萌', /萌|可爱|眨眼|wink|嘿嘿/i], // i18n-ignore: words the model writes
  ['害羞', /羞|脸红|腼腆|不好意思/], // i18n-ignore: words the model writes
  ['惊讶', /惊|震惊|吃惊|诧异|啊？/], // i18n-ignore: words the model writes
  ['委屈', /委屈|可怜|泪汪汪|呜/], // i18n-ignore: words the model writes
  ['得意', /得意|骄傲|臭美|哼|嘚瑟/], // i18n-ignore: words the model writes
  ['比心', /比心|爱心|爱你|喜欢你|么么/], // i18n-ignore: words the model writes
  ['无语', /无语|无奈|扶额|汗|……/], // i18n-ignore: words the model writes
  ['嫌弃', /嫌弃|鄙视|厌恶|白眼|嫌/], // i18n-ignore: words the model writes
  ['心虚', /心虚|尴尬|干笑|冷汗/], // i18n-ignore: words the model writes
  ['生气', /生气|愤怒|恼|气鼓鼓|怒|哼/], // i18n-ignore: words the model writes
  ['哭哭', /哭|大哭|伤心|难过|泪/], // i18n-ignore: words the model writes
  ['晕倒', /晕|头晕|倒/], // i18n-ignore: words the model writes
  ['困了', /困|睡|哈欠|晚安/], // i18n-ignore: words the model writes
  ['偷看', /偷看|偷瞄|探头|围观|偷偷/], // i18n-ignore: words the model writes
]

const clip = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/**
 * Which of a pack's items a mood written in a reply means: the one of that name, else the one a near word points to
 * (笑 → 开心, 脸红 → 害羞), else null.
 * @param items - a pack's items ({ mood }); only those with a picture when `drawn`.
 */
export function moodIn(items, word, { drawn = false } = {}) {
  const list = (items ?? []).filter(item => item && (!drawn || item.file))
  const want = clip(String(word ?? ''), 40)
  if (!want) return null
  const exact = list.find(item => item.mood === want)
  if (exact) return exact
  const contained = list.find(item => item.mood.length >= 2 && (want.includes(item.mood) || item.mood.includes(want)))
  if (contained) return contained
  for (const [mood, pattern] of NEAR) {
    if (!pattern.test(want)) continue
    const found = list.find(item => item.mood === mood)
    if (found) return found
  }
  return null
}

/** A pack as it is kept: { style, extra, items: [{ id, mood, file?, source?, backend?, at?, locked? }] }. */
export function cleanPack(value) {
  const seen = new Set()
  const items = []
  for (const item of Array.isArray(value?.items) ? value.items : []) {
    const mood = clip(item?.mood, MOOD_MAX)
    const id = /^[\w-]{1,40}$/.test(String(item?.id ?? '')) ? item.id : ''
    if (!mood || !id || seen.has(mood) || items.length >= ITEMS_MAX) continue
    seen.add(mood)
    items.push({
      id, mood,
      ...(/^[\w-]{1,64}\.(png|jpg|webp|gif)$/.test(String(item.file ?? '')) ? { file: item.file } : {}),
      ...(['drawn', 'upload', 'sprite'].includes(item.source) ? { source: item.source } : {}),
      ...(typeof item.backend === 'string' && item.backend ? { backend: item.backend.slice(0, 40) } : {}),
      ...(Number.isFinite(item.at) ? { at: item.at } : {}),
      ...(item.locked ? { locked: true } : {}),
      // Made small on the page already (web/stickers.js shrink): a drawn one comes as the backend gave it.
      ...(item.small ? { small: true } : {}),
      // Being drawn (server/stickers.mjs draw): 'queued' | 'drawing' | 'failed', with why it failed or what to know.
      ...(['queued', 'drawing', 'failed'].includes(item.state) ? { state: item.state } : {}),
      ...(typeof item.error === 'string' && item.error ? { error: item.error.slice(0, 200) } : {}),
      ...(typeof item.note === 'string' && item.note ? { note: item.note.slice(0, 200) } : {}),
    })
  }
  return { style: STYLES.includes(value?.style) ? value.style : DEFAULT_STYLE, extra: clip(value?.extra, EXTRA_MAX), items }
}

/** What each cast member may send this turn (server/prompt.mjs groupFormat): { 名字: [moods with a picture] }, none left empty. */
export function sendable(packs, roster) {
  const out = {}
  for (const entry of roster ?? []) {
    const moods = (packs?.[entry?.id]?.items ?? []).filter(item => item.file).map(item => item.mood)
    if (entry?.name && !entry.player && moods.length) out[String(entry.name).trim()] = moods
  }
  return out
}
