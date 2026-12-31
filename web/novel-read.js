// @ts-check
// 从小说抽取 as it is shown: a novel read a stretch at a time (server/forge/novel.mjs), in the two places that read one:
// 世界书 → 从小说抽取 (web/books.js), where it ends as a worldbook, and 创作角色卡 → 从小说开始 (web/forge.js), where
// it ends as a card. Each keeps the novel and asks again while it is read; here is what both draw of it: the file to
// pick, how far it is and what the rest comes to, and its 梗概.
import { t } from '/i18n.js'
import { catalog, loadCatalog, modelPart } from '/model-catalog.js'
import { decodeTextFile } from '/shared/card-edit.js'
import { MOST_HITS, TIERS, TYPICAL_HITS } from '/shared/crossbook.js'

export const NOVEL_TYPES = { 人物: t`人物`, 地点: t`地点`, 势力: t`势力`, 物品: t`物品`, 设定: t`设定`, 事件: t`事件` } // i18n-ignore: the kinds as the server names them
export const count = n => Number(n ?? 0).toLocaleString()

// 精简 / 标准 / 详细: how much of a book goes into a worldbook (here), a card (从小说开始) or a 穿书 card.
export const TIER_NAMES = { lean: t`精简`, standard: t`标准`, full: t`详细` }
export const TIER_HINTS = {
  lean: t`梗概压到约 1500 字，只带主要人物和最要紧的势力、地点、设定，每条截到 200 字`,
  standard: t`梗概约 4000 字，按出场多少带上一百多条，事件只留主线，每条截到 500 字`,
  full: t`梗概全文，书里记下的条目全部原样带上`,
}

/** The three details as buttons, the one picked lit. */
/** @param titles - what each says on hover (the details as 穿书 and 从小说抽取 take them, unless given) */
// Why a stretch gave nothing (server/forge/novel.mjs whyNothing), and what to do: one sentence for each reason met.
const WHY_WORDS = {
  empty: n => t`第 ${n} 段模型什么也没回，多半是这几段的内容被供应商拦下了：换个模型再重读。`,
  cut: n => t`第 ${n} 段的回答写到输出上限被截断了，一条完整的都没有：换个单次能写更多的模型，或者在「模型供应商」这个供应商的「高级」里把「思考」关掉，再重读。`,
  format: n => t`第 ${n} 段模型回的不是条目列表：可以先换个模型再重读。`,
}
function whyWords(numbers, why = {}) {
  const groups = new Map()
  for (const n of numbers) {
    const kind = WHY_WORDS[why[n]] ? why[n] : 'format'
    groups.set(kind, [...(groups.get(kind) ?? []), n])
  }
  return [...groups].map(([kind, list]) => WHY_WORDS[kind](list.join(t`、`)))
}

export function tierButtons(el, tier, onTier, { disabled = false, label = '', titles = TIER_HINTS } = {}) {
  return el('div', { class: 'forge-cross-tiers', role: 'radiogroup', 'aria-label': label }, TIERS.map(each => el('button', {
    type: 'button',
    class: `btn small${each === tier ? ' primary' : ''}`,
    role: 'radio',
    'aria-checked': String(each === tier),
    disabled,
    title: titles[each],
    text: TIER_NAMES[each],
    onclick: () => each !== tier && onTier(each),
  })))
}

/** A picked file as what the server takes: { name, text }, every encoding read here. */
export const novelFile = async file => ({ name: file.name, text: decodeTextFile(await file.arrayBuffer()) })

/** @param retry - the novel's `retry` while 出错时自动接着读 waits: { message, until, tries, width } */
export function novelStepText(job, retry = null) {
  const [, kind, at, total, reading] = /^(read|redo|merge|digest|shorten|wait):(\d+):(\d+)(?::(\d+))?$/.exec(job.step ?? '') ?? []
  if (kind === 'wait') {
    const seconds = Math.max(0, Math.ceil(((retry?.until ?? 0) - Date.now()) / 1000))
    const fewer = retry?.width ? t`这次先改成同时读 ${retry.width} 段。` : ''
    return t`出错了：${retry?.message ?? ''}。${seconds} 秒后自动接着读（第 ${at} / ${total} 次）。${fewer}`
  }
  // 同时读: several at once, the first of them alone (the ones after it are sent with its names).
  if (kind === 'read' && Number(reading) > 1) return t`同时在读 ${reading} 段，读完了 ${Number(at) - 1} / ${total} 段…可以关掉窗口，回来再看。`
  if (kind === 'read') return t`正在读第 ${at} / ${total} 段…可以关掉窗口，回来再看。`
  if (kind === 'redo') return t`正在重读要补的段：第 ${at} / ${total} 段…`
  if (kind === 'merge') return t`都读完了，正在把同一个名字的几段笔记合成一条：第 ${at} / ${total} 批…`
  if (kind === 'digest') return t`正在写全书的梗概…`
  if (kind === 'shorten') return t`正在把梗概写短…`
  return t`正在发给模型…`
}

