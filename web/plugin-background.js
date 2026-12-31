// @ts-check
// 后台任务 (plans/91): a plugin's tasks that the server runs by itself (server/background.mjs). In its fold (设置 → 更多 →
// 插件): when each comes, how its last run in the open chat went, 现在跑一次 and 停下. Nothing here pops up when one runs or
// fails: this and 错误日志 are where it is said. And the one question about them: whether a plugin with tasks may call a
// model, asked before a turn goes out (app.js), as nobody may be there when a task runs.
import { t, locale } from '/i18n.js'
import { pluginRunnable } from '/shared/plugin-state.js'

// How often the list is read again while a task of it runs.
const AGAIN_MS = 1500

/**
 * The question a plugin's first model call asks (调用模型), asked now for each plugin here that has background tasks and
 * may want it, once: the answer is kept where the question's always is. `plugins`: as the global scripts' view has them;
 * `answered(id)`: whether this page knows an answer, and then no turn waits for the server's; `ask(id)`: asks unless it
 * was answered, → once the answer is kept.
 */
export async function askBackground({ api, plugins, answered, ask }) {
  const here = plugins.filter(plugin => pluginRunnable(plugin) && ['background', 'model'].every(code => plugin.uses?.includes(code)) && !answered(plugin.id))
  if (!here.length) return
  // The server's word: another page may have answered.
  const { ask: unanswered } = await api('/api/plugins/background').catch(() => ({ ask: [] }))
  for (const { id } of unanswered) if (here.some(plugin => plugin.id === id)) await ask(id)
}

/** When a task comes, in words. */
const whenOf = ({ everyTurns, idleMinutes }) => [
  everyTurns === 1 ? t`每条回复写完后` : everyTurns ? t`每 ${everyTurns} 轮一次` : null,
  idleMinutes ? t`停下来 ${idleMinutes} 分钟后` : null,
].filter(Boolean).join(' · ')

/** A task's last run in this chat, as lines: { text, bad }. What it took is known only until the app closes. */
export function runLines({ running, at, ok, error, turn, last }) {
  if (running) return [{ text: t`正在跑…` }]
  if (!at) return [{ text: t`在这段对话里还没有跑过` }]
  const time = new Date(at).toLocaleString(locale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  return [
    { text: [t`上次 ${time}`, turn ? t`第 ${turn} 轮` : null, ok ? t`做完了` : t`没有做完`, last ? t`用时 ${Math.max(0.1, last.ms / 1000).toFixed(1)} 秒` : null, last?.model ? t`调用模型 ${last.model} 次` : null].filter(Boolean).join(' · ') },
    ok ? null : { text: error || t`做到一半，应用关掉了`, bad: true },
    last?.hosts?.length ? { text: t`连接：${last.hosts.map(({ host, ok: good, failed }) => (failed ? t`${host}（成功 ${good} 次，失败 ${failed} 次）` : t`${host}（${good} 次）`)).join(t`、`)}` } : null,
  ].filter(Boolean)
}

/** The fold, for a plugin's card. `deps`: { api, el, guard, getChat, ask (as askBackground's) }. */
export function backgroundFold(plugin, { api, el, guard, getChat, ask }) {
  const body = el('div', { class: 'plugin-tasks-body' })
  const url = `/api/plugins/${plugin.id}/background`
  const mayRun = pluginRunnable(plugin) && plugin.uses?.includes('background')
  let shown = ''
  let timer = null
  // The last thing asked: an answer to one before it is not drawn over it.
  let asked = 0

  function draw(view, chat) {
    // Only what changed is drawn again, the button the player is on kept.
    const now = JSON.stringify([view, chat])
    if (now === shown) return
    shown = now
    const on = body.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement).dataset.task : null
    const send = more => guard(async () => {
      // The player is here to be asked, and would otherwise see it refused.
      if (!more.stop && plugin.uses.includes('model')) await ask(plugin.id)
      await read(chat, () => api(url, { method: 'POST', body: { chat, ...more } }))
    })
    const row = task => {
      const button = task.running
        ? el('button', { type: 'button', class: 'btn small', text: t`停下`, onclick: send({ stop: true, task: task.id }) })
        : el('button', { type: 'button', class: 'btn small', text: t`现在跑一次`, disabled: !chat, title: chat ? t`在打开的这段对话里跑一次，不管到没到时候` : t`先打开一段对话`, onclick: send({ task: task.id }) })
      button.dataset.task = task.id
      button.setAttribute('aria-label', t`${button.textContent}：${task.title}`)
      return el('li', {}, [
        el('div', { class: 'plugin-task-text' }, [
          el('b', { text: task.title }),
          el('span', { class: 'hint', text: whenOf(task) }),
          ...(chat ? runLines(task) : []).map(({ text, bad }) => el('span', { class: bad ? 'hint bad' : 'hint', text })),
        ]),
        button,
      ])
    }
    body.replaceChildren(...[
      view.tasks.length ? el('ul', { class: 'plugin-task-list' }, view.tasks.map(row)) : null,
      view.problem ? el('p', { class: 'hint bad', text: view.problem }) : null,
      !view.tasks.length && !view.problem ? el('p', { class: 'hint', text: t`它没有登记任务。` }) : null,
      el('p', { class: 'hint', text: chat
        ? t`这里是打开的这段对话里的情况。任务等回复存好以后才跑，页面关着也跑，但应用要开着。`
        : t`任务按对话各跑各的：打开一段对话，这里就有上次跑的情况。` }),
    ].filter(Boolean))
    if (on) [...body.querySelectorAll('button')].find(button => button.dataset.task === on)?.focus()
  }
  async function read(chat, get) {
    clearTimeout(timer)
    const mine = ++asked
    const view = await get()
    if (mine !== asked) return
    draw(view, chat)
    if (view.tasks.some(task => task.running)) timer = setTimeout(load, AGAIN_MS)
  }
  const load = guard(async () => {
    if (!fold.open || !fold.isConnected) return
    const chat = getChat()?.id ?? ''
    await read(chat, () => api(`${url}?chat=${encodeURIComponent(chat)}`))
  })

  const title = t`后台任务`
  const fold = el('details', { class: 'plugin-tasks' }, [el('summary', { text: title[0].toUpperCase() + title.slice(1) }), body])
  if (!mayRun) body.append(el('p', { class: 'hint', text: pluginRunnable(plugin) ? t`你在「权限…」里关掉了这一项，任务都不跑。` : t`插件关着，任务都不跑。` }))
  else fold.addEventListener('toggle', load)
  return fold
}
