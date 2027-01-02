// @ts-check
// Qwen-Audio-TTS on Alibaba Cloud Bailian (DashScope) through a provider set up
// with the 通义千问 template: its key, and its address with /compatible-mode/v1
// swapped for DashScope's own /api/v1 (the compatible mode has no /audio/speech).
// 配图与声音 picks the provider, the model and, if wanted, which voices to offer;
// none listed = a few system voices of that model (a voice goes with its own model only). A reply's
// [emotion] tags become the request's instruction, for the models that take one in plain words.
// CosyVoice answers at the same address; Qwen3-TTS at another, with a body of its own. The service answers with a
// link to the audio (24 hours), fetched at once.
import { fetchBytes, providerError, providerRequest } from '../providers.mjs'
import { httpError } from '../store.mjs'
import { audioOf } from './cloud.mjs'
import { msg } from '../i18n.mjs'
import { QWEN_TTS_MODELS } from '../../web/shared/voice-models.js'

export { QWEN_TTS_MODELS }

// DashScope keeps an instruction this short (CosyVoice's limit; Qwen-Audio's is not stated).
const INSTRUCTION_MAX = 100

// The system voices both qwen-audio-3.1 models have (the plus model has only these).
/** @type {[string, () => string][]} */
const SYSTEM = [
  ['longanhuan_v3.1', () => msg`龙安欢（女声）`],
  ['longanlingxin_v3.1', () => msg`龙安灵心（女声）`],
  ['longanfengyue_v3.1', () => msg`龙安风悦（女声）`],
  ['xunanchuan_v3.1', () => msg`许南川（男声）`],
]
export const QWEN_VOICES = SYSTEM.map(([id]) => id)
// The other models' system voices, a few of each (Bailian's voice lists, 2026-12-16), the first that matches.
/** @type {[RegExp, () => (string | string[])[]][]} */
const MODEL_VOICES = [
  [/^qwen-audio-3\.0-tts-plus/, () => ['longanlingxin', 'longanlufeng']],
  [/^qwen-audio-3\.0-/, () => ['longanfengyue', 'longanyuanfei', 'longanlingxi', 'longanxiaoxin']],
  [/^qwen\d?(\.\d+)?-tts-/, () => [
    ['Cherry', msg`芊悦（女声）`], ['Serena', msg`苏瑶（女声）`], ['Chelsie', msg`千雪（女声）`], ['Momo', msg`茉兔（女声）`], ['Vivian', msg`十三（女声）`], ['Maia', msg`四月（女声）`],
    ['Ethan', msg`晨煦（男声）`], ['Moon', msg`月白（男声）`], ['Kai', msg`凯（男声）`], ['Nofish', msg`不吃鱼（男声）`],
  ]],
  // Only voices cloned or designed for them.
  [/^cosyvoice-v3\.5-/, () => []],
  [/^cosyvoice-v3-plus/, () => ['longanyang', 'longanhuan']],
  [/^cosyvoice-v3-/, () => ['longanyang', 'longanhuan_v3', 'longhuhu_v3', 'longxiaochun_v3']],
  [/^cosyvoice-v2/, () => ['longyingxiao', 'longjiqi', 'longhouge', 'longanli']],
]

/** The system voices as listed when none are written: those of the model picked. */
export function qwenDefaultVoices(model = QWEN_TTS_MODELS[0]) {
  const own = MODEL_VOICES.find(([name]) => name.test(model))?.[1]
  if (!own) return SYSTEM.map(([id, name]) => ({ id, name: name() }))
  return own().map(voice => (Array.isArray(voice) ? { id: voice[0], name: voice[1] } : { id: voice, name: '' }))
}

// The models that take an instruction in plain words: CosyVoice's others refuse it, or want fixed phrases.
const takesInstruction = model => /^qwen-audio-|^cosyvoice-v3\.5-/.test(model)
const isQwenTts = model => /^qwen\d?(\.\d+)?-tts-/.test(model)

/** A provider on DashScope (the 通义千问 template, the international site, or a workspace address). */
export const isDashscope = provider => Boolean(provider) && provider.api !== 'anthropic-messages' && /(^https?:\/\/[^/]*\.aliyuncs\.com)(\/|$)/i.test(String(provider.baseURL ?? ''))