/**
 * 读书用的模型, for every place that reads a novel (从小说抽取, 从小说开始, 穿书, 读小说): the models to pick from, the
 * 辅助模型, the default model, and the one picked last (settings.readModel).
 */
export async function readModelContext(api) {
  const [, settings, media] = await Promise.all([
    loadCatalog(api),
    api('/api/settings').catch(() => ({})),
    api('/api/media/settings').catch(() => ({})),
  ])
  return {
    get models() { return catalog.named.map(model => ({ id: model.id, label: `${model.group} · ${model.label}`, short: model.label })) },
    helper: media.media?.helperModel ?? '',
    get main() { return catalog.defaultModel ?? settings.model ?? '' },
    last: settings.readModel ?? '',
  }
}

/** A model picked for reading: the next book begins with it (上次用的). */
export function rememberReadModel(api, pick, ref) {
  if (!pick || !ref) return
  pick.last = ref
  api('/api/settings', { method: 'PUT', body: { readModel: ref } }).catch(() => {})
}

/**
 * 用哪个模型读, picked in one click: the 辅助模型, the default model and the one picked last up front, each named; any
 * other in the list beside them. Reading a book is many requests, so a cheap, quick one is the usual pick.
 * @param el - the page's element helper
 * @param pick - readModelContext
 * @param value - the model the book is read with ('' = none picked: `fallback`, the place's own default)
 * @param onPick - (ref) for one picked
 * @param {{ fallback?: string | (() => string), disabled?: boolean, note?: string }} [more]
 */
export function readModelPicker(el, pick, value, onPick, { fallback = '', disabled = false, note = '' } = {}) {
  if (!pick) return null
  return modelPart(() => drawReaderModels(el, pick, value, onPick, { fallback, disabled, note }))
}

function drawReaderModels(el, pick, value, onPick, { fallback, disabled, note }) {
  const models = pick.models
  const named = ref => (ref ? models.find(model => model.id === ref) : null)
  const current = value || (typeof fallback === 'function' ? fallback() : fallback)
  const quick = []
  for (const [ref, word] of [[pick.helper, t`辅助模型`], [pick.main, t`默认模型`], [pick.last, t`上次用的`]]) {
    const model = named(ref)
    if (model && !quick.some(item => item.ref === ref)) quick.push({ ref, word, model })
  }
  const inQuick = quick.some(item => item.ref === current)
  return el('div', { class: 'read-model' }, [
    el('span', { class: 'read-model-head', text: t`用哪个模型读` }),
    quick.length ? el('div', { class: 'read-model-quick', role: 'radiogroup', 'aria-label': t`用哪个模型读` }, quick.map(item => el('button', {
      type: 'button',
      class: `btn small${item.ref === current ? ' primary' : ''}`,
      role: 'radio',
      'aria-checked': String(item.ref === current),
      disabled,
      title: item.model.label,
      text: t`${item.word} · ${item.model.short}`,
      onclick: () => item.ref !== current && onPick(item.ref),
    }))) : null,
    el('select', { 'aria-label': t`其他模型`, disabled: disabled || !models.length, onchange: event => event.target.value && onPick(event.target.value) }, [
      el('option', { value: '', text: models.length ? t`其他模型…` : t`还没有供应商的模型：先在「设置 → 模型」里添加`, selected: inQuick || !current }),
      current?.includes('/') && !named(current) ? el('option', { value: current, selected: true, disabled: true, text: t`${current}（不可用）` }) : null,
      ...models.map(model => el('option', { value: model.id, text: model.label, selected: !inQuick && model.id === current })),
    ]),
    note ? el('p', { class: 'hint', text: note }) : null,
  ].filter(Boolean))
}

/** The button a file is picked with. @param pick - (file) once one is chosen */
export function novelPick(el, guard, pick) {
  const file = el('input', { type: 'file', accept: '.txt,.md,.text,text/plain,text/markdown', hidden: true, onchange: guard(async event => {
    const [picked] = event.target.files
    event.target.value = ''
    if (picked) await pick(picked)
  }) })
  return el('label', { class: 'btn primary small' }, [t`选文件…`, file])
}

