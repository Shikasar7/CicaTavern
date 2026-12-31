// @ts-check
// Follow server-side jobs even if the player never opens the creator on this page.
import { t } from '/i18n.js'

/** 1:23 since an ISO time. */
export function elapsed(iso) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function initForgeWatch({ api, el, dialog, openAt }) {
  // ─── The chip outside the dialog: drafts being written in the background ───
  // Jobs run on the server whatever the page does. With the dialog closed, a chip in the corner
  // says what is being written and how far (polled every few seconds), then that it is done;
  // a click opens that draft.
  const chip = el('div', { class: 'forge-chip', hidden: true, role: 'status' })
  document.body.append(chip)
  const background = { timer: null, running: new Map(), done: null }

  let generation = 0
  async function watchBackground() {
    const current = ++generation
    clearTimeout(background.timer)
    background.timer = null
    if (dialog.open) return
    const list = await api('/api/forge').catch(() => null)
    if (current !== generation || !list || dialog.open) return
    const running = list.filter(d => d.busy)
    // One that was running and is no longer: done, or stopped by an error.
    for (const [id, title] of background.running) {
      if (running.some(d => d.id === id)) continue
      const now = list.find(d => d.id === id)
      background.done = { id, title: now?.title ?? title, failed: Boolean(now?.error) }
    }
    background.running = new Map(running.map(d => [d.id, d.title]))
    drawChip(running)
    if (running.length) background.timer = setTimeout(watchBackground, 3000)
    else background.timer = null
  }

  function drawChip(running) {
    if (running.length) {
      const d = running[0]
      const p = d.progress
      const share = p ? Math.round((p.done / p.total) * 100) : null
      const step = d.job?.kind === 'write' ? p?.label || t`写卡` : d.job?.kind === 'plan' ? t`写方案` : d.job?.kind === 'sim' ? t`写经营内容` : d.job?.kind === 'discuss' ? t`向导在想` : t`进行中`
      chip.replaceChildren(
        el('button', { type: 'button', class: 'forge-chip-main', title: t`点开看进度`, onclick: () => openAt(d.id) }, [
          el('span', { class: 'dots' }),
          el('span', { class: 'forge-chip-text', text: t`正在创作「${d.title}」· ${step}${share !== null ? ` · ${share}%` : ''} · ${d.job ? elapsed(d.job.startedAt) : ''}${running.length > 1 ? t`（还有 ${running.length - 1} 张）` : ''}` }),
        ]),
        el('div', { class: `forge-progress${share === null ? ' unknown' : ' running'}` }, el('i', share === null ? {} : { style: `width: ${share}%` })),
      )
      chip.className = 'forge-chip'
      chip.hidden = false
      return
    }
    if (background.done) {
      const { id, title, failed } = background.done
      chip.replaceChildren(
        el('button', { type: 'button', class: 'forge-chip-main', onclick: () => openAt(id) }, [el('span', { class: 'forge-chip-text', text: failed ? t`「${title}」写到一半停下了，点开看看` : t`「${title}」这一步完成了，点开看看` })]),
        el('button', { type: 'button', class: 'forge-chip-close', 'aria-label': t`关掉`, text: '×', onclick: () => { background.done = null; chip.hidden = true } }),
      )
      chip.className = `forge-chip ${failed ? 'failed' : 'done'}`
      chip.hidden = false
      return
    }
    chip.hidden = true
  }

  dialog.addEventListener('close', watchBackground)
  return {
    watch: watchBackground,
    pause() {
      generation++
      clearTimeout(background.timer)
      background.timer = null
      background.done = null
      chip.hidden = true
    },
    track(draft) {
      if (draft.job) background.running.set(draft.id, draft.title)
    },
  }
}
