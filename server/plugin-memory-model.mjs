// @ts-check
// A memory plugin may opt into the user's *one* tidy selection. This is separate from the built-in
// tidy's historical fallback chain. Resolve once against a single snapshot, never the plugin's inputs.
import { createHash } from 'node:crypto'
import { pluginPermissionOf } from './global-scripts.mjs'
import { pluginsNow } from './plugins.mjs'
import { pluginRunnable } from '../web/shared/plugin-state.js'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'

export const canTidy = plugin => pluginRunnable(plugin) && ['system', 'messages', 'model'].every(code => plugin.uses.includes(code))

export function memorySelection(chat, settings, providers) {
  const pick = settings.memory?.tidy?.model ?? 'helper'
  const ref = pick === 'helper' ? settings.media?.helperModel : pick === 'chat' ? chat.model || settings.model : pick
  if (typeof ref !== 'string' || !ref.includes('/')) return null
  const at = ref.indexOf('/')
  const provider = providers.find(item => item.id === ref.slice(0, at))
  const model = provider?.models?.find(item => item.id === ref.slice(at + 1))
  if (!model || provider.storyOnly) return null
  // Display only the model label; never include the provider name, address, options or private headers.
  const name = String(model.label || model.id).trim()
  const label = !name || /[:@?#\\]|[\r\n]/.test(name) ? msg`已指定的模型` : name.slice(0, 80)
  const marker = createHash('sha256').update(JSON.stringify([chat.id, pick, ref, provider.api, provider.baseURL, label])).digest('base64url')
  return { label, marker, target: { api: true, provider, modelId: model.id, model: ref } }
}

// Only these opt-in fields request the higher ceiling; the ordinary generate path ignores
// maxTokens supplied by arbitrary scripts. A stale model ref must never fall through to chat.
export const isMemoryRequest = config => config.memoryModel === true || config.memoryModelRef !== undefined ||
  config.memoryMaxTokens !== undefined || config.memoryThinking !== undefined

export async function checkedTidy(store, chat, { plugin, raw, config }) {
  const prompts = config.ordered_prompts
  // No limit given: the same as any plugin's call (engine.mjs, pluginCap).
  const { memoryMaxTokens, memoryThinking = 'off' } = config
  if (memoryMaxTokens !== undefined && (!Number.isInteger(memoryMaxTokens) || memoryMaxTokens < 1 || memoryMaxTokens > 65536)) {
    throw httpError(400, msg`记忆整理输出上限必须是 1 至 65536 的整数`)
  }
  if (!['on', 'off', 'inherit'].includes(memoryThinking)) throw httpError(400, msg`请选择记忆整理的思考方式`)
  if (!raw || !Array.isArray(prompts) || !prompts.length ||
      prompts.some(item => !['system', 'user'].includes(item?.role) || typeof item.content !== 'string') ||
      prompts.at(-1).role !== 'user' || !prompts.at(-1).content.trim() || (config.max_chat_history ?? 0) !== 0) {
    throw httpError(400, msg`记忆整理只接受明确提供的资料，不读取额外对话`)
  }
  const meta = await store.getGlobalScripts()
  if (!plugin || !canTidy(pluginsNow(meta).find(one => one.id === plugin)) || pluginPermissionOf(meta, plugin).generate !== 'allow') {
    throw httpError(403, msg`只有已启用且获准调用模型的记忆插件可以整理`)
  }
  const [settings, providers] = await Promise.all([store.getSettings(), store.getProviders()])
  if (settings.memory?.enabled) throw httpError(409, msg`内置长期记忆已开启，已暂停插件整理`)
  if (config.memoryModel !== true) {
    if (config.memoryModelRef !== undefined || ![false, undefined].includes(config.memoryModel)) throw httpError(409, msg`整理模型选择已变化，请刷新后重新确认`)
    const ref = chat.model || settings.model
    const at = String(ref ?? '').indexOf('/')
    const provider = at > 0 && providers.find(p => p.id === ref.slice(0, at))
    const modelId = provider && ref.slice(at + 1)
    if (!provider?.models?.some(m => m.id === modelId)) throw httpError(400, msg`当前对话模型不可用，请重新选择对话模型`)
    if (provider.storyOnly) throw httpError(400, msg`当前对话的模型只写对话正文，请在记忆簿底部选择“整理用”的模型`)
    return { target: { api: true, provider, modelId, model: ref }, memoryMaxTokens, memoryThinking, chatThinking: chat.thinking }
  }
  const selection = memorySelection(chat, settings, providers)
  if (!selection) throw httpError(400, msg`没有可用的整理模型，请在记忆簿底部选择“整理用”的模型`)
  if (config.memoryModelRef !== selection.marker) throw httpError(409, msg`整理模型或对话已变化，请刷新后重新确认`)
  return { target: selection.target, memoryMaxTokens, memoryThinking, chatThinking: settings.memory?.tidy?.model === 'chat' ? chat.thinking : undefined }
}