/**
 * How far a novel is: its name and size, what was noted, how many stretches to read and what that comes to, and the
 * buttons that read on, stop and drop it.
 * @param on - { limit(n), parallel(n), run(), runAll(), stop(), drop(), model?(ref), auto?(on), redo?([n]) }
 * @param models - [{ id, label }] to read with, for a place that lets one be picked ('' is the default model)
 */
/** @param pick - 读书用的模型 to pick from (readModelContext); none: no picking here */
export function novelTop(el, novel, on, { pick = null } = {}) {
  const { job, estimate, stage } = novel
  const busy = Boolean(job)
  const limit = el('input', { type: 'number', min: 1, max: novel.stretches.length, value: novel.limit, disabled: busy, 'aria-label': t`读前几段`, onchange: () => on.limit(Number(limit.value) || 0) })
  // Output as a range: a model that thinks a lot writes about twice as much (server/forge/novel.mjs novelEstimate).
  const costs = part => (part.cost == null ? '' : t`，大约 $${part.cost.toFixed(2)}–$${(part.costMost ?? part.cost).toFixed(2)}`)
  const outputs = part => (part.outputMost ? `${count(part.output)}–${count(part.outputMost)}` : count(part.output))
  // The part asked for is read and there is more of the text: it can go on to the end.
  const more = stage === 'ready' && novel.rest?.stretches > 0 ? novel.rest : null
  const left = !estimate.ready
    ? stage === 'ready' && !more ? '' : t`还没有可用的模型：先在「设置 → 模型」里添加供应商，选一个默认模型。`
    : stage === 'reading'
      ? t`还要读 ${estimate.stretches} 段：发给 ${estimate.model}，大约 ${count(estimate.input)} 输入、${outputs(estimate)} 输出 token${costs(estimate)}。输出多少看模型想得多不多，思考多的接近上限；读完后合并同名的条目还要再花一两成。`
      : stage === 'merging'
        ? t`都读完了，还有 ${novel.toMerge} 批同名的笔记要让模型合成一条。「同时合并」调大会快一些。`
        : more ? t`后面还有 ${more.stretches} 段没读：都读完大约 ${count(more.input)} 输入、${outputs(more)} 输出 token${costs(more)}。` : ''
  const found = Object.entries(novel.counts).filter(([, n]) => n).map(([type, n]) => t`${NOVEL_TYPES[type] ?? type} ${n}`).join(t` · `)
  // Reading is many requests: the model for it can be a cheaper one than the card is written with. Shown while it
  // reads too (to be changed after 停下): 接着抽 goes on with the new one from where the last one stopped.
  const picker = pick && on.model
    ? readModelPicker(el, pick, novel.model, on.model, { fallback: () => pick.main, disabled: busy, note: busy ? t`先点「停下」再换，接着抽就用新的接着读` : t`读书的请求多，挑个便宜快的就行；中途换了，接着抽就用新的接着读` })
    : null
  // 出错时自动接着读: a failure waiting mends (限流, a provider down a while, a broken connection) is waited out.
  const auto = on.auto && (stage !== 'ready' || more || novel.redo?.length)
    ? el('label', { class: 'book-novel-limit' }, [
        el('input', { type: 'checkbox', checked: novel.auto, disabled: busy, title: busy ? t`先点「停下」再改` : '', onchange: event => on.auto(event.target.checked) }),
        el('span', { text: t`出错时自动接着读（限流、断线、服务暂时不可用时等一会儿再试，最多 ${novel.autoTries} 次；密钥错、被拒绝这类不重试）` }),
      ])
    : null
  // 补读: a stretch skipped, or one read badly, read again; what it gave before is swapped for what it gives now.
  const redoAt = el('input', { type: 'number', min: 1, max: novel.done, value: novel.failed[0] ?? 1, 'aria-label': t`重读第几段` })
  const redo = on.redo && !busy && novel.done > 0
    ? el('div', { class: 'book-novel-limit' }, [
        el('span', { text: t`重读第` }),
        redoAt,
        el('span', { text: t`段` }),
        el('button', { type: 'button', class: 'btn small', disabled: !estimate.ready, text: t`重读`, onclick: () => {
          const n = Math.round(Number(redoAt.value))
          if (n >= 1 && n <= novel.done) on.redo([n])
        } }),
        el('span', { class: 'hint', text: t`（这段原来记下的换成重读的；之后同名的会重新合并）` }),
      ])
    : null
  const pending = novel.redo?.length ? t`还有第 ${novel.redo.join(t`、`)} 段要重读，点「接着抽」继续。` : ''
  // Stretches read at once: faster, at the price of more requests a minute than some providers let through. Shown while
  // reading too (as it is set; changed between runs). The same number of batches are put together at once afterwards.
  const merging = stage === 'merging'
  const width = stage !== 'ready' || more
    ? el('label', { class: 'book-novel-limit' }, [
        el('span', { text: merging ? t`同时合并` : t`同时读` }),
        el('select', { 'aria-label': merging ? t`同时合并几批` : t`同时读几段`, disabled: busy, title: busy ? t`先点「停下」再改，改完点「接着抽」` : '', onchange: event => on.parallel(Number(event.target.value)) }, [...new Set([1, 2, 3, 4, 6, 8, novel.parallel])].sort((a, b) => a - b).map(n => el('option', { value: n, text: String(n), selected: novel.parallel === n }))),
        el('span', { text: merging
          ? t`批（越多合并得越快；供应商报限流或请求太多，就调小）`
          : t`段（读完后合并同名笔记也同时发这么多批。越多越快；供应商报限流或请求太多，就调小。有的供应商或中转同时只处理一个请求，调大也不会更快）` }),
      ])
    : null
  return el('div', { class: 'book-novel' }, [
    el('p', {}, [el('b', { text: novel.name }), el('span', { class: 'hint', text: t` · ${count(novel.chars)} 字 · 切成 ${novel.stretches.length} 段（不是一章一段：按章节拼成每段约 1.2 万字，几章一段，一段发一次请求）` })]),
    el('p', { class: 'hint', text: t`已经读了 ${novel.done} 段${found ? t`，记下：${found}` : ''}。` }),
    novel.failed.length
      ? el('div', { class: 'ce-outcome warn' }, [
          el('span', { text: [t`第 ${novel.failed.join(t`、`)} 段跳过了，里面的内容没有记下。`, ...whyWords(novel.failed, novel.why)].join('') }),
          on.redo && !busy ? el('button', { type: 'button', class: 'btn small', disabled: !estimate.ready, text: t`重读跳过的 ${novel.failed.length} 段`, title: t`可以先换个模型再重读`, onclick: () => on.redo(novel.failed) }) : null,
        ].filter(Boolean))
      : null,
    novel.redoMissed?.length ? el('p', { class: 'ce-outcome warn', text: [t`重读第 ${novel.redoMissed.join(t`、`)} 段还是没读成，留着原来记下的。`, ...whyWords(novel.redoMissed, novel.why)].join('') }) : null,
    stage === 'reading' && !busy ? el('label', { class: 'book-novel-limit' }, [el('span', { text: t`只读前` }), limit, el('span', { text: t`段（共 ${novel.stretches.length} 段；想先试试，填个小的数）` })]) : null,
    picker,
    width,
    auto,
    redo,
    pending && !busy ? el('p', { class: 'hint', text: pending }) : null,
    left ? el('p', { class: 'hint', text: left }) : null,
    novel.error && !busy ? el('p', { class: 'ce-outcome warn', text: novel.error }) : null,
    el('div', { class: 'row book-novel-actions' }, [
      busy
        ? el('span', { class: 'forge-working' }, [el('span', { class: 'dots' }), el('span', { text: novelStepText(job, novel.retry) })])
        : stage !== 'ready'
          ? el('button', { type: 'button', class: 'btn primary small', disabled: !estimate.ready, text: novel.done ? t`接着抽` : t`开始抽取`, onclick: () => on.run() })
          : more
            ? el('button', { type: 'button', class: 'btn small', disabled: !estimate.ready, text: t`把剩下的 ${more.stretches} 段也读完`, onclick: () => on.runAll() })
            : null,
      busy ? el('button', { type: 'button', class: 'btn small', text: t`停下`, title: t`读完的几段都留着，之后可以接着抽`, onclick: () => on.stop() }) : null,
      el('span', { class: 'grow' }),
      busy ? null : el('button', { type: 'button', class: 'btn ghost small', text: t`不要了`, title: t`丢掉这部小说和已经记下的内容`, onclick: () => { if (confirm(t`丢掉「${novel.name}」和已经记下的 ${novel.entries.length} 条？`)) on.drop() } }),
    ]),
  ].filter(Boolean))
}

