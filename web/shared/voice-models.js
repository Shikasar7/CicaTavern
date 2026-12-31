// @ts-check
// The speech models each 朗读来源 offers to pick from, and what a model of its own may be called: one list for the
// page (web/media.js) and the server (server/voice/, server/media.mjs). The lists are only offers: a newer model is
// typed by hand. From the services' own documents, 2026-12-16 (MOSS 2.0 Pro preview: platform.moss.cn/en/docs/models,
// 2026-12-18). Pure, so Node can test it.

/** Recommended first; free ones and what sets one apart are said by the page (web/media.js modelNotes). */
export const FISH_MODELS = ['s3-pro', 's3-pro-free', 'drama-3', 's2.1-pro', 's2-pro']
export const MINIMAX_MODELS = ['speech-2.8-hd', 'speech-2.8-turbo', 'speech-2.6-hd', 'speech-2.6-turbo', 'speech-02-hd', 'speech-02-turbo', 'speech-01-hd', 'speech-01-turbo']
export const MOSS_MODELS = ['moss-tts-2.0-pro-preview', 'moss-tts-2.0-flash-preview', 'moss-tts-1.5-flash', 'moss-tts-1.0-pro']
export const QWEN_TTS_MODELS = [
  'qwen-audio-3.1-tts-plus', 'qwen-audio-3.1-tts-flash', 'qwen-audio-3.0-tts-plus', 'qwen-audio-3.0-tts-flash', 'qwen3-tts-flash',
  'cosyvoice-v3.5-plus', 'cosyvoice-v3.5-flash', 'cosyvoice-v3-plus', 'cosyvoice-v3-flash', 'cosyvoice-v2',
]
export const GEMINI_TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']
// Google turns these off on 2026-12-18 and names the 3.8 models in their place: a saved one becomes the first.
export const GEMINI_TTS_GONE = ['gemini-3.1-flash-tts-preview', 'gemini-2.5-pro-preview-tts', 'gemini-2.5-flash-preview-tts']
export const OPENAI_TTS_MODELS = ['gpt-4o-mini-tts', 'tts-1', 'tts-1-hd', 'FunAudioLLM/CosyVoice2-0.5B']

// What a service's speech model is called. Fish answers a name it does not know with its paid default instead of an
// error, so one of another service's is not sent to it.
const NAMES = {
  fish: /^(?:s\d|drama)[\w.-]{0,40}$/,
  minimax: /^speech-[\w.-]{1,40}$/,
  moss: /^moss-tts-[\w.-]{1,60}$/,
  qwen: /^(?:qwen-audio|qwen\d?(?:\.\d+)?-tts|cosyvoice)-[\w.-]{1,60}$/,
}
export const isSpeechModel = (source, model) => NAMES[source]?.test(String(model ?? '')) ?? false

// Relays may prefix model and voice IDs with Han characters. Explicit ranges work on Android's Node without ICU.
// Keep the existing punctuation and UTF-16 length limits (voice references are stored in bounded fields).
const mediaId = /^[\w.:/@+\u3007\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{2a6df}\u{2a700}-\u{2ee5f}\u{30000}-\u{323af}-]+$/u
export const isMediaModel = id => id.length <= 120 && mediaId.test(id)
export const isVoiceId = id => id.length <= 200 && mediaId.test(id)

// Separate bare IDs before checking lengths, so one overlong item cannot swallow its neighbours.
export function splitVoiceLine(line) {
  const ids = line.split(/[,，]/)
  return ids.length > 1 && ids.every(id => mediaId.test(id.trim())) ? ids : [line]
}

// Old forms also accept "温柔 coral". Quote a Chinese ID when its label would be read as the ID on save.
const asciiId = /^[\w.:/@+-]{1,200}$/
export const voiceNameFirst = (first, last) => !asciiId.test(first) && asciiId.test(last)
export function voiceListText(list) {
  return (list ?? []).map(({ id, name }) => {
    if (!name) return id
    const explicit = voiceNameFirst(id, name.trim().split(/\s+/).at(-1))
    return (explicit ? '"' + id + '"' : id) + ' ' + name
  }).join('\n')
}

/** Which of a provider's models read aloud, by name (the list it gives has all of them). */
export const speaksByName = id => /(?:^|[-_/.])(?:tts|speech)(?:$|[-_/.\d])|cosyvoice|indextts|fish-speech|kokoro|sovits/i.test(id) && !/realtime|transcri|asr|whisper|ttsd|voice-design/i.test(id)

// Characters that show as nothing: zero-width ones, direction marks, the byte order mark.
const unseen = code => (code >= 0x200b && code <= 0x200f) || (code >= 0x2028 && code <= 0x202e) || code === 0x2060 || code === 0xfeff
/**
 * A name, address or key as pasted from a page: nothing invisible in it, no quotes round it, full-width letters and
 * signs as plain ones (by code: the phone's Node has no ICU for normalize).
 */
export function plainText(value) {
  const plain = [...String(value ?? '')].map(char => {
    const code = char.charCodeAt(0)
    return unseen(code) ? '' : code >= 0xff01 && code <= 0xff5e ? String.fromCharCode(code - 0xfee0) : code === 0x3000 ? ' ' : char
  }).join('')
  return plain.trim().replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, '').trim()
}

/**
 * An address as typed, with the http:// or https:// left out put in: http for this machine and the home network
 * (a name with no dot, an address in numbers, one ending in .local), https for the rest. What is no address
 * (a user name a browser filled in) comes back as it is, to be refused.
 */
export function plainAddress(value) {
  const text = plainText(value)
  const host = /^([a-z0-9][a-z0-9.-]*)(:\d{2,5})?(?:\/\S*)?$/i.exec(text)
  if (!host || /^https?$/i.test(host[1]) || (!host[1].includes('.') && !host[2] && host[1].toLowerCase() !== 'localhost')) return text
  return `${!host[1].includes('.') || /^[\d.]+$/.test(host[1]) || /\.local$/i.test(host[1]) ? 'http' : 'https'}://${text}`
}

/** A model of these services as pasted: their names are all small letters, their pages show them with capitals. */
export const plainModel = value => plainText(value).toLowerCase()
