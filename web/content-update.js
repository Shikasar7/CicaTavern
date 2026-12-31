// @ts-check
import { lang, locale, t } from '/i18n.js'

// Keep the setup path independent of ordinary release checks, including hosts without an in-app installer.
export async function smallFixes({ api, el, guard, render }) {
  const endpoint = '/api/content-update'
  const response = await api(endpoint)
  const { snapshot } = response
  let state = response.status
  let pending = false
  let stale = false
  let error = response.error
  if (snapshot?.gap) document.documentElement.style.setProperty('--memory-story-mobile-gap', snapshot.gap + 'px')
  const image = snapshot?.image ? new Image() : null
  if (image) {
    image.src = snapshot.image
    image.alt = ''
    image.style.maxWidth = '100%'
  }
  const help = snapshot?.text[lang === 'zh' ? 'zh-Hans' : lang]?.['help.patch.nextBoot'] ?? t`下载后，下次完整启动时生效。不会打断当前对话。`
  async function run(action, options = {}) {
    if (!snapshot?.bootId || stale || (pending && action === 'auto')) return
    pending = true
    if (action !== 'auto' && action !== 'ready') render()
    try {
      state = await api(endpoint, { method: 'POST', body: { action, bootId: snapshot.bootId, wifi: /** @type {Navigator & { connection?: { type?: string } }} */ (navigator).connection?.type === 'wifi', ...options } })
      error = ''
    } catch (err) {
      if (err.status === 409) stale = true
      error = err.message
    } finally {
      pending = false
      render()
    }
  }
  async function ready() {
    if (!snapshot?.bootId) return
    if (image) {
      try {
        await image.decode()
      } catch {
        error = t`说明配图无法显示，下次启动会恢复原来的补丁。`
        render()
        return
      }
    }
    await run('ready')
    const auto = () => {
      if (document.visibilityState === 'visible' && state.auto && !state.rollback && !state.safe && !error && Date.now() >= state.nextCheck) run('auto')
    }
    auto()
    setInterval(auto, 60000)
    document.addEventListener('visibilitychange', auto)
  }
  const line = text => el('p', { class: 'hint', text })
  const button = (text, action) => el('button', { type: 'button', class: 'btn small', text, disabled: pending || stale, 'data-fix': action, onclick: guard(() => run(action)) })
  const toggle = (key, text) => el('label', { class: 'check-row' }, [
    el('input', { type: 'checkbox', checked: state[key], disabled: pending || stale, 'data-fix': key, onchange: event => run('settings', { [key]: event.target.checked }) }), text,
  ])
  function panel(master) {
    if (!state) return error ? line(error) : null
    const waiting = state.safe ? t`下次启动使用原版` : state.rollback ? t`下次启动回退`
      : state.expired ? t`待用补丁已过期，请重新检查`
      : state.pending ? t`补丁 ${state.pending} 已下载` : state.paused ? t`已暂缓，手动检查可重试` : ''
    return el('section', { class: 'upd-new', id: 'small-fixes' }, [
      el('h3', { text: state.revision ? t`小修复 · 补丁 ${state.revision}` : t`小修复 · 内置版` }),
      state.note ? line(state.note) : null,
      line(help), image,
      toggle('auto', t`自动接收小修复`), toggle('wifiOnly', t`仅 Wi-Fi 自动下载`),
      master === false ? line(t`自动检查更新已关闭，小修复也将暂停。`) : null,
      waiting ? line(waiting) : null,
      error || state.error ? el('p', { role: 'status', text: error || state.error }) : null,
      el('div', { class: 'row', style: 'flex-wrap:wrap' }, [
        !state.safe && !state.rollback ? button(pending ? t`正在检查…` : t`检查并下载小修复`, 'check') : null,
        state.pending ? button(t`暂缓应用`, 'pause') : null,
        state.revision && !state.rollback && !state.safe ? button(state.previous ? t`回到补丁 ${state.previous}` : t`回到内置版`, 'rollback') : null,
      ]),
      el('details', {}, [
        el('summary', { text: t`记录和来源` }), line(state.baseId + ' · ' + state.channel),
        ...state.sources.map(line),
        ...state.history.map(event => line(new Date(event.at).toLocaleString(locale) + ' · ' + event.event + ' · ' + event.revision)),
        el('a', { href: '/content-recovery', target: '_blank', rel: 'noopener', text: t`使用原版启动` }),
      ]),
    ])
  }
  return {
    ready, panel, auto: () => state?.auto,
    async setAuto(auto) {
      state = await api(endpoint, { method: 'POST', body: { action: 'settings', bootId: snapshot.bootId, auto } })
      render()
    },
  }
}