/**
 * 梗概: the whole book in a few thousand characters, written from what was noted. Asked for with a button (one
 * request), then the player's to change. null till the novel is read and put together.
 * @param on - { write(), keep(text) }
 * @param why - what it is for, in the place that shows it
 */
export function novelDigest(el, novel, on, why) {
  if (novel.stage !== 'ready' || !novel.entries.length) return null
  const busy = Boolean(novel.job)
  const box = el('textarea', { class: 'book-novel-digest', rows: 10, 'aria-label': t`全书梗概`, disabled: busy, onchange: () => on.keep(box.value) })
  box.value = novel.digest ?? ''
  return el('div', { class: 'book-novel' }, [
    el('p', {}, [el('b', { text: t`全书梗概` }), el('span', { class: 'hint', text: t` · ${why}` })]),
    novel.digest
      ? box
      : el('p', { class: 'hint', text: t`还没有写。让模型从上面记下的条目里写一份（一次请求，不再读原文）：世界和基调、主线、主要人物、主要势力。写出来可以自己改。` }),
    novel.digestStale ? el('p', { class: 'ce-outcome warn', text: t`写完梗概以后又读了新的段落，这份梗概没有包括后面的内容。可以重写一份。` }) : null,
    el('div', { class: 'row book-novel-actions' }, [
      el('button', { type: 'button', class: novel.digest ? 'btn small' : 'btn primary small', disabled: busy || !novel.estimate.ready, text: novel.digest ? t`重写梗概` : t`写梗概`, onclick: () => { if (!novel.digest || confirm(t`重写会盖掉现在这份梗概，包括你改过的地方。继续？`)) on.write() } }),
      novel.digest ? el('span', { class: 'hint', text: t`改完点一下别处就保存了。` }) : null,
    ]),
  ].filter(Boolean))
}

