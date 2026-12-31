// @ts-check
// Model providers: external APIs (OpenAI-compatible, OpenAI Responses,
// Anthropic Messages, Gemini's own). Keys are sent to the
// server once and never come back; the form only shows their last characters.
import { t } from '/i18n.js'
import { CHATGPT, CHATGPT_TAGS, initChatgpt } from '/chatgpt.js'

const PLACEHOLDER = {
  'openai-completions': 'https://api.deepseek.com/v1',
  'openai-responses': 'https://api.openai.com/v1',
  'anthropic-messages': 'https://api.anthropic.com',
  'google-generative': 'https://generativelanguage.googleapis.com/v1beta',
}
const URL_HINT = {
  'openai-completions': t`写到 /v1 为止（DeepSeek、Kimi、智谱、OpenRouter、本机中转都是这种）。请求发到 …/chat/completions。`,
  'openai-responses': t`写到 /v1 为止。请求发到 …/responses，不在对方服务器保存对话。`,
  'anthropic-messages': t`可以省略 /v1。请求发到 …/v1/messages，自动加缓存断点。`,
  'google-generative': t`写到 /v1beta 为止（写成 OpenAI 兼容的 …/v1beta/openai 也行）；Agent Platform（Vertex AI）写到 …/locations/global/publishers/google。请求发到 …/models/模型:streamGenerateContent，安全过滤设为最宽松，联网用 Google 搜索。`,
}

// Agent Platform's setup (one line each).
const AGENT_PLATFORM_STEPS = [
  t`先在控制台启用 Agent Platform API，再二选一：`,
  t`① API Key（推荐）：在「API 和服务 → 凭据」创建，粘贴进来；把地址里的 PROJECT_ID 换成项目 ID（项目选择器里的「ID」，不是项目名称）。`,
  t`② JSON 凭据（组织不让建 API Key 时）：服务账号的 JSON 密钥（「IAM → 服务账号」新建，角色选「Vertex AI 用户」，在「密钥」页添加），项目 ID 自动读取；或者 gcloud auth application-default login 生成的 application_default_credentials.json（Windows 在 %APPDATA% 下的 gcloud 文件夹里），地址里的 PROJECT_ID 要手动换。`,
]
const AGENT_PLATFORM_CHECK = t`获取模型列表：用 API Key 时会把常见的 Gemini 模型逐个试一遍（不花钱），列出这个项目能用的；更新的模型手动填。`

