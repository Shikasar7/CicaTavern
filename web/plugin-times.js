// @ts-check
// 最近运行 in a plugin's fold (设置 → 更多 → 插件; plans/74 第 6 节): how long its request hooks took the last time they
// ran, stage by stage, and what came of each (server/transport-times.mjs keeps it, in memory only). Read when it is
// opened; copied as the same lines, with the versions, for its author.
import { t, locale } from '/i18n.js'

const round = ms => (ms < 1 ? '<1' : String(Math.round(ms)))

const hookName = hook => ({ provideRecall: t`挑记忆`, beforeRequest: t`发出请求前`, afterResponse: t`回复写完后`, onInterrupted: t`回复断开时` })[hook] ?? hook

const outcome = row => ({
  same: t`没有改动`,
  changed: row.hook === 'onInterrupted' ? t`做了补救` : t`改了内容`,
  timeout: t`超过 ${round(row.limit)} 毫秒，被打断，这一次跳过`,
  spent: t`这一轮的插件时间已经用完，没有调用`,
  failed: t`出错，这一次跳过`,
  refused: t`返回的格式不对，没有采用`,
  unread: t`插件数据没读到，没有调用`,
  over: t`这一轮已经结束，没有调用`,
})[row.status] ?? row.status

/** What a run says, as [label, text] lines. */
export function runLines(run) {
  const spentIn = row => (row.in ?? 0) + (row.run ?? 0) + (row.out ?? 0)
  const own = (run.load?.ms ?? 0) + run.calls.reduce((sum, row) => sum + spentIn(row), 0)
  const load = run.load
  return [
    [t`时间`, `${run.round ? t`第 ${run.round} 轮` + ' · ' : ''}${new Date(run.at).toLocaleString(locale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`],
    [t`运行方式`, run.engine === 'wasm' ? t`WebAssembly 沙盒` : run.engine === 'asmjs' ? t`纯 JavaScript 沙盒（这台设备没有 WebAssembly，会慢很多）` : run.engine],
    [t`这个插件用时`, t`${round(own)} 毫秒`],
    [t`这一轮插件合计`, t`${round(Math.max(run.spent, own))} / ${run.limits.turn} 毫秒，${run.plugins} 个插件共用`],
    [t`加载脚本`, !load ? t`之前已经加载好` : load.short ? t`${round(load.ms)} 毫秒，时间不够，没有全部加载上` : load.failed ? t`${round(load.ms)} 毫秒，${load.failed} 段出错，没有加载上` : t`${round(load.ms)} 毫秒`],
    [t`读插件数据`, !run.read ? t`没有测到` : run.read.failed ? t`没有读到` : t`${round(run.read.ms)} 毫秒，${run.read.rows} 批共 ${run.read.chars} 字（不占插件时间）`],
    ...run.calls.map(row => [hookName(row.hook), [
      row.run === null ? null : t`${round(spentIn(row))} 毫秒（交接 ${round(row.in)}，计算 ${round(row.run)}，检查 ${round(row.out)}）`,
      outcome(row),
      row.before >= 1 ? t`开始时这一轮已用 ${round(row.before)} 毫秒` : null,
    ].filter(Boolean).join(' · ')]),
    ...(run.left ? [[t`其余`, t`还有 ${run.left} 次调用没有列出`]] : []),
    ...(run.calls.length ? [] : [[t`调用`, t`这一轮没有用到它的钩子`]]),
  ]
}

/** The lines to hand on: versions, the kind of device and the times. No names, no chat, none of a script's own words. */
export const runText = (run, { app, platform, version }) => [
  `CicaTavern ${app} · ${platform}`,
  t`插件版本：${version || t`没有标明`}`,
  ...runLines(run).map(([label, text]) => t`${label}：${text}`),
].join('\n')

/** The fold, for a plugin's card. `deps`: { api, el, toast, guard, copyText }. */
export function runFold(plugin, { api, el, toast, guard, copyText }) {
  const body = el('div', { class: 'plugin-run-body', 'aria-live': 'polite' })
  const load = async () => {
    const { run, app, platform } = await api(`/api/plugins/${plugin.id}/last-run`)
    body.replaceChildren(...[
      run
        ? el('dl', {}, runLines(run).flatMap(([label, text]) => [el('dt', { text: label }), el('dd', { text })]))
        : el('p', { class: 'hint', text: t`应用这次启动以后，它还没有运行过。发一轮消息再来看。` }),
      el('p', { class: 'hint', text: t`只记最近一轮，关掉应用就没了，不会上传。` }),
      el('div', { class: 'row' }, [
        el('button', { type: 'button', class: 'btn small ghost', text: t`刷新`, onclick: guard(load) }),
        run ? el('button', { type: 'button', class: 'btn small ghost', text: t`复制诊断`, title: t`复制上面这些数字和应用、插件的版本，发给插件作者用。不含对话、插件名和你的数据`, onclick: guard(async () => {
          await copyText(runText(run, { app, platform, version: plugin.release?.version ?? plugin.fileVersion ?? '' }))
          toast(t`已复制诊断`)
        }) }) : null,
      ].filter(Boolean)),
    ])
  }
  const fold = el('details', { class: 'plugin-run' }, [el('summary', { text: t`最近运行` }), body])
  fold.addEventListener('toggle', guard(async () => {
    if (fold.open) await load()
  }))
  return fold
}
