// @ts-check
// Local to the installation (Android) or browser origin (desktop). No
// settings sync, push server, or subscription to other pages' generations.
import { lang, t } from '/i18n.js'
import { completeReply } from '/shared/reply-completion.js'

export function replyBridge(native, key) {
  if (!native.replyState) return null
  return {
    state: () => JSON.parse(native.replyState(key)),
    set: (mode, request) => native.replyMode(key, mode, request),
    settings: channel => native.replySettings(key, channel),
    test: () => native.testReply(key),
    viewing: chat => native.replyViewing(key, chat, lang),
    forget: chat => native.replyForget?.(key, chat),
    take: () => native.takeReply(key),
  }
}

const CHOICE = 'cicatavern.replyNotifications'
const inFront = () => !document.hidden && document.hasFocus()

function savedChoice() {
  try { return localStorage.getItem(CHOICE) === '1' } catch { return false }
}

function browserAccess() {
  if (!window.isSecureContext) return 'insecure'
  // On phones the non-persistent Notification constructor usually throws.
  if (!window.Notification?.requestPermission || /Android|iPhone|iPad/i.test(navigator.userAgent)) return 'unavailable'
  return Notification.permission
}

export function createReplyAlerts({ $, android, current, blocked, go, toast, refresh }) {
  const native = android?.replies
  const available = () => document.documentElement.dataset.edition !== 'ios' && (!android || !!native)
  const enabled = $('reply-alerts')
  const progress = $('reply-progress')
  const grant = $('reply-grant')
  const test = $('reply-test')
  const settings = $('reply-settings')
  const progressSettings = $('reply-progress-settings')
  const promotionSettings = $('reply-promotion-settings')
  const status = $('reply-access')
  const address = $('reply-local-address')
  const inbox = $('reply-unread')
  const subtitle = document.querySelector('.brand-sub')
  const unread = new Map()
  let chosen = !android && savedChoice()
  let originalTitle = ''
  let sample = null
  let ready = false
  let failed = false
  let state = {}
  let destination = ''
  let waiting = null
  let focusTimer

  function title() {
    // Also useful in the standalone desktop window: no tab strip, and a
    // dismissed banner would otherwise leave no way to find the right chat.
    inbox.hidden = !unread.size
    subtitle.toggleAttribute('hidden', unread.size > 0)
    if (unread.size) {
      inbox.textContent = t`${unread.size} 段对话已写好 · 查看`
      if (!originalTitle) originalTitle = document.title
      document.title = t`（${unread.size}）回复写好了` + ' · ' + originalTitle
    } else if (originalTitle) {
      document.title = originalTitle
      originalTitle = ''
    }
  }
  inbox.onclick = () => {
    if (unread.size) visit(unread.keys().next().value)
  }

  function clear(chat) {
    if (!unread.has(chat)) return
    unread.get(chat)?.close()
    unread.delete(chat)
    title()
  }

  function resetVisit() {
    waiting?.disconnect()
    waiting = null
    destination = ''
  }

  function forget(chat) {
    if (chat === destination) resetVisit()
    if (native) native.forget(chat)
    else clear(chat)
  }

  function viewed() {
    const chat = current() || ''
    if (!ready || (destination && chat !== destination)) return
    if (chat === destination) resetVisit()
    if (native) native.viewing(chat)
    else if (inFront()) clear(chat)
  }

  // A tap must not throw away work in another chat. Once the last dialog or
  // inline editor closes, offer an explicit way back instead of auto-navigating.
  function offerAfterEditing(id) {
    toast(t`先完成当前操作，再切到那段对话`, 12000)
    waiting = new MutationObserver(() => {
      if (blocked()) return
      resetVisit()
      if (current() === id) return viewed()
      toast(t`可以切过去了`, 20000, { action: { text: t`回到对话`, run: () => visit(id) } })
    })
    waiting.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'class'] })
  }

  async function visit(id) {
    resetVisit()
    destination = id
    if (current() === id) return viewed()
    if (blocked()) return offerAfterEditing(id)
    // The user can start editing while the list of chats is loading.
    const result = await go(id, () => destination === id)
    if (destination !== id) return
    if (result === 'busy') return offerAfterEditing(id)
    if (result === 'gone') forget(id)
    resetVisit()
  }

  function summary() {
    if (!enabled.checked) return t`已关闭`
    if (state.access !== 'granted' || failed) return native ? t`请检查通知权限` : t`只在标签页标题提醒`
    return progress.checked && state.progress !== 'blocked' ? t`生成进度和写完提醒` : t`只在写完时通知`
  }

  function describe() {
    if (native) {
      if (state.access === 'unavailable') return t`通知服务未连接，请重新启动应用。`
      if (!enabled.checked) return t`开启后可以只收写完提醒，也可以在后台看生成进度。`
      if (state.access === 'pending') return t`正在等待系统授权。`
      if (state.access === 'ask') return t`需要允许通知才能收到提醒。`
      if (state.access === 'blocked') return t`系统已关闭应用通知。请在系统通知设置里允许通知。`
      if (state.access === 'channel') return t`系统已关闭「写完提醒」这个通知类别，请在系统通知设置里打开。`
      if (state.quiet) return t`写完提醒已开启。想看到横幅，请在系统通知设置里打开悬浮通知。`
      return t`写完后点通知就能回到对话。声音和横幅由手机的通知设置决定。`
    }
    if (!enabled.checked) return t`保留发消息的标签页，切到别的窗口也能收到提醒。`
    if (failed) return t`浏览器没能显示通知，仍会在标签页标题提醒。请检查浏览器和电脑的通知设置。`
    if (state.access === 'insecure') return t`当前地址不能发系统通知，只在标签页标题提醒。请用本机地址或 HTTPS 打开。`
    if (state.access === 'unavailable') return t`这个浏览器不支持桌面通知，只在标签页标题提醒。`
    if (state.access === 'denied') return t`浏览器已阻止通知。请在地址栏旁的网站设置里允许通知，或只看标签页标题。`
    if (state.access !== 'granted') return t`暂时只在标签页标题提醒。允许通知后也能收到系统通知。`
    return t`保留发消息的标签页，点通知就能回到对话。电脑的免打扰设置可能会隐藏横幅。`
  }

  function render() {
    if (!available()) return
    state = native ? native.state() : { access: browserAccess() }
    enabled.checked = native ? ['live', 'done'].includes(state.mode) : chosen
    const options = native && enabled.checked && state.access === 'granted'
    $('reply-progress-options').hidden = !options
    progress.checked = state.mode === 'live'
    $('reply-progress-hint').textContent = state.progress === 'blocked' ? t`系统已关闭进度通知，写完提醒不受影响。`
      : state.progress === 'auto' ? t`支持的系统可以在灵动岛或状态栏显示进度。实际样式由手机决定，写完仍发普通通知。`
      : state.progress === 'settings' && progress.checked && state.access === 'granted' ? t`现在用普通通知栏显示进度。点「实时活动设置」，看看能否开启实时活动或流体云。`
      : t`这台手机目前用普通通知栏显示进度。只想在写完时收到通知，就关掉这一项。`
    grant.hidden = !enabled.checked || !['ask', 'default'].includes(state.access)
    test.hidden = !enabled.checked || state.access !== 'granted'
    settings.hidden = !native || !enabled.checked || ['unavailable', 'pending'].includes(state.access)
    progressSettings.hidden = !options || !progress.checked || state.progress !== 'blocked'
    promotionSettings.hidden = !options || !progress.checked || state.progress !== 'settings'
    status.textContent = describe()
    address.hidden = native || !chosen || state.access !== 'denied' || !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
    if (!address.hidden) address.textContent = t`如果窗口没有地址栏，在同一个浏览器里打开 ${location.origin} 修改权限。`
  }

  function update() {
    render()
    refresh()
  }

  function notify(chat) {
    if (browserAccess() !== 'granted') return null
    const error = () => {
      failed = true
      if ($('settings-dialog').open) update()
    }
    try {
      const notice = new Notification(chat ? t`回复写好了` : t`测试通知`, {
        body: chat ? t`点此回到对话` : t`这是 CicaTavern 的写完提醒。`,
        icon: '/icon-192.png',
        tag: 'cicatavern-reply-' + (chat || 'test'),
      })
      notice.onerror = error
      notice.onclick = () => {
        if (chat) visit(chat)
        window.focus()
        notice.close()
      }
      return notice
    } catch {
      error()
      return null
    }
  }

  // The same tab can prove a re-read belongs to its own disconnected turn.
  function ticket() {
    if (android || !chosen || !available() || !window.crypto?.getRandomValues) return ''
    return Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('')
  }

  // Only the sender's stream or its own confirmed read-back calls this.
  // Android handled it even if the WebView never woke up.
  function finished(chat, nodeId, cut) {
    if (android || !chosen || !available() || !completeReply(chat, nodeId, cut)) return
    if (inFront() && current() === chat.id) return
    clear(chat.id)
    unread.set(chat.id, notify(chat.id))
    title()
  }

  function choose(on) {
    chosen = on
    failed = false
    if (!on) {
      resetVisit()
      for (const id of unread.keys()) clear(id)
      sample?.close()
    }
    update()
  }

  async function request() {
    if (native) return native.set(progress.checked ? 'live' : 'done', true)
    if (browserAccess() === 'default') {
      try { await Notification.requestPermission() } catch { failed = true }
      update()
    }
  }

  enabled.onchange = () => {
    const on = enabled.checked
    if (native) {
      if (!on) resetVisit()
      return native.set(on ? 'done' : 'off', on && state.access === 'ask')
    }
    choose(on)
    try { localStorage.setItem(CHOICE, on ? '1' : '0') } catch {
      toast(t`浏览器不能保存选择，写完提醒只对本页生效。`)
    }
    if (on) request()
  }
  grant.onclick = request
  progress.onchange = () => native.set(progress.checked ? 'live' : 'done', false)
  settings.onclick = () => native.settings(state.access === 'channel' || state.quiet ? 'done' : 'app')
  progressSettings.onclick = () => native.settings('live')
  promotionSettings.onclick = () => native.settings('promotion')
  test.onclick = () => {
    failed = false
    let sent
    if (native) {
      sent = native.test()
    } else {
      sample?.close()
      sample = notify('')
      sent = Boolean(sample)
    }
    update()
    toast(sent ? t`已发送测试通知。没看到横幅时，请查看通知中心。` : t`未能发送测试通知，请检查系统通知设置。`)
  }

  function resume() {
    if (!ready) return
    const id = native?.take()
    if (id) visit(id)
    else {
      // Browsers can focus the previous chat just before delivering the
      // notification's click. Give that click time to name its destination.
      clearTimeout(focusTimer)
      focusTimer = setTimeout(viewed, 250)
    }
    if ($('settings-dialog').open) update()
  }

  if (native) window.addEventListener('cicatavern-replies', resume)
  else {
    window.addEventListener('storage', event => {
      if (event.key === CHOICE || event.key === null) choose(savedChoice())
    })
    window.addEventListener('focus', resume)
    document.addEventListener('visibilitychange', () => { if (!document.hidden) resume() })
  }
  return { available, summary, render, viewed, ticket, finished, forget, ready() { ready = true; resume() } }
}