// Starting points for a new provider. Model ids change often: the note asks to
// check them with 「从接口获取模型列表」 once the key is in. site = where to sign
// up, keys = where the key is made (the console's front page when its key page
// has no stable address).
const TEMPLATES = [
  // First, anything else (a relay, a service of one's own): a blank form, with how to fill it in.
  {
    name: t`自定义`, custom: true, api: 'openai-completions', baseURL: '', apiKeyEnv: '', proxy: 'global',
    models: [],
    note: t`模板里没有的服务（中转站、自己部署的接口等）：名称自己起；接口类型照对方的说明选，大多是已经选好的「OpenAI 兼容（Chat Completions）」；Base URL 填对方给的地址，通常以 /v1 结尾；填好 Key 后点「从接口获取模型列表」挑模型，没有列表就照对方写的模型 ID 填，一行一个。国内的服务把「网络」改成「直连」。`,
    check: '',
  },
  {
    name: 'Anthropic', api: 'anthropic-messages', baseURL: 'https://api.anthropic.com', apiKeyEnv: 'ANTHROPIC_API_KEY', proxy: 'global', cacheTtl: '1h',
    site: 'https://www.anthropic.com/api', keys: 'https://console.anthropic.com/settings/keys',
    models: [{ id: 'claude-opus-5-5', label: 'Opus 5.5' }, { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' }, { id: 'claude-haiku-5-5', label: 'Haiku 5.5' }, { id: 'claude-fable-5-2', label: 'Fable 5.2' }],
    note: t`官方 API，按量计费，密钥在 console.anthropic.com 创建。和「Claude 订阅」是两回事：订阅额度不能当 API Key 用。`,
  },
  {
    name: 'OpenAI', api: 'openai-responses', baseURL: 'https://api.openai.com/v1', apiKeyEnv: 'OPENAI_API_KEY', proxy: 'global',
    site: 'https://platform.openai.com', keys: 'https://platform.openai.com/api-keys',
    models: [{ id: 'gpt-6.3-astra' }, { id: 'gpt-6.2-sol' }],
    note: t`ChatGPT 的官方 API，密钥在 platform.openai.com 创建；ChatGPT 会员不含 API 额度。缓存由 OpenAI 自动处理。`,
  },
  {
    name: 'DeepSeek', api: 'openai-completions', baseURL: 'https://api.deepseek.com/v1', apiKeyEnv: 'DEEPSEEK_API_KEY', proxy: 'direct',
    site: 'https://platform.deepseek.com', keys: 'https://platform.deepseek.com/api_keys',
    models: [{ id: 'deepseek-flash' }, { id: 'deepseek-v4-pro' }],
    note: t`密钥在 platform.deepseek.com 创建，国内直连。前缀不变时自动命中缓存，很便宜。`,
  },
  {
    name: 'Gemini API', api: 'google-generative', baseURL: 'https://generativelanguage.googleapis.com/v1beta', apiKeyEnv: 'GEMINI_API_KEY', proxy: 'global',
    site: 'https://aistudio.google.com', keys: 'https://aistudio.google.com/apikey',
    models: [{ id: 'gemini-4-carbon' }, { id: 'gemini-3.8-flash' }],
    note: t`Google AI Studio 的 Gemini API（原生接口，和 SillyTavern 的「Google AI Studio」一样），密钥在 aistudio.google.com 创建，需要走代理。以前用 OpenAI 兼容接口建的，可以在这里把「接口类型」改成「Gemini 原生」，Base URL 不用动。`,
  },
  // Agent Platform (once Vertex AI): an API key, or a JSON credential where an organization allows none (accounts: where
  // that is made). check: what to say of the model list, in place of the usual line. Gemini native by default (the thinking
  // shown, Google Search, the loosest filters); OpenAI-compatible for the Model Garden's other models (vertexAddress).
  {
    name: 'Gemini Agent Platform', api: 'google-generative', baseURL: 'https://aiplatform.googleapis.com/v1/projects/PROJECT_ID/locations/global/publishers/google', apiKeyEnv: '', proxy: 'global',
    site: 'https://console.cloud.google.com/vertex-ai', keys: 'https://console.cloud.google.com/apis/credentials', accounts: 'https://console.cloud.google.com/iam-admin/serviceaccounts',
    models: [{ id: 'gemini-4-carbon' }, { id: 'gemini-4-argon' }],
    // One line each (the note keeps its line breaks).
    note: [
      t`Google Cloud 的 Agent Platform（原 Vertex AI）。新账号的 300 美元赠金能用在这里，AI Studio 的密钥不行。需要走代理，模型 ID 直接写「gemini-…」。`,
      t`走 Gemini 原生接口：能显示思考过程、用 Google 搜索联网，安全过滤设为最宽松。`,
      t`要用 Model Garden 里 Gemini 以外的开放模型（Llama、DeepSeek 等），把「接口类型」改成「OpenAI 兼容」，地址会自动换，模型 ID 写成「厂商/模型」。`,
      t`以前用 OpenAI 兼容地址（…/endpoints/openapi）建的供应商照常能用，想要上面这些，把接口类型改成「Gemini 原生」就行。`,
      ...AGENT_PLATFORM_STEPS,
    ].join('\n'),
    check: AGENT_PLATFORM_CHECK,
  },
  {
    name: 'OpenRouter', api: 'openai-completions', baseURL: 'https://openrouter.ai/api/v1', apiKeyEnv: 'OPENROUTER_API_KEY', proxy: 'global',
    site: 'https://openrouter.ai', keys: 'https://openrouter.ai/settings/keys',
    headers: { 'HTTP-Referer': 'http://localhost', 'X-Title': 'Agent Tavern' },
    models: [{ id: 'anthropic/claude-sonnet-5.5' }, { id: 'google/gemini-4-carbon' }, { id: 'deepseek/deepseek-v4.1-flash' }],
    note: t`一个密钥用各家模型，模型 ID 写成「厂商/模型」。主要跑 Claude 的话，用「OpenRouter · Claude」模板：Anthropic 接口能打缓存断点，长对话便宜很多。`,
  },
  {
    name: 'OpenRouter · Claude', api: 'anthropic-messages', baseURL: 'https://openrouter.ai/api', apiKeyEnv: 'OPENROUTER_API_KEY', proxy: 'global', cacheTtl: '1h',
    site: 'https://openrouter.ai', keys: 'https://openrouter.ai/settings/keys',
    models: [{ id: 'anthropic/claude-opus-5.5' }, { id: 'anthropic/claude-sonnet-5.5' }],
    note: t`走 OpenRouter 的 Anthropic 接口，酒馆会打缓存断点。`,
  },
  {
    name: 'Kimi', api: 'openai-completions', baseURL: 'https://api.moonshot.cn/v1', apiKeyEnv: 'MOONSHOT_API_KEY', proxy: 'direct',
    site: 'https://platform.moonshot.cn', keys: 'https://platform.moonshot.cn/console/api-keys',
    models: [{ id: 'kimi-k3.1-pro' }, { id: 'kimi-k3' }],
    note: t`月之暗面，密钥在 platform.moonshot.cn 创建。国际站的密钥要把地址换成 https://api.moonshot.ai/v1，两边的密钥不通用。`,
  },
  {
    name: t`智谱 GLM`, api: 'openai-completions', baseURL: 'https://open.bigmodel.cn/api/paas/v4', apiKeyEnv: 'ZHIPU_API_KEY', proxy: 'direct',
    site: 'https://bigmodel.cn', keys: 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',
    models: [{ id: 'glm-5.4' }, { id: 'glm-5.3-flash' }],
    note: t`密钥在 bigmodel.cn 创建。国际站（z.ai）把地址换成 https://api.z.ai/api/paas/v4。`,
  },
  {
    name: t`通义千问`, api: 'openai-completions', baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1', apiKeyEnv: 'DASHSCOPE_API_KEY', proxy: 'direct',
    site: 'https://www.aliyun.com/product/bailian', keys: 'https://bailian.console.aliyun.com',
    models: [{ id: 'qwen4-max' }, { id: 'qwen3.7-plus' }],
    note: t`阿里云百炼，密钥在 bailian.console.aliyun.com 创建。qwen-max、qwen-plus 已是旧版（qwen-max 只有 32K 上下文），新对话用 qwen4-max、qwen3.7-plus。`,
  },
  {
    name: t`硅基流动`, api: 'openai-completions', baseURL: 'https://api.siliconflow.cn/v1', apiKeyEnv: 'SILICONFLOW_API_KEY', proxy: 'direct',
    site: 'https://cloud.siliconflow.cn', keys: 'https://cloud.siliconflow.cn/account/ak',
    models: [{ id: 'deepseek-ai/DeepSeek-V4-Flash' }, { id: 'Qwen/Qwen3.6-35B-A3B' }],
    note: t`国内直连，密钥在 cloud.siliconflow.cn 创建，模型 ID 写成「厂商/模型」。也能在「配图与朗读 → 朗读来源 → 供应商的朗读接口」里选它朗读（FunAudioLLM/CosyVoice2-0.5B）。`,
  },
  {
    name: t`火山方舟 Agent Plan`, api: 'openai-responses', baseURL: 'https://ark.cn-beijing.volces.com/api/plan/v3', apiKeyEnv: 'ARK_API_KEY', proxy: 'direct',
    site: 'https://www.volcengine.com/product/ark', keys: 'https://console.volcengine.com/ark',
    models: [{ id: 'deepseek-v4.1-flash-1214' }, { id: 'glm-5.3-flash' }, { id: 'kimi-k3.1-pro' }],
    // The plan's address has no model list (GET …/models is 404).
    listModels: false,
    note: t`字节火山引擎的 Agent Plan 包月套餐（DeepSeek、GLM、豆包、Kimi 等），国内直连。专属 API Key 在方舟控制台的 Agent Plan 页面创建，和按量付费、Coding Plan 的 Key 不通用。按量付费的方舟把地址换成 https://ark.cn-beijing.volces.com/api/v3，接口选 OpenAI 兼容。`,
  },
  {
    name: 'xAI Grok', api: 'openai-completions', baseURL: 'https://api.x.ai/v1', apiKeyEnv: 'XAI_API_KEY', proxy: 'global',
    site: 'https://x.ai/api', keys: 'https://console.x.ai',
    models: [{ id: 'grok-4.7' }],
    note: t`密钥在 console.x.ai 创建，需要走代理。`,
  },
  {
    name: t`本机 Ollama`, api: 'openai-completions', baseURL: 'http://127.0.0.1:11434/v1', apiKeyEnv: '', proxy: 'direct',
    site: 'https://ollama.com/download',
    models: [{ id: 'qwen3.5:9b' }],
    note: t`本机跑的开源模型，不用密钥。直接点「从接口获取模型列表」，选你已经 pull 下来的模型。LM Studio 把端口换成 1234。`,
  },
]
/** An Agent Platform (Vertex AI) address as the API type takes it; any other address as it is. */
function vertexAddress(url, api) {
  if (!/aiplatform\.googleapis\.com/i.test(url)) return url
  if (api === 'google-generative') return url.replace(/\/endpoints\/openapi(\/?)$/i, '/publishers/google$1')
  if (api === 'openai-completions') return url.replace(/\/locations\/([^/]+)\/publishers\/google(\/?)$/i, '/locations/$1/endpoints/openapi$2')
  return url
}

/** The template whose address this is, for its sign-up links. */
function templateFor(baseURL) {
  // Agent Platform's address has the project in it (the template's PROJECT_ID until it is saved), and ends in
  // …/publishers/google (Gemini native) or …/endpoints/openapi (OpenAI-compatible): both are its template's.
  const clean = url => vertexAddress(String(url ?? '').trim().replace(/\/+$/, ''), 'google-generative').toLowerCase().replace(/\/projects\/[^/]+\//, '/projects/project_id/')
  return TEMPLATES.find(tpl => tpl.site && clean(tpl.baseURL) === clean(baseURL))
}
const TEMPLATE_CHECK = t`模型 ID 更新得很快，填好 Key 后点「从接口获取模型列表」核对一遍。`
const TEMPLATE_NO_LIST = t`这个地址不提供模型列表，模型 ID 照控制台里写的填，一行一个。`

/** "id" or "id = 显示名" per line. */
function parseModels(text) {
  return String(text)
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const cut = line.indexOf(' = ')
      return cut < 0 ? { id: line } : { id: line.slice(0, cut).trim(), label: line.slice(cut + 3).trim() }
    })
}

const formatModels = models => models.map(m => (m.label ? `${m.id} = ${m.label}` : m.id)).join('\n')

const originOf = url => {
  try {
    return new URL(String(url ?? '').replace(/\s+/g, '')).origin
  } catch {
    return ''
  }
}
/** Whether an address (whole enough to be one) is another than `saved`: protocol, host or port (server/providers.mjs leavesKey). */
const movedTo = (url, saved) => Boolean(originOf(url)) && originOf(url) !== originOf(saved)

function parseJsonField(text, label) {
  const value = String(text ?? '').trim()
  if (!value) return null
  let parsed
  try {
    parsed = JSON.parse(value)
  } catch {
    throw new Error(t`${label}不是合法的 JSON`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(t`${label}必须是 JSON 对象，例如 {"key": "value"}`)
  return parsed
}

/**
 * @param deps - { api, el, toast, guard, saveFile, onChanged() } — onChanged reloads the model lists.
 */
// How a list tag looks: something to fix, something switched off (style.css .tag.warn / .off).
const TAG_LOOK = { [t`缺密钥`]: 'warn', [t`已关闭`]: 'off', ...CHATGPT_TAGS }

export function initProviders({ api, el, toast, guard, saveFile, onChanged, getChoices }) {
  const $ = id => document.getElementById(id)
  // locked: no subscription backend on this server (CicaTavern, the phone app): no subscription entry.
  // page: the subscription's parts of the page (/subscription.js), loaded where there is one.
  const state = { list: [], apis: {}, subscription: 'on', locked: false, page: null, selected: null, remote: null, filter: '' }
  const chatgpt = initChatgpt({
    api, el, toast, guard, onChanged,
    dialog: $('provider-dialog'),
    // The form of another provider is left alone: something may be typed in it.
    redraw() {
      renderNav()
      if (state.selected === CHATGPT) renderMain()
    },
    useKey: () => select('new'),
  })

  async function load() {
    const data = await api('/api/providers')
    state.list = data.providers
    state.apis = data.apis
    state.subscription = data.subscription
    state.locked = data.subscriptionLocked === true
    if (!state.locked && !state.page) state.page = await import(/** @type {string} */ ('/subscription.js')).catch(() => null)
    if (!state.page) state.locked = true
    await chatgpt.load()
  }

  async function open(selectId) {
    await load()
    const fallback = state.locked ? state.list[0]?.id ?? 'new' : 'subscription'
    state.selected = selectId ?? state.selected ?? state.list[0]?.id ?? fallback
    if (state.selected === 'subscription' && state.locked) state.selected = fallback
    if (state.selected !== 'subscription' && state.selected !== 'new' && !(state.selected === CHATGPT && chatgpt.shown()) && !state.list.some(p => p.id === state.selected)) state.selected = fallback
    state.remote = null
    render()
    if (!/** @type {HTMLDialogElement} */ ($('provider-dialog')).open) /** @type {HTMLDialogElement} */ ($('provider-dialog')).showModal()
    chatgpt.opened()
  }

  function select(id) {
    state.selected = id
    state.remote = null
    state.filter = ''
    render()
  }

  function render() {
    renderNav()
    renderMain()
  }

  function renderNav() {
    const plan = chatgpt.shown() ? chatgpt.nav() : null
    // The keyboard opens a row too, and stays on it as the list is drawn again.
    const press = event => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      event.currentTarget.click()
      const active = /** @type {HTMLElement | null} */ ($('provider-list').querySelector('.active'))
      active?.focus()
    }
    const item = (id, title, tag, sub) =>
      el('li', { class: state.selected === id ? 'active' : '', tabindex: 0, 'aria-current': state.selected === id ? 'true' : null, onkeydown: press, onclick: () => select(id) }, [
        el('div', { class: 'item-title' }, [el('span', { text: title }), tag ? el('span', { class: `tag ${TAG_LOOK[tag] ?? ''}`, text: tag }) : null]),
        sub ? el('div', { class: 'muted small', text: sub }) : null,
      ])
    $('provider-list').replaceChildren(...[
      state.locked ? null : item('subscription', state.page.NAV.title, state.subscription === 'off' ? t`已关闭` : '', state.page.NAV.sub),
      plan ? item(CHATGPT, plan.title, plan.tag, plan.sub) : null,
      ...state.list.map(p => item(p.id, p.name, p.hasKey || p.envKeySet ? '' : t`缺密钥`, t`${state.apis[p.api] ?? p.api} · ${p.models.length} 个模型`)),
      state.selected === 'new' ? item('new', t`新供应商`, t`未保存`, '') : null,
    ].filter(Boolean))
  }

  function renderMain() {
    const main = $('provider-main')
    if (state.selected === 'subscription') return main.replaceChildren(state.page.subscriptionPane({ state, el, api, guard, toast, render, onChanged }))
    if (state.selected === CHATGPT) return main.replaceChildren(chatgpt.pane())
    const provider = state.selected === 'new' ? null : state.list.find(p => p.id === state.selected)
    main.replaceChildren(providerForm(provider))
  }

  function providerForm(provider) {
    const isNew = !provider
    const p = provider ?? { name: '', api: 'openai-completions', baseURL: '', apiKeyEnv: '', proxy: 'global', headers: {}, models: [], maxTokens: 0, temperature: null, extraBody: null }
    const form = el('form', { class: 'provider-form', novalidate: true })
    const field = (label, control, hint) => el('label', {}, [label, control, hint ? el('span', { class: 'hint', text: hint }) : null])
    const name = el('input', { name: 'name', value: p.name, placeholder: t`例如 DeepSeek`, required: true, maxlength: 40 })
    const apiSelect = el('select', { name: 'api' }, Object.entries(state.apis).map(([value, text]) => el('option', { value, text, selected: value === p.api })))
    const baseURL = el('input', { name: 'baseURL', value: p.baseURL, placeholder: PLACEHOLDER[p.api], spellcheck: 'false', autocomplete: 'off' })
    const urlHint = el('span', { class: 'hint', text: URL_HINT[p.api] })
    const cacheTtl = el('select', { name: 'cacheTtl' }, [
      el('option', { value: '5m', text: t`5 分钟（默认）`, selected: p.cacheTtl !== '1h' }),
      el('option', { value: '1h', text: t`1 小时`, selected: p.cacheTtl === '1h' }),
    ])
    const cacheField = el('label', {}, [
      t`缓存保留时长（Anthropic 接口）`,
      cacheTtl,
      el('span', { class: 'hint', text: t`两轮之间常隔 5 分钟以上（看完再打字、生成本身也要几分钟）就选 1 小时：写缓存贵一点（2 倍 vs 1.25 倍），但隔久了也能命中。中转不认这个字段时自动按 5 分钟重发。` }),
    ])
    const syncCache = () => { cacheField.hidden = apiSelect.value !== 'anthropic-messages' }
    apiSelect.addEventListener('change', () => {
      baseURL.placeholder = PLACEHOLDER[apiSelect.value]
      urlHint.textContent = URL_HINT[apiSelect.value]
      // Agent Platform has an address for each type: Gemini native takes …/publishers/google, OpenAI-compatible …/endpoints/openapi.
      const swapped = vertexAddress(baseURL.value, apiSelect.value)
      if (swapped !== baseURL.value) {
        baseURL.value = swapped
        syncLinks()
      }
      syncCache()
    })
    syncCache()
    const keyNote = p.hasKey ? t`已保存（${p.keyHint}），留空不改` : t`粘贴 API Key`
    const apiKey = el('input', { name: 'apiKey', type: 'password', placeholder: keyNote, autocomplete: 'new-password', spellcheck: 'false' })
    // Agent Platform takes an API key or a JSON credential (a service account's key, gcloud's login file): picked as a file (or pasted whole).
    const keyFile = el('input', { type: 'file', accept: '.json,application/json', hidden: true })
    const keyFileRow = el('div', { class: 'row' }, [
      el('button', { type: 'button', class: 'btn small', text: t`选择 JSON 凭据文件`, onclick: () => keyFile.click() }),
      el('span', { class: 'hint', text: t`Agent Platform 可以填 API Key，也可以选 JSON 凭据（服务账号密钥或 gcloud 登录文件）` }),
      keyFile,
    ])
    keyFile.addEventListener('change', guard(async () => {
      const file = keyFile.files[0]
      keyFile.value = ''
      if (!file) return
      let json
      try {
        json = JSON.parse(await file.text())
      } catch {
        throw new Error(t`这个文件不是 JSON`)
      }
      const account = json?.type === 'service_account' && json.client_email && json.private_key
      const login = json?.type === 'authorized_user' && json.refresh_token
      if (!account && !login) throw new Error(t`这不是 Google 的 JSON 凭据：要服务账号的 JSON 密钥，或者 gcloud auth application-default login 生成的 application_default_credentials.json`)
      apiKey.value = JSON.stringify(json)
      syncKey()
      const done = isNew ? t`添加` : t`保存`
      // gcloud's login file names no project (unless a quota project was set): it goes in the address by hand.
      const at = baseURL.value.indexOf('PROJECT_ID')
      if (login && !json.quota_project_id && at >= 0) {
        baseURL.focus()
        baseURL.setSelectionRange(at, at + 'PROJECT_ID'.length)
        toast(t`已读入 gcloud 登录凭据。把地址里选中的 PROJECT_ID 换成你的项目 ID，再点「${done}」`, 9000)
      } else {
        toast(account ? t`已读入服务账号 ${json.client_email}，点「${done}」后生效` : t`已读入 gcloud 登录凭据，点「${done}」后生效`)
      }
    }))
    const clearKey = el('input', { type: 'checkbox', name: 'clearKey' })
    const clearRow = p.hasKey ? el('label', { class: 'check-row' }, [clearKey, el('span', { text: t`清除已保存的密钥` })]) : null
    // Another address typed: the saved key does not go there (server/providers.mjs leavesKey), said before saving.
    const keyMoved = el('span', { class: 'hint warn', role: 'status', hidden: true, text: t`地址换了：原来保存的密钥（${p.keyHint}）不会带到新地址，要重新填。不填就保存，原来的会删掉；改回原来的地址就照旧用它。` })
    const syncKey = () => {
      const vertex = /aiplatform\.googleapis\.com/i.test(baseURL.value)
      const moved = p.hasKey && movedTo(baseURL.value, p.baseURL)
      keyFileRow.hidden = !vertex
      apiKey.placeholder = p.hasKey && !moved ? keyNote : vertex ? t`粘贴 API Key 或 JSON 凭据，或点下面选文件` : t`粘贴 API Key`
      keyMoved.hidden = !moved || Boolean(apiKey.value.trim())
      if (clearRow) clearRow.hidden = moved
    }
    baseURL.addEventListener('input', syncKey)
    apiKey.addEventListener('input', syncKey)
    syncKey()
    // Where to sign up and make a key, for the service the address belongs to.
    const keyLinks = el('p', { class: 'hint key-links' })
    const syncLinks = () => {
      const template = templateFor(baseURL.value)
      const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', text })
      keyLinks.replaceChildren(...(template ? [
        template.keys ? t`还没有 API Key？` : t`还没装？`,
        link(template.site, template.keys ? t`注册账号 ↗` : t`下载 ↗`),
        ...(template.keys ? [link(template.keys, t`创建 API Key ↗`)] : []),
        // Agent Platform's JSON credential is a service account's.
        ...(template.accounts ? [link(template.accounts, t`创建服务账号 ↗`)] : []),
      ] : []))
      keyLinks.hidden = !template
    }
    baseURL.addEventListener('input', syncLinks)
    syncLinks()
    const keyEnv = el('input', { name: 'apiKeyEnv', value: p.apiKeyEnv, placeholder: t`例如 DEEPSEEK_API_KEY`, spellcheck: 'false' })
    const proxy = el('select', { name: 'proxy' }, [
      el('option', { value: 'global', text: t`跟随酒馆的代理设置`, selected: p.proxy !== 'direct' }),
      el('option', { value: 'direct', text: t`直连（国内服务、本机中转）`, selected: p.proxy === 'direct' }),
    ])
    const models = el('textarea', { name: 'models', rows: 5, spellcheck: 'false', placeholder: t`deepseek-chat\ndeepseek-reasoner = 推理版` })
    models.value = formatModels(p.models)
    const remoteBox = el('div', { class: 'remote-models' })
    const fetchButton = el('button', { type: 'button', class: 'btn small', text: t`从接口获取模型列表` })
    // 能看图 (聊天发图): the player's own word for a model, over what its list says or a refusal taught (server/providers.mjs seesPictures).
    const sees = new Map((p.models ?? []).filter(model => typeof model.pictures === 'boolean').map(model => [model.id, model.pictures]))
    const seesList = el('div', { class: 'model-sees-list' })
    const seesBox = el('details', { class: 'model-sees' }, [el('summary', { text: t`哪些模型能看图` }), seesList])
    const modelsNow = () => parseModels(models.value).map(model => (sees.has(model.id) ? { ...model, pictures: sees.get(model.id) } : model))
    const known = id => (provider?.models?.some(model => model.id === id && typeof model.pictures === 'boolean') ? null : getChoices().find(one => one.id === `${provider?.id}/${id}`)?.pictures ?? null)
    const renderSees = () => {
      if (!seesBox.open) return
      const list = parseModels(models.value)
      seesList.replaceChildren(
        el('p', { class: 'hint', text: t`「自动」按供应商列表里写的来，没写就在第一次发图时试一次，被拒绝了就记住。记错了在这里改。` }),
        ...list.map(({ id, label }) => {
          const auto = known(id)
          const pick = el('select', { 'aria-label': t`${label || id} 能不能看图` }, [
            el('option', { value: '', text: auto === null ? t`自动` : auto ? t`自动（能看图）` : t`自动（看不了图）`, selected: !sees.has(id) }),
            el('option', { value: 'yes', text: t`能看图`, selected: sees.get(id) === true }),
            el('option', { value: 'no', text: t`看不了图`, selected: sees.get(id) === false }),
          ])
          pick.addEventListener('change', () => (pick.value ? sees.set(id, pick.value === 'yes') : sees.delete(id)))
          return el('label', { class: 'model-sees-row' }, [el('span', { text: label || id }), pick])
        }),
        ...(list.length ? [] : [el('p', { class: 'muted small', text: t`先在上面填模型。` })]),
      )
    }
    seesBox.addEventListener('toggle', renderSees)
    models.addEventListener('input', renderSees)
    const maxTokens = el('input', { name: 'maxTokens', type: 'number', min: 0, max: 1000000, step: 256, value: p.maxTokens || '', placeholder: t`自动` })
    const temperature = el('input', { name: 'temperature', type: 'number', min: 0, max: 2, step: 0.05, value: p.temperature ?? '', placeholder: t`服务默认` })
    const topP = el('input', { name: 'topP', type: 'number', min: 0, max: 1, step: 0.05, value: p.topP ?? '', placeholder: t`服务默认` })
    const frequencyPenalty = el('input', { name: 'frequencyPenalty', type: 'number', min: -2, max: 2, step: 0.1, value: p.frequencyPenalty ?? '', placeholder: t`服务默认` })
    const presencePenalty = el('input', { name: 'presencePenalty', type: 'number', min: -2, max: 2, step: 0.1, value: p.presencePenalty ?? '', placeholder: t`服务默认` })
    // The Messages and Responses APIs have no penalties (server/providers.mjs requestBody leaves them out).
    const penalties = [field(t`频率惩罚`, frequencyPenalty), field(t`存在惩罚`, presencePenalty)]
    const samplingHint = el('p', { class: 'hint' })
    const syncSampling = () => {
      const has = ['openai-completions', 'google-generative'].includes(apiSelect.value)
      for (const one of penalties) one.hidden = !has
      samplingHint.textContent = has ? t`采样参数留空就用服务默认。温度和 top-p 一般只调一个；惩罚能少些重复用词，太高会把状态栏、变量这类固定格式写乱，从 0.3 左右试起。有的模型不接受其中几项，报 400 就清空。` : t`采样参数留空就用服务默认。温度和 top-p 一般只调一个，有的模型不接受，报 400 就清空。这种接口类型没有频率惩罚和存在惩罚。`
    }
    apiSelect.addEventListener('change', syncSampling)
    syncSampling()
    // 超时: seconds a request may go without a byte (server/providers.mjs TIMEOUT_RANGE); empty is ten minutes.
    const timeout = el('input', { name: 'timeout', type: 'number', min: 10, max: 3600, step: 10, value: p.timeout || '', placeholder: t`600（十分钟）` })
    const thinking = el('select', { name: 'thinking' }, [
      el('option', { value: '', text: t`模型默认`, selected: p.thinking !== 'off' }),
      el('option', { value: 'off', text: t`关闭`, selected: p.thinking === 'off' }),
    ])
    // 传输方式: the whole answer at once for a relay whose streaming breaks (server/providers.mjs `streams`).
    const stream = el('select', { name: 'stream' }, [
      el('option', { value: 'on', text: t`流式（默认）`, selected: p.stream !== false }),
      el('option', { value: 'off', text: t`不用流式（写完一次返回）`, selected: p.stream === false }),
    ])
    const extraBody = el('textarea', { name: 'extraBody', rows: 3, spellcheck: 'false', placeholder: '{"thinking": {"type": "disabled"}}' })
    extraBody.value = p.extraBody ? JSON.stringify(p.extraBody, null, 2) : ''
    const headers = el('textarea', { name: 'headers', rows: 2, spellcheck: 'false', placeholder: '{"HTTP-Referer": "http://localhost"}' })
    headers.value = Object.keys(p.headers ?? {}).length ? JSON.stringify(p.headers, null, 2) : ''

    const draft = () => ({
      id: provider?.id,
      name: name.value.trim(),
      api: apiSelect.value,
      baseURL: baseURL.value.trim(),
      apiKey: apiKey.value.trim(),
      clearKey: clearKey.checked,
      apiKeyEnv: keyEnv.value.trim(),
      proxy: proxy.value,
      models: modelsNow(),
      maxTokens: Number(maxTokens.value) || 0,
      timeout: Number(timeout.value) || 0,
      temperature: temperature.value === '' ? null : Number(temperature.value),
      topP: topP.value === '' ? null : Number(topP.value),
      frequencyPenalty: frequencyPenalty.value === '' ? null : Number(frequencyPenalty.value),
      presencePenalty: presencePenalty.value === '' ? null : Number(presencePenalty.value),
      cacheTtl: cacheTtl.value,
      thinking: thinking.value,
      stream: stream.value !== 'off',
      extraBody: parseJsonField(extraBody.value, t`额外请求参数`),
      headers: parseJsonField(headers.value, t`额外请求头`) ?? {},
    })

    // The list is drawn again only when what it lists changes: a pick marks its chip where it is, so the list stays scrolled.
    let syncRemote = () => {}
    const renderRemote = () => {
      syncRemote = () => {}
      if (!state.remote) return remoteBox.replaceChildren()
      const filter = el('input', { type: 'search', placeholder: t`在 ${state.remote.length} 个模型里筛选`, value: state.filter })
      const chips = el('div', { class: 'remote-chips' })
      const count = el('span', { class: 'muted small' })
      const more = el('p', { class: 'muted small', text: t`只显示前 300 个，筛选一下能看到其余的。` })
      const chosen = () => new Set(parseModels(models.value).map(m => m.id))
      const matching = () => {
        const query = state.filter.trim().toLowerCase()
        return state.remote.filter(id => !query || id.toLowerCase().includes(query))
      }
      /** Put `ids` into the 模型 box or take them out; the lines already there keep their order and names. */
      const put = (ids, on) => {
        const list = parseModels(models.value)
        const has = new Set(list.map(m => m.id))
        const gone = new Set(ids)
        models.value = formatModels(on ? [...list, ...ids.filter(id => !has.has(id)).map(id => ({ id }))] : list.filter(m => !gone.has(m.id)))
        syncRemote()
        renderSees()
      }
      const all = el('button', { type: 'button', class: 'btn small ghost', text: t`全选`, title: t`加入筛选出来的全部模型`, onclick: () => put(matching(), true) })
      const none = el('button', { type: 'button', class: 'btn small ghost', text: t`全不选`, title: t`移出筛选出来的全部模型，手动填的不动`, onclick: () => put(matching(), false) })
      syncRemote = () => {
        const has = chosen()
        for (const chip of chips.children) {
          const on = has.has(chip.textContent)
          chip.classList.toggle('on', on)
          chip.setAttribute('aria-pressed', String(on))
        }
        const ids = matching()
        const n = ids.filter(id => has.has(id)).length
        count.textContent = t`已选 ${n} / ${ids.length}`
        all.disabled = n === ids.length
        none.disabled = !n
      }
      const renderChips = () => {
        const ids = matching()
        chips.replaceChildren(...ids.slice(0, 300).map(id => el('button', { type: 'button', class: 'chip', text: id, onclick: () => put([id], !chosen().has(id)) })))
        chips.scrollTop = 0
        more.hidden = ids.length <= 300
        syncRemote()
      }
      filter.addEventListener('input', () => {
        state.filter = filter.value
        renderChips()
      })
      remoteBox.replaceChildren(filter, el('div', { class: 'remote-tools' }, [count, all, none]), chips, more)
      renderChips()
    }
    models.addEventListener('input', () => syncRemote())
    fetchButton.addEventListener('click', guard(async () => {
      fetchButton.disabled = true
      fetchButton.textContent = t`获取中…`
      try {
        const body = draft()
        const { models: list } = await api('/api/providers/models', { method: 'POST', body })
        state.remote = list
        renderRemote()
        toast(list.length ? t`连接正常，拿到 ${list.length} 个模型，点一下加入或移出` : t`连接正常，但对方没有列出模型，手动填写 ID 吧`)
      } finally {
        fetchButton.disabled = false
        fetchButton.textContent = t`从接口获取模型列表`
      }
    }))

    // A new provider can start from a template: fills everything but the key.
    const templateNote = el('p', { class: 'hint template-note', hidden: true })
    const templateChips = el('div', { class: 'remote-chips provider-templates' })
    const useTemplate = (template, chip) => {
      // 自定义 leaves the name to be written (a template's name taken over from another chip goes).
      if (!name.value.trim() || TEMPLATES.some(tpl => tpl.name === name.value.trim())) name.value = template.custom ? '' : template.name
      apiSelect.value = template.api
      apiSelect.dispatchEvent(new Event('change'))
      baseURL.value = template.baseURL
      syncLinks()
      syncKey()
      keyEnv.value = template.apiKeyEnv
      proxy.value = template.proxy
      cacheTtl.value = template.cacheTtl ?? '5m'
      models.value = formatModels(template.models)
      headers.value = template.headers ? JSON.stringify(template.headers, null, 2) : ''
      extraBody.value = ''
      state.remote = null
      renderRemote()
      renderSees()
      for (const other of templateChips.children) {
        other.classList.toggle('on', other === chip)
        other.setAttribute('aria-pressed', String(other === chip))
      }
      templateNote.textContent = [template.note, template.check ?? (template.listModels === false ? TEMPLATE_NO_LIST : TEMPLATE_CHECK)].filter(Boolean).join('\n')
      templateNote.hidden = false
      if (template.custom) name.focus()
      else apiKey.focus()
    }
    templateChips.append(...TEMPLATES.map(template => {
      const chip = el('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', text: template.name })
      chip.addEventListener('click', () => useTemplate(template, chip))
      return chip
    }))

    const save = el('button', { type: 'submit', class: 'btn primary', text: isNew ? t`添加` : t`保存` })
    const remove = isNew ? null : el('button', { type: 'button', class: 'btn danger', text: t`删除` })
    remove?.addEventListener('click', guard(async () => {
      if (!confirm(t`删除「${provider.name}」？用它的对话会提示换模型，已经写好的剧情不受影响。`)) return
      await api(`/api/providers/${provider.id}`, { method: 'DELETE' })
      await load()
      select(state.list[0]?.id ?? (state.locked ? 'new' : 'subscription'))
      await onChanged()
      toast(t`已删除`)
    }))
    form.addEventListener('submit', guard(async event => {
      event.preventDefault()
      const body = draft()
      const saved = isNew
        ? await api('/api/providers', { method: 'POST', body })
        : await api(`/api/providers/${provider.id}`, { method: 'PUT', body })
      await load()
      state.selected = saved.id
      render()
      await onChanged()
      if (saved.keyless) toast(t`已保存。「${saved.name}」换了地址，原来的 API Key 没有留下，要重新填`, 9000)
      else toast(isNew ? t`已添加，模型选择里出现了「${saved.name}」这一组` : t`已保存`)
    }))

    form.append(
      ...(isNew ? [el('div', { class: 'template-row' }, [el('span', { text: t`从模板开始（填好地址和模型，只差 API Key）` }), templateChips, templateNote])] : []),
      el('div', { class: 'grid' }, [field(t`名称`, name), field(t`接口类型`, apiSelect)]),
      el('label', {}, ['Base URL', baseURL, urlHint]),
      el('div', { class: 'grid' }, [
        el('label', {}, ['API Key', apiKey, keyMoved]),
        field(t`或者读取环境变量`, keyEnv, p.apiKeyEnv && !p.envKeySet ? t`酒馆的进程里没有这个变量` : ''),
      ]),
      keyFileRow,
      keyLinks,
      ...(clearRow ? [clearRow] : []),
      field(t`网络`, proxy),
      cacheField,
      el('div', { class: 'models-head' }, [el('span', { text: t`模型（每行一个 ID，要换显示名写成「ID = 显示名」）` }), fetchButton]),
      models,
      remoteBox,
      seesBox,
      el('details', { class: 'provider-advanced', open: Boolean(p.maxTokens || p.timeout || [p.temperature, p.topP, p.frequencyPenalty, p.presencePenalty].some(value => value != null) || p.extraBody || p.thinking || p.stream === false || Object.keys(p.headers ?? {}).length) }, [
        el('summary', { text: t`高级` }),
        el('div', { class: 'grid' }, [field(t`最大输出 token`, maxTokens), field(t`温度`, temperature), field('top-p', topP), ...penalties]),
        samplingHint,
        field(t`超时（秒）`, timeout, t`连上以后这么久一个字都没收到，就算这次请求失败。空着是 600 秒（十分钟）；本机模型、慢的中转可以调长，最多 3600 秒；不想干等、想早点看到报错可以调短，最少 10 秒。模型还在一个字一个字地输出就不会断；但有的服务在模型思考时什么都不发，调得太短会把还在思考的请求掐掉。`),
        field(t`思考`, thinking, t`DeepSeek、GLM、Qwen 和本地模型默认先思考。选关闭后这个供应商的模型都不思考，回复更快；个别服务不认时不起作用，模型还会照常思考。Claude 看「设置 → 模型」里的思考。对话顶栏给某个对话单独选的思考优先于这里。`),
        field(t`传输方式`, stream, t`有的中转站流式传输会把回复截断、出乱码或计费不对，选「不用流式」后，模型写完整段一次发回来。写的过程中只有加载动效，「停止」会放弃这一整段；超时按整段算，模型思考加写完要很久时把上面的超时调长。只想页面上不逐字出现，用「主题 → 出字效果 → 写完再显示」就行，不用改这里。`),
        field(t`额外请求参数（JSON，合并进请求体）`, extraBody, t`例如关掉思考、指定 reasoning_effort，写法看服务商文档`),
        field(t`额外请求头（JSON）`, headers),
      ]),
      el('div', { class: 'row between provider-actions' }, [el('div', { class: 'row' }, [remove]), el('div', { class: 'row' }, [save])]),
    )
    return el('div', { class: 'provider-pane' }, [
      el('div', { class: 'preset-head' }, [
        el('h3', { class: 'preset-title', text: isNew ? t`新供应商` : p.name }),
        el('p', {
          class: 'preset-meta',
          text: t`每轮把固定前缀和整段对话记录按原样发过去，前缀不变，支持缓存的服务（DeepSeek、OpenAI、Anthropic 等）会命中缓存。采样参数只用这里填的，预设里的温度等不生效。`,
        }),
      ]),
      el('div', { class: 'provider-body' }, [form]),
    ])
  }

  async function importDsh() {
    const report = await api('/api/providers/import-dsh', { method: 'POST', body: {} })
    await load()
    const firstNew = state.list.find(p => report.added.includes(p.name))
    select(firstNew?.id ?? state.selected)
    await onChanged()
    const parts = []
    if (report.added.length) parts.push(t`新增 ${report.added.length} 个`)
    if (report.updated.length) parts.push(t`更新 ${report.updated.length} 个（密钥保留）`)
    if (report.skipped.length) parts.push(t`跳过：${report.skipped.join(t`、`)}`)
    toast(t`${parts.join(t`，`) || t`没有变化`}。DSH 的密钥不在配置文件里，标着「缺密钥」的逐个粘贴 API Key。`, 9000)
  }

  // Moving providers to another device (the phone app): a file with the keys in it, locked where a passphrase is given
  // (server/sealed.mjs).
  async function exportAll() {
    const typed = prompt(t`给文件里的 API Key 设一个口令，导入时要用。留空就不加密，拿到文件的人能直接用你的 Key。`)
    if (typed === null) return
    const passphrase = typed.trim()
    const { archive, skipped } = await api('/api/providers/export', { method: 'POST', body: passphrase ? { passphrase } : {} })
    const note = (skipped.length ? t`跳过了指向本机的：${skipped.join(t`、`)}。` : '') + (passphrase ? t`API Key 加了口令，导入时要输。` : '')
    const day = archive.exportedAt.slice(0, 10)
    saveFile(passphrase ? t`供应商-密钥已加密-${day}.json` : t`供应商-含密钥-${day}.json`, JSON.stringify(archive, null, 2), t`导出了 ${archive.providers.length} 个供应商。${note}`)
  }

  /** The file's keys locked: asked for the passphrase till it is right, left empty (no keys) or given up (null). */
  async function sendLocked(archive) {
    let question = t`这个文件里的 API Key 加了口令。输导出时设的口令；留空就不带 Key 导入。`
    for (;;) {
      const typed = prompt(question)
      if (typed === null) return null
      const passphrase = typed.trim()
      try {
        return { report: await api('/api/providers/import', { method: 'POST', body: { archive, passphrase } }), opened: Boolean(passphrase) }
      } catch (error) {
        if (!passphrase || !['passphrase', 'newer', 'broken'].includes(error.code)) throw error
        // Made by a later app, or broken: no passphrase opens it here.
        question = error.code === 'passphrase' ? t`${error.message}。可以再输一次；留空就不带 Key 导入。` : t`${error.message}。留空就不带 Key 导入。`
      }
    }
  }

  async function importFile(file) {
    let archive
    try {
      archive = JSON.parse(await file.text())
    } catch {
      throw new Error(t`这个文件不是 JSON`)
    }
    const locked = archive?.sealed ? await sendLocked(archive) : null
    if (archive?.sealed && !locked) return
    const report = locked ? locked.report : await api('/api/providers/import', { method: 'POST', body: { archive } })
    await load()
    const firstNew = state.list.find(p => report.added.includes(p.name))
    select(firstNew?.id ?? state.list[0]?.id ?? state.selected)
    await onChanged()
    const parts = []
    if (report.added.length) parts.push(t`新增 ${report.added.length} 个`)
    if (report.updated.length) parts.push(t`更新 ${report.updated.length} 个`)
    if (report.defaultModel) parts.push(t`默认模型设为 ${report.defaultModel}`)
    if (report.failed.length) parts.push(t`没导入：${report.failed.join(t`；`)}`)
    if (report.keyless?.length) parts.push(t`${report.keyless.join(t`、`)} 换了地址，原来的 API Key 没有留下，要重新填`)
    const done = parts.join(t`，`) || t`没有变化`
    if (!locked) toast(t`${done}。导入完可以删掉这个文件，里面有明文密钥。`, 9000)
    else toast(locked.opened ? t`${done}。` : t`${done}。文件里的 Key 没有带进来：想起口令了可以再导入一次，或者自己填。`, 9000)
  }

  return {
    open,
    add: () => open('new'),
    importDsh: guard(importDsh),
    exportAll: guard(exportAll),
    importFile: guard(importFile),
  }
}