/** DashScope's own API beside the provider's OpenAI-compatible address: https://<host>/api/v1. */
export function dashscopeBase(provider) {
  const base = String(provider?.baseURL ?? '').replace(/\/+$/, '')
  if (/\/compatible-mode\/v1$/i.test(base)) return base.replace(/\/compatible-mode\/v1$/i, '/api/v1')
  if (/\/api\/v1$/i.test(base)) return base
  return `${new URL(base).origin}/api/v1`
}

/** Where a model's speech is asked for, under DashScope's own API. */
export const qwenSpeechPath = model => (isQwenTts(model) ? '/services/aigc/multimodal-generation/generation' : '/services/audio/tts/SpeechSynthesizer')

/** The request's body: MP3 and the instruction (only when there is one); Qwen3-TTS takes neither. */
export function qwenSpeechRequest({ model, voice, text, instructions }) {
  if (isQwenTts(model)) return { model, input: { text, voice } }
  const instruction = takesInstruction(model) ? String(instructions ?? '').trim().slice(0, INSTRUCTION_MAX) : ''
  return { model, input: { text, voice, format: 'mp3', ...(instruction ? { instruction } : {}) } }
}

export function createQwenSource() {
  const voicesOf = media => (media.qwenTtsVoices?.length ? media.qwenTtsVoices : qwenDefaultVoices(media.qwenTtsModel))
  const providerOf = ({ media, providers }) => providers.find(p => p.id === media.qwenTtsProvider)
  return {
    id: 'qwen',
    get label() {
      return msg`通义千问朗读`
    },
    chunkMax: 300,
    emotion: media => (takesInstruction(media.qwenTtsModel) ? 'instruction' : 'none'),
    model: media => media.qwenTtsModel,
    configured: ctx => Boolean(ctx.media.qwenTtsModel) && Boolean(providerOf(ctx)) && providerOf(ctx).api !== 'anthropic-messages',
    list: ({ media }) => voicesOf(media).map(v => ({ ref: `qwen:${v.id}`, label: v.name ? `${v.name} · ${v.id}` : v.id })),
    target: rest => (rest ? { voice: rest } : null),
    async synth({ voice, text, instructions }, ctx) {
      const { media, proxy, signal } = ctx
      const provider = providerOf(ctx)
      if (!provider) throw httpError(400, msg`还没选通义千问朗读用的供应商：在「配图与声音 → 朗读来源」里选用「通义千问」模板建的那个`)
      const model = media.qwenTtsModel
      const native = { ...provider, baseURL: dashscopeBase(provider) }
      let json
      try {
        const reply = await providerRequest(native, qwenSpeechPath(model), { body: qwenSpeechRequest({ model, voice, text, instructions }), signal, proxy: proxy() })
        json = JSON.parse(reply.buffer.toString('utf8'))
      } catch (error) {
        if (signal?.aborted) throw error
        const hint = error.providerStatus === 404 ? msg`（「${provider.name}」不是阿里云百炼的地址：要选用「通义千问」模板建的供应商）`
          : error.providerStatus === 400 ? msg`（模型名不对，或者音色不属于这个模型：换了模型要换成它自己的音色，qwen-audio-3.1 的系统音色以 _v3.1 结尾）`
            : ''
        throw httpError(502, `${providerError(provider, error)}${hint}`)
      }
      const audio = json?.output?.audio
      try {
        if (audio?.data) return audioOf(Buffer.from(audio.data, 'base64'))
        if (!audio?.url) throw new Error(msg`没有返回声音${json?.message ? msg`（${json.message}）` : ''}`)
        // A link to the audio on Alibaba Cloud's storage (signed, no key): reached the way the provider is.
        const file = await fetchBytes(audio.url, { signal, proxy: provider.proxy === 'direct' ? null : proxy() })
        return audioOf(file.buffer, { contentType: file.contentType })
      } catch (error) {
        if (signal?.aborted) throw error
        throw httpError(502, msg`${provider.name} · ${model}：${error.message}`)
      }
    },
  }
}