/**
 * 存成世界书时带多少: the book read, at the detail picked (novel.tiers, from the server), and what that comes to: the
 * 梗概 always there, the entries when named. A detail that holds less of the 梗概 than there is can have it written
 * shorter (one request); else saving cuts it at a paragraph. null till something is noted.
 * @param on - { tier(name), shorter(name) }
 */
export function novelTiers(el, novel, tier, on) {
  const numbers = novel.tiers?.[tier]
  if (!numbers) return null
  const busy = Boolean(novel.job)
  const digest = String(novel.digest ?? '').trim()
  const turn = n => count((digest ? numbers.digestTokens : 0) + numbers.eachTokens * n)
  const short = novel.digests?.[tier]
  return el('div', { class: 'book-novel-tiers' }, [
    el('p', {}, [el('b', { text: t`存成世界书时带多少` }), el('span', { class: 'hint', text: t` · 书越长，每轮占的上下文越多。选一档会重新勾选下面的条目，勾完还能自己改。` })]),
    tierButtons(el, tier, on.tier, { disabled: busy, label: t`存成世界书时带多少` }),
    el('p', { class: 'hint', text: TIER_HINTS[tier] }),
    el('p', { class: 'hint', text: digest
      ? t`这一档：梗概约 ${count(numbers.digestChars)} 字，每轮都带（约 ${count(numbers.digestTokens)} token）；条目 ${count(numbers.entries)} 条、${count(numbers.entryChars)} 字，提到名字时才发。一轮大约 ${turn(TYPICAL_HITS)} token，提到的名字多时最多约 ${turn(MOST_HITS)} token。`
      : t`这一档：条目 ${count(numbers.entries)} 条、${count(numbers.entryChars)} 字，提到名字时才发。一轮大约 ${turn(TYPICAL_HITS)} token，提到的名字多时最多约 ${turn(MOST_HITS)} token。` }),
    digest && numbers.shorter ? el('div', { class: 'row book-novel-actions' }, [
      el('span', { class: 'hint', text: t`梗概有 ${count(digest.length)} 字，这一档最多约 ${count(numbers.digestChars)} 字。不写短的话，存的时候从段落处截断，后面的剧情就没了。` }),
      el('button', { type: 'button', class: 'btn small', disabled: busy || !novel.estimate.ready, text: t`写一版短的`, title: t`让模型照现在的梗概写一版短的（一次请求）`, onclick: () => on.shorter(tier) }),
    ]) : null,
    short ? el('details', { class: 'book-novel-short' }, [
      el('summary', { text: t`这一档的短梗概（${count(short.length)} 字），存的时候用它` }),
      el('p', { class: 'book-novel-text', text: short }),
    ]) : null,
  ].filter(Boolean))
}
