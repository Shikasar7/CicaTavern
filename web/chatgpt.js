// @ts-check
// ChatGPT 会员 (server/chatgpt): its entry in the provider window, where the player signs in with their own ChatGPT
// account and says what may use the plan, the notice after the first sign-in, and the line by the composer.
import { t } from '/i18n.js'

/** The provider's id, and its entry's in the window. */
export const CHATGPT = 'chatgpt-plan'
const USAGE = 'https://chatgpt.com/settings/usage'
const POLL_MS = 1500
// The list comes a moment after the sign-in: how many times it is waited for.
const LIST_WAITS = 12

// OpenAI's mark as its own pages draw it: for the sign-in button and the notices only (developers.openai.com/siwc).
const MARK = '<svg viewBox="100 100 411 411" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M252.794 108.802C289.191 99.0484 326.265 110.305 351.148 135.135C385.113 126.072 422.85 134.862 449.492 161.505C476.136 188.149 484.925 225.888 475.862 259.85V259.854C500.696 284.735 511.95 321.81 502.198 358.207C492.447 394.602 464.161 421.084 430.215 430.217C421.083 464.162 394.603 492.448 358.206 502.199C321.812 511.951 284.734 500.693 259.852 475.864C225.887 484.927 188.15 476.137 161.507 449.495C134.864 422.851 126.073 385.111 135.136 351.149C110.304 326.266 99.0496 289.192 108.801 252.795C118.552 216.4 146.84 189.918 180.784 180.785C189.917 146.841 216.396 118.553 252.794 108.802ZM374.292 407.145C374.292 411.271 372.092 415.086 368.517 417.148L283.723 466.102C302.487 480.585 327.555 486.459 352.217 479.852C386.997 470.532 410.068 439.312 410.555 405.006V317.717C410.555 315.08 409.125 312.621 406.843 311.303L374.292 292.509V407.145ZM251.868 415.897C248.296 417.959 243.893 417.959 240.317 415.897L155.526 366.942C152.366 390.436 159.811 415.08 177.866 433.136H177.863C203.325 458.594 241.896 462.962 271.85 446.232L347.449 402.586C349.735 401.268 351.148 398.8 351.148 396.163V358.579L251.868 415.897ZM368.602 220.628C366.319 219.309 363.474 219.318 361.191 220.637L328.641 239.431L427.921 296.749C431.496 298.811 433.697 302.627 433.697 306.752V404.661C455.622 395.654 473.244 376.881 479.851 352.218C489.169 317.442 473.668 281.85 444.201 264.274L368.602 220.628ZM177.303 206.34C155.377 215.348 137.756 234.122 131.148 258.783C121.832 293.561 137.331 329.153 166.799 346.727L242.398 390.373C244.68 391.692 247.525 391.684 249.807 390.366L282.357 371.572L183.078 314.253C179.504 312.189 177.303 308.375 177.303 304.251V206.34ZM259.849 279.145V331.858L305.5 358.213L351.15 331.858V279.145L305.5 252.789L259.849 279.145ZM327.276 144.9C308.512 130.418 283.445 124.543 258.782 131.15C224.002 140.471 200.931 171.691 200.445 205.995V293.286C200.445 295.923 201.875 298.381 204.158 299.7L236.707 318.493V203.856C236.707 199.731 238.909 195.916 242.483 193.853L327.276 144.9ZM433.137 177.867C407.675 152.407 369.103 148.038 339.149 164.769L263.55 208.415C261.265 209.734 259.852 212.202 259.852 214.838V252.423L359.132 195.105C362.703 193.041 367.108 193.041 370.682 195.105L455.473 244.06C458.635 220.567 451.189 195.922 433.135 177.867H433.137Z" fill="currentColor"/></svg>'

const TAGS = { out: t`没登录`, waiting: t`等待登录`, ready: t`已登录`, 'no-plan': t`没有额度权限`, expired: t`要重新登录` }
/** How those look in the window's list (style.css .tag). */
export const CHATGPT_TAGS = { [TAGS.out]: 'off', [TAGS.ready]: 'on', [TAGS['no-plan']]: 'warn', [TAGS.expired]: 'warn' }

