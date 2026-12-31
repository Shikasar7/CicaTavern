// @ts-check
// 设置 → 更多 → 改动和回收站 (server/changes.mjs): what plugins and scripts changed, each taken back or all of one's at
// once, and what was deleted, brought back or cleared for good. And the notice after a change, 「某插件 改了人设「阿青」 ·
// 撤销」, which the rest of the app shows through here (web/app.js changesUi). Loaded when first needed.
import { t } from '/i18n.js'
import { sizeText } from '/storage.js'

/** Changes this close together are one notice. */
const TOGETHER_MS = 3000
const NOTICE_MS = 9000

const kindOf = key => String(key ?? '').split(':')[0]
const NAMED = {
  preset: name => t`预设「${name}」`, card: name => t`角色卡「${name}」`, book: name => t`世界书「${name}」`, persona: name => t`人设「${name}」`, style: name => t`文风「${name}」`,
  picks: () => t`默认选用的预设、人设和世界书`,
}

const pad = n => String(n).padStart(2, '0')
/** "12-08 11:06" */
function when(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 「人设「阿青」」 */
const itemName = item => (NAMED[kindOf(item.key)] ?? String)(item.label || t`未命名`)

/** What a sync deleted or replaced here: what a card's frames or a plugin keep has no name of its own. */
const syncedName = item => (kindOf(item.key) === 'frame' ? (item.label ? t`「${item.label}」界面存的内容` : t`界面存的内容`)
  : ['pdata', 'plocal'].includes(kindOf(item.key)) ? (item.label ? t`插件存的数据「${item.label}」` : t`插件存的数据`) : item.label || item.key)

/** What a change is about: what only follows from the rest (the cards a deleted book was on) is left out. */
function mainOf(change) {
  // An undoing is of several changes: each of them counts.
  const main = change.items.filter(item => (change.by.kind === 'undo' ? !item.follows : item.op !== 'edit'))
  return main.length ? main : change.items.length > 1 ? change.items.filter(item => item.key !== 'picks') : change.items
}

/** What a change did, in a line: 「改了人设「阿青」」. */
function whatOf(change) {
  const words = { edit: name => t`改了${name}`, create: name => t`新建了${name}`, delete: name => t`删除了${name}` }
  const back = { edit: name => t`改回了${name}`, create: name => t`恢复了${name}`, delete: name => t`收回了${name}` }
  const items = mainOf(change)
  const shown = items.slice(0, 3).map(item => (change.by.kind === 'undo' ? back : words)[item.op](itemName(item)))
  return items.length > shown.length ? t`${shown.join(t`、`)}，一共 ${items.length} 处` : shown.join(t`、`)
}

/** Whose it is, by name. */
function whoOf(by) {
  if (by.kind === 'player') return t`你`
  if (by.kind === 'undo') return t`撤销`
  const name = by.name || t`未命名`
  return by.kind === 'plugin' ? t`插件「${name}」` : by.kind === 'card' ? t`角色卡「${name}」的脚本` : by.kind === 'preset' ? t`预设「${name}」的脚本` : t`全局脚本「${name}」`
}

/**
 * @param deps - { api, el, toast, guard, getChat() (the open one), onChat(chat): as it is after its prefix was built
 *   again, onChanged(keys): these things are not as this page has them }
 */
export function initChanges({ api, el, toast, guard, getChat, onChat, onChanged }) {
  let dialog = null
  let body = null
  // What the window shows: 改动 or 回收站; whose ('' everyone, 'plugin:<id>').
  let tab = 'changes'
  let whose = ''
  let whoseName = ''

  const chatId = () => getChat()?.id ?? ''

  /** After something was taken back: the open chat and the lists follow, and it is said. */
  async function settle(answer, { then = null, quiet = false } = {}) {
    if (answer.chat && chatId() === answer.chat.id) onChat(answer.chat)
    await onChanged([...(answer.change?.items ?? []).map(item => item.key), ...(answer.restored ?? []).map(item => item.key)])
    await then?.(answer)
    if (dialog?.open) await draw()
    if (quiet) return
    const copy = (answer.restored ?? []).some(one => one.copy)
    const left = (answer.left ?? []).length
    const said = copy ? t`已还原。原来的编号被另一份占着，这一份另存了` : answer.restored?.length ? t`已还原${answer.restored.map(itemName).join(t`、`)}` : t`已撤销`
    toast(left ? t`${said}。有 ${left} 处后来又改过或已经删了，没有动` : said, left || copy ? 7000 : 4000)
  }

  /** One change taken back; asked which side to keep where the player changed the same place since. → whether it was. */
  async function undo(id, options = {}) {
    let conflicts = 'ask'
    for (;;) {
      try {
        const answer = await api(`/api/changes/${id}/undo`, { method: 'POST', body: { conflicts, chatId: chatId() } })
        await settle(answer, options)
        return true
      } catch (error) {
        if (error.code !== 'changed' || !error.conflicts?.length) throw error
        conflicts = await choose(error.conflicts)
        if (!conflicts) return false
      }
    }
  }

  async function restore(id, options = {}) {
    await settle(await api(`/api/trash/${id}/restore`, { method: 'POST', body: { chatId: chatId() } }), options)
  }

  /** Both texts of each place changed again since. → 'mine', 'before' or null (nothing is done). */
  function choose(conflicts) {
    return new Promise(resolve => {
      let picked = null
      const side = (title, text, missing) => el('div', { class: 'change-side' }, [
        el('h4', { text: title }),
        text === null ? el('p', { class: 'hint', text: missing }) : el('pre', { text }),
      ])
      const mine = el('button', { type: 'button', class: 'btn primary', text: t`留我的，其余撤掉`, onclick: () => { picked = 'mine'; box.close() } })
      const box = el('dialog', { class: 'dialog change-choice', 'aria-label': t`后来又改过` }, [el('form', { method: 'dialog' }, [
        el('h2', { text: t`这里后来又改过` }),
        el('p', { class: 'muted small', text: conflicts.length > 1 ? t`有 ${conflicts.length} 处在这次改动之后又改过。撤销时留哪一边？别的地方照常撤销。` : t`这一处在这次改动之后又改过。撤销时留哪一边？别的地方照常撤销。` }),
        el('div', { class: 'change-conflicts' }, conflicts.map(one => el('section', { class: 'change-conflict' }, [
          el('h3', { text: one.part ? `${itemName(one)} · ${one.part}` : itemName(one) }),
          one.whole
            ? el('p', { class: 'hint', text: one.part ? t`图片后来又换过。` : t`它是这次新建的，后来又改过。恢复成原来的样子会把它放进回收站。` })
            : el('div', { class: 'change-sides' }, [side(t`现在的`, one.now, t`现在没有这一处`), side(t`原来的`, one.before, t`原来没有这一处`)]),
        ]))),
        el('div', { class: 'row change-answers' }, [
          mine,
          el('button', { type: 'button', class: 'btn', text: t`全部恢复成原来的`, onclick: () => { picked = 'before'; box.close() } }),
          el('button', { class: 'btn ghost', value: 'cancel', text: t`取消` }),
        ]),
      ])])
      box.addEventListener('close', () => {
        box.remove()
        resolve(picked)
      }, { once: true })
      document.body.append(box)
      box.showModal()
      mine.focus()
    })
  }

  // ─── The notice ──────────────────────────────────────────────────────

  let waiting = []
  // Written on by the same one: its record is the one already said.
  const said = new Set()
  /** A plugin or a script changed something (a write's answer `change`). `note`: more to say after it. */
  function wrote(change, { note = '' } = {}) {
    if (!change || change.by.kind === 'player') return
    waiting = waiting.filter(one => one.change.id !== change.id && Date.now() - one.at < TOGETHER_MS)
    if (said.has(change.id) && !waiting.length) return note ? toast(note, 4000) : undefined
    said.add(change.id)
    waiting.push({ change, at: Date.now() })
    if (waiting.length === 1) {
      const [who, items] = [whoOf(change.by), mainOf(change)]
      const [name, { op }] = [itemName(items[0]), items[0]]
      const text = items.length > 1 ? t`${who}改了 ${items.length} 处` : op === 'create' ? t`${who}新建了${name}` : op === 'delete' ? t`${who}删除了${name}` : t`${who}改了${name}`
      return toast(note ? t`${text}。${note}` : text, NOTICE_MS, { action: { text: t`撤销`, run: guard(() => undo(change.id)) } })
    }
    const one = waiting.every(({ change: other }) => other.by.kind === change.by.kind && other.by.id === change.by.id)
    const n = waiting.reduce((sum, { change: other }) => sum + other.items.length, 0)
    toast(one ? t`${whoOf(change.by)}改了 ${n} 处` : t`插件和脚本改了 ${n} 处`, NOTICE_MS, { action: { text: t`查看`, run: () => open({ by: one ? `${change.by.kind}:${change.by.id}` : '' }) } })
  }

  /** The player deleted something, no question asked: `text` says it, 撤销 brings it back and runs `then`. */
  function deleted({ text, changeId, then = null }) {
    toast(text, NOTICE_MS, changeId ? { action: { text: t`撤销`, run: guard(() => restore(changeId, { then })) } } : {})
  }

  // ─── The window ──────────────────────────────────────────────────────

  /** `by`: 'plugin:<id>' for one source's changes alone, `name` the plugin's; `bin`: on the recycle bin. */
  const open = guard(async ({ by = '', name = '', bin = false } = {}) => {
    whose = by
    whoseName = name
    tab = bin ? 'bin' : 'changes'
    dialog = dialog ?? document.body.appendChild(el('dialog', { class: 'dialog wide changes', 'aria-label': t`改动和回收站` }))
    body = el('div', { class: 'changes-body' }, [el('p', { class: 'muted', text: t`加载中…` })])
    const tabs = el('div', { class: 'seg changes-tabs' }, [['changes', t`改动`], ['bin', t`回收站`]].map(([id, text]) => el('button', {
      type: 'button', 'data-tab': id, 'aria-pressed': String(id === tab), ...(id === tab ? { autofocus: true } : {}), text, onclick: guard(async () => {
        tab = id
        for (const one of tabs.children) one.setAttribute('aria-pressed', String(one.dataset.tab === tab))
        await draw()
      }),
    })))
    dialog.replaceChildren(el('form', { method: 'dialog' }, [
      el('div', { class: 'library-head' }, [el('h2', { text: t`改动和回收站` })]),
      tabs, body,
      el('div', { class: 'row end' }, [el('button', { class: 'btn', value: 'cancel', text: t`关闭` })]),
    ]))
    if (!dialog.open) dialog.showModal()
    await draw()
  })

  // One reading at a time is shown: a slow one never lands on a newer.
  let reading = 0
  async function draw() {
    const turn = ++reading
    const top = body.scrollTop
    const rows = tab === 'bin' ? await binRows() : await changeRows()
    if (turn !== reading) return
    body.replaceChildren(...rows.filter(Boolean))
    body.scrollTop = top
  }

  async function changeRows() {
    const list = await api('/api/changes?limit=500')
    const sources = new Map()
    for (const { by } of list) if (by.kind !== 'undo') sources.set(`${by.kind}:${by.id}`, by.kind === 'player' ? t`你自己` : whoOf(by))
    if (whose && !sources.has(whose)) {
      const plugin = whose.startsWith('plugin:')
      sources.set(whose, plugin ? (whoseName ? t`插件「${whoseName}」` : t`这个插件`) : t`这个来源`)
    }
    const shown = list.filter(({ by }) => !whose || `${by.kind}:${by.id}` === whose || (by.kind === 'undo' && whose.endsWith(`:${by.id}`) && by.id))
    const mine = shown.filter(one => !one.undone && one.by.kind !== 'undo')
    const select = el('select', { 'aria-label': t`谁改的`, onchange: guard(async () => { whose = select.value; await draw() }) }, [
      el('option', { value: '', text: t`所有来源` }),
      ...[...sources].map(([value, text]) => el('option', { value, text, selected: value === whose })),
    ])
    const all = whose && !whose.startsWith('player') && mine.length > 1 ? el('button', { type: 'button', class: 'btn small', text: t`全部撤销`, onclick: guard(async () => {
      const answer = await api('/api/changes/undo-all', { method: 'POST', body: { by: whose, chatId: chatId() } })
      await settle(answer, { quiet: true })
      const left = answer.left.length
      toast(left ? t`撤销了 ${answer.undone} 次改动。有 ${left} 处后来又改过或已经删了，没有动` : t`撤销了 ${answer.undone} 次改动`, left ? 7000 : 4000)
    }) }) : null
    return [
      el('p', { class: 'muted small', text: t`插件和脚本对预设、角色卡、世界书、人设的改动，还有你删掉的东西。留 30 天。撤销只收回那一次改的地方，你后来改的别处不动。` }),
      sources.size ? el('div', { class: 'row changes-tools' }, [select, all]) : null,
      whose.startsWith('plugin:') ? el('p', { class: 'hint', text: t`这个插件写进记忆簿的条目，在对话的「记忆」里撤销。它改过的消息和变量不在这里，撤不回来。` }) : null,
      ...(shown.length ? shown.map(changeRow) : [el('p', { class: 'hint changes-empty', text: whose ? t`它还没有改过这些东西。` : t`还没有改动。` })]),
    ]
  }

  function changeRow(change) {
    // A deletion is brought back; anything else is taken back. An undoing with more in it than that is done again whole.
    const bin = !change.undone && change.items.some(item => item.op === 'delete') && (change.by.kind !== 'undo' || change.items.every(item => item.op === 'delete' || item.follows))
    return el('div', { class: `change-row${change.undone ? ' done' : ''}` }, [
      el('span', { class: 'change-what' }, [
        el('b', { text: whatOf(change) }),
        el('small', { class: 'hint', text: `${when(change.at)} · ${change.what === 'back' ? t`退回扩展时` : change.by.kind === 'undo' && change.by.name ? t`撤销「${change.by.name}」的改动` : whoOf(change.by)}` }),
      ]),
      // A double click is one: the undoing, with its 重做, comes in this row's place.
      change.undone ? el('span', { class: 'hint', text: bin ? '' : t`已撤销` })
        : el('button', { type: 'button', class: 'btn small', text: bin ? t`还原` : change.by.kind === 'undo' ? t`重做` : t`撤销`, onclick: guard(event => event.detail < 2 && undo(change.id)) }),
    ])
  }

  async function binRows() {
    // What a sync deleted here has a bin of its own (server/sync/apply.mjs); an edition without sync has none.
    const [list, synced] = await Promise.all([api('/api/trash'), api('/api/sync/trash').catch(() => [])])
    const bytes = list.reduce((sum, one) => sum + one.bytes, 0)
    return [
      el('p', { class: 'muted small', text: t`删掉的角色卡、预设、世界书、人设和文风在这里留 30 天，立绘、配乐、存档都在。还原后，原来挂着它、用着它的地方也一起恢复。` }),
      list.length ? el('div', { class: 'row changes-tools' }, [
        el('span', { class: 'muted small', text: t`${list.length} 项，占 ${sizeText(bytes)}` }),
        el('button', { type: 'button', class: 'btn small ghost danger', text: t`清空回收站`, onclick: guard(async () => {
          if (!confirm(t`彻底删除回收站里的 ${list.length} 项？删了就找不回来了。`)) return
          await api('/api/trash', { method: 'DELETE' })
          await draw()
          toast(t`回收站清空了，腾出 ${sizeText(bytes)}`)
        }) }),
      ]) : null,
      ...(list.length ? list.map(binRow) : [el('p', { class: 'hint changes-empty', text: t`空的。` })]),
      synced.length ? el('h3', { class: 'changes-h', text: t`因为同步删掉或换下来的` }) : null,
      ...synced.map(item => el('div', { class: 'change-row' }, [
        el('span', { class: 'change-what' }, [el('b', { text: syncedName(item) }), el('small', { class: 'hint', text: item.replaced ? t`换下来的旧数据 · ${when(item.at)} 两边都改过，留了较新的` : item.peer ? t`${when(item.at)} · 「${item.peer.name}」那边删的` : when(item.at) })]),
        el('button', { type: 'button', class: 'btn small', text: t`还原`, onclick: guard(async () => {
          await api('/api/sync/trash/restore', { method: 'POST', body: { batch: item.batch, key: item.key } })
          await onChanged([item.key])
          await draw()
          toast(t`已还原，下次同步会带到另一边`)
        }) }),
      ])),
    ]
  }

  function binRow(entry) {
    const names = entry.items.map(itemName).join(t`、`)
    const days = Math.max(1, Math.ceil((new Date(entry.until).getTime() - Date.now()) / 86400000))
    const picture = entry.items.some(item => item.picture)
    return el('div', { class: 'change-row' }, [
      picture ? el('img', { class: 'change-picture', src: `/api/trash/${entry.id}/picture`, alt: '', loading: 'lazy' }) : null,
      el('span', { class: 'change-what' }, [
        el('b', { text: names }),
        el('small', { class: 'hint', text: [t`${when(entry.at)} ${entry.by.kind === 'player' ? t`你删的` : entry.by.kind === 'undo' ? t`撤销时收回的` : t`${whoOf(entry.by)}删的`}`, sizeText(entry.bytes), t`还留 ${days} 天`].join(' · ') }),
        entry.items.some(item => item.workshop) ? el('small', { class: 'hint', text: t`从工坊装的：还原后是你自己的一份，不再收到工坊的更新` }) : null,
      ]),
      el('span', { class: 'change-buttons' }, [
        el('button', { type: 'button', class: 'btn small', text: t`还原`, onclick: guard(event => event.detail < 2 && restore(entry.id)) }),
        el('button', { type: 'button', class: 'btn small ghost danger', text: t`彻底删除`, onclick: guard(async () => {
          if (!confirm(t`彻底删除${names}？删了就找不回来了。`)) return
          await api(`/api/trash/${entry.id}`, { method: 'DELETE' })
          await draw()
        }) }),
      ]),
    ])
  }

  return { open, undo, restore, wrote, deleted }
}