// What may use the plan beside the player's own turns. All off until switched on.
const SWITCHES = {
  background: [t`自动做的小活也用会员额度`, t`自动补写变量和选项、整理记忆、自动配图写提示词等。关着时这些会跳过，多数可以手动点。`],
  others: [t`从我的其他设备打开时也能用`, t`手机访问这台电脑时。只给你自己用：把会员额度给别人用违反 OpenAI 的条款。`],
  scripts: [t`卡片、脚本和插件也能用`, t`它们自己调用模型时。`],
}

const usageLink = (el, text = t`管理用量 ↗`) => el('a', { href: USAGE, target: '_blank', rel: 'noopener noreferrer', text })

/** The line by the composer while the chat's model runs on the plan. */
export function showPlanNote(box, el, model) {
  const kind = model?.plan === true ? 'plan' : model?.note ? model.id : ''
  box.hidden = !kind
  if (!kind || box.dataset.kind === kind) return
  box.dataset.kind = kind
  box.title = kind === 'plan' ? '' : model.noteMore ?? ''
  // One of this install's own says what it is itself.
  if (kind !== 'plan') return box.replaceChildren(el('span', { class: 'plan-note-text', text: model.note }))
  box.replaceChildren(el('span', { class: 'chatgpt-mark', html: MARK }), el('span', { class: 'plan-note-text', text: t`正在用 ChatGPT 会员额度` }), '·', usageLink(el, t`管理用量`))
}

/**
 * @param deps - { api, el, toast, guard, onChanged() (the model lists read again), dialog (the provider window),
 *   redraw() (its list, and the pane while this entry is the one open), useKey() (a new provider's form) }
 */
export function initChatgpt({ api, el, toast, guard, onChanged, dialog, redraw, useKey }) {
  // As GET /api/chatgpt has it; undefined before the first answer, null where the server has no such thing.
  let view
  // The sign-in page's address while the server waits for it. It carries the sign-in's secrets: only ever on the page's link.
  let address = ''
  let timer = null
  let asked = 0
  let listWaits = 0
  let working = false
  let told = false

  const shown = () => view?.available === true
  const awaitsList = () => view?.state === 'ready' && !view.models?.length && !view.error && listWaits > 0
  /** What the model lists hang on. */
  const usable = one => JSON.stringify(one?.state === 'ready' ? one.models : null)

  async function take({ url = '', revoked, ...next }) {
    const before = view
    view = next
    address = next.state === 'waiting' ? url || address : ''
    if (next.state !== 'ready') listWaits = LIST_WAITS
    if (url || JSON.stringify(before) !== JSON.stringify(next)) draw()
    follow()
    // The first answer counts too: a sign-in may have ended since the page read its models.
    if (usable(before) !== usable(next)) await onChanged()
  }

  /** Asks the server; an answer overtaken by a later question is left out. */
  async function ask(path = '', method = 'GET', body) {
    clearTimeout(timer)
    const mine = ++asked
    try {
      const next = await api(`/api/chatgpt${path}`, { method, body })
      if (mine === asked) await take(next)
      return next
    } catch (error) {
      if (mine === asked) follow()
      throw error
    }
  }

  /** While a sign-in, or its model list, is awaited and the window is open: ask again in a moment. */
  function follow() {
    clearTimeout(timer)
    if (!dialog.open) return
    const listDue = awaitsList()
    if (view?.state === 'waiting' || listDue) {
      timer = setTimeout(() => {
        // Waited long enough: the pane says so.
        if (listDue && --listWaits === 0) draw()
        ask().catch(() => {})
      }, POLL_MS)
    }
    if (view?.state === 'ready' && view.local && view.noticed === false && !told) notice()
  }

  dialog.addEventListener('close', () => {
    clearTimeout(timer)
    if (!address) return
    address = ''
    redraw()
  })

  /** Redrawn under the keyboard's focus: it goes on to the first thing to press, not back to the window's start. */
  function draw() {
    const inside = () => dialog.querySelector('.chatgpt-pane')
    const held = inside()?.contains(document.activeElement)
    redraw()
    if (held) inside()?.querySelector('button, a')?.focus()
  }

  /** A button's work: one at a time, `busy` its words meanwhile. */
  const act = (fn, busy = '') => guard(async event => {
    if (working) return
    working = true
    const button = event.currentTarget
    const words = button.textContent
    if (busy) button.textContent = busy
    try {
      await fn()
    } finally {
      working = false
      if (busy) button.textContent = words
    }
  })

  const signIn = act(async () => {
    const { url } = await ask('/login', 'POST')
    // Kept back by a popup blocker or an app's window there is no telling: the pane has the link too.
    if (url) window.open(url, '_blank', 'noopener')
  })
  const signOut = act(async () => {
    if (!confirm(t`退出 ChatGPT 登录？选着它的对话要换个模型才能继续，已经写好的剧情不受影响。`)) return
    const { revoked } = await ask('/logout', 'POST')
    toast(revoked ? t`已退出 ChatGPT 登录` : t`已退出登录，这台电脑上的凭据删掉了。OpenAI 没有确认撤销，可以到 ChatGPT 的设置里断开 CicaTavern。`, revoked ? 4000 : 9000)
  }, t`正在退出…`)
  const readModels = act(async () => {
    const { models } = await ask('/models', 'POST')
    toast(t`拿到 ${models?.length ?? 0} 个模型`)
  }, t`获取中…`)

  const button = (text, onclick, look = '') => el('button', { type: 'button', class: `btn small ${look}`, text, onclick })
  const line = (text, look = 'muted small') => el('p', { class: look, text })

  /** The official button: its label stays in English in every language. */
  const signInButton = hint => el('div', { class: 'chatgpt-sign' }, [
    el('button', { type: 'button', class: 'chatgpt-button', 'data-oai-siwc-button': true, onclick: signIn }, [el('span', { class: 'chatgpt-mark', html: MARK }), el('span', { text: 'Continue with ChatGPT' })]),
    line(hint),
  ])

  function switchRow(key) {
    const [name, hint] = SWITCHES[key]
    const box = el('input', { type: 'checkbox', class: 'switch', checked: view[key] === true })
    box.addEventListener('change', guard(async () => {
      const on = box.checked
      try {
        // Not through take(): the pane stays as it is, the switch in it keeps the focus.
        view[key] = (await api('/api/chatgpt', { method: 'PUT', body: { [key]: on } }))[key] === true
      } finally {
        box.checked = view[key] === true
      }
    }))
    return el('label', { class: 'switch-row chatgpt-switch' }, [box, el('span', {}, [el('span', { text: name }), el('span', { class: 'hint', text: hint })])])
  }

  const LIMITS = t`不能设温度和输出长度，也不能用它画图。断开重连后的第一轮没有缓存。`

  function parts() {
    const { state, local, error, email, models = [] } = view
    if (!local) {
      if (state !== 'ready') return [line(t`请在运行 CicaTavern 的电脑上登录。`)]
      return [line(view.others ? t`已经登录，这台设备上也能用。要改设置，请到运行 CicaTavern 的电脑上。` : t`已经登录，但没有打开「从我的其他设备打开时也能用」，在这台设备上用不了。请到运行 CicaTavern 的电脑上打开。`)]
    }
    const failed = error?.message ? el('p', { class: 'chatgpt-error', role: 'alert', text: error.message }) : null
    if (state === 'waiting') {
      return [
        line(t`已经打开浏览器，在那里登录并同意，这里会自动接上。`, ''),
        el('div', { class: 'row' }, [
          // A page loaded since has no address to show: signing in starts over.
          address ? el('a', { class: 'btn small', href: address, target: '_blank', rel: 'noopener noreferrer', text: t`没打开？点这里 ↗` }) : button(t`重新打开登录页`, signIn),
          button(t`取消`, act(() => ask('/cancel', 'POST')), 'ghost'),
        ]),
      ]
    }
    if (state === 'ready') {
      return [
        el('div', { class: 'chatgpt-facts' }, [
          el('div', {}, [el('span', { class: 'muted small', text: t`账号` }), el('b', { text: email || t`已登录` })]),
          el('div', {}, [el('span', { class: 'muted small', text: t`模型` }), el('b', { text: models.length ? t`${models.length} 个` : awaitsList() ? t`获取中…` : t`没有拿到` }), button(t`重新获取`, readModels)]),
        ]),
        failed,
        line(t`在对话顶栏或「设置 → 模型」里选「ChatGPT 会员」下面的模型，就会用会员额度。`),
        ...Object.keys(SWITCHES).map(switchRow),
        line(LIMITS),
        el('div', { class: 'row between provider-actions' }, [usageLink(el), button(t`退出登录`, signOut, 'danger')]),
      ]
    }
    if (state === 'no-plan') {
      return [
        line(t`你登录了，但没有允许使用会员额度，所以还不能聊天。重新授权时把这一项勾上，或者改用 API Key。`, ''),
        failed,
        signInButton(t`重新授权：会打开浏览器。`),
        el('div', { class: 'row' }, [button(t`改用 API Key`, useKey), button(t`退出登录`, signOut, 'ghost')]),
      ]
    }
    return [
      state === 'expired' ? line(t`登录失效了，要重新登录才能接着用。`, '') : null,
      failed,
      signInButton(t`用 ChatGPT 账号登录：会打开浏览器让你同意。`),
      state === 'expired' ? el('div', { class: 'row' }, [button(t`退出登录`, signOut, 'ghost')]) : null,
      line(LIMITS),
    ]
  }

  function pane() {
    return el('div', { class: 'provider-pane chatgpt-pane' }, [
      el('div', { class: 'preset-head' }, [
        el('h3', { class: 'preset-title', text: t`ChatGPT 会员` }),
        el('p', { class: 'preset-meta', text: t`用你自己的 ChatGPT 会员额度聊天，不用 API Key。走 OpenAI 官方的登录，CicaTavern 不经手你的密码；登录凭据只存在这台电脑上，不进备份和同步。` }),
      ]),
      el('div', { class: 'provider-body' }, parts()),
    ])
  }

  /** Told once, after the first sign-in: what goes on the plan from now on. */
  function notice() {
    told = true
    const was = view.background === true
    const small = el('input', { type: 'checkbox', checked: was })
    const ok = el('button', { type: 'button', class: 'btn primary', text: t`知道了` })
    const box = el('dialog', { class: 'dialog chatgpt-notice', 'aria-labelledby': 'chatgpt-notice-title' }, [
      el('h2', { id: 'chatgpt-notice-title' }, [el('span', { class: 'chatgpt-mark', html: MARK }), el('span', { text: t`开始用你的 ChatGPT 会员额度了` })]),
      line(t`聊天、写卡、辅助模型，只要选的是「ChatGPT 会员」的模型，都算在你的会员额度里，CicaTavern 不另外收费。`, ''),
      line(LIMITS, ''),
      line(t`用了多少、给 CicaTavern 设上限，都在 ChatGPT 的设置里。`, ''),
      el('label', { class: 'check-row' }, [small, el('span', {}, [el('span', { text: SWITCHES.background[0] }), el('span', { class: 'hint', text: SWITCHES.background[1] })])]),
      el('div', { class: 'row between' }, [usageLink(el), ok]),
    ])
    ok.addEventListener('click', act(async () => {
      // Left as it was drawn: another page may have switched it since.
      await ask('', 'PUT', { noticed: true, ...(small.checked !== was ? { background: small.checked } : {}) })
      box.close()
    }))
    box.addEventListener('close', () => box.remove())
    document.body.append(box)
    box.showModal()
    ok.focus()
  }

  return {
    pane,
    shown,
    /** The entry in the window's list: { title, tag, sub }. */
    nav: () => ({ title: t`ChatGPT 会员`, tag: TAGS[view.state] ?? '', sub: t`官方登录，用会员额度` }),
    async load() {
      if (view === null) return
      await ask().catch(error => {
        if (error.status === 404) view = null
      })
    },
    /** The window is on screen: what was waiting for it goes on. */
    opened: follow,
  }
}
