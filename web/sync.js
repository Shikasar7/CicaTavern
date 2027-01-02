// @ts-check
// 设置 → 更多 → 多端同步 (server/sync/, plans/36): this device's name and whether others may connect to it, the devices
// paired with it, what waits for a decision (更新替换 / 合并 / 另存一份), and the 同步记录 with 撤销 and the 同步回收站.
// On a phone (plans/89) 「让别的设备连过来」 shows a pairing code at once and 「连到另一台」 looks for the other device by itself.
// web/app.js loads this file when the window is first opened, so a server started before the file existed still
// serves the page.
import { t } from '/i18n.js'
import { guideMark } from '/manual-links.js'

const KIND_TEXT = () => ({
  cards: [t`角色卡`, t`卡和它的头像、立绘、场景图、CG、配乐、存档、卡界面的存储，还有创作中的卡。从工坊装的卡，工坊给它的限制一起带过去`],
  chats: [t`对话`, t`每一轮、每个分支和配图，剧情向导的聊天`],
  books: [t`世界书`, t`独立的世界书`],
  presets: [t`预设和脚本`, t`预设、预设带的脚本、全局的酒馆助手脚本和插件。从工坊装的预设和插件不同步，在每台设备上各装一次`],
  lists: [t`正则、人设、文风等`, t`全局正则和正则集、你的角色和头像、文风、屏蔽词、提示词库、外观库、题材包。从工坊装的正则集不同步，在每台设备上各装一次`],
  settings: [t`界面和对话设置`, t`外观、所有卡通用的音乐、语言、快捷回复、上下文与压缩、长期记忆等。网络代理和手机访问是每台设备自己的，不同步`],
  providers: [t`供应商（不含密钥）`, t`地址、模型和参数，默认模型，配图和朗读设置。本机地址的供应商不同步`],
  keys: [t`密钥`, t`API Key 和其他密钥。两边都勾上才会传`],
  history: [t`抽图历史`, t`重画、换图之前的旧图。占地方`],
})
const KIND_SHORT = () => ({ cards: t`角色卡`, chats: t`对话`, books: t`世界书`, presets: t`预设`, lists: t`列表`, settings: t`设置`, providers: t`供应商`, keys: t`密钥`, history: t`抽图历史` })

let dialog = null
let current = null
let deps = null
let unlisten = null
let codeVoid = null
let codeTimer
let addSession = 0
let homeRequest = 0
// A report from the other device can redraw the list while a local edit is being saved.
const savingAuto = new Map()
let autoRevision = 0
let lastIssue = null
let onPhone = false
let leaveCode = null // a phone's pairing code is on screen: takes it back
let codesAsked = 0

// A closed vocabulary, never the raw exception, request body, host, device name or pairing code.
function issue(message, detail, since) {
  const stage = ['discovery', 'input', 'hello', 'start', 'confirm', 'first-sync'].includes(detail?.stage) ? detail.stage : 'pair'
  const reasons = ['no-results', 'address', 'code', 'timeout', 'refused', 'http', 'invalid-response', 'unreachable', 'wrong-service', 'version', 'self', 'closed', 'used', 'busy', 'unconfirmed', 'incomplete']
  const reason = reasons.includes(detail?.reason) ? detail.reason : 'unknown'
  const edition = document.documentElement.dataset.edition
  const platform = ['android','release','personal'].includes(edition) ? edition : 'web'
  const version = /^\d+\.\d+\.\d+$/.test(deps.version) ? deps.version : '-'
  const elapsed = Math.max(0, Math.round(performance.now() - since))
  return { message, summary: [new Date().toISOString(), platform, version, stage, reason, elapsed + 'ms'].join(' · ') }
}

function issuePanel(problem) {
  if (!problem) return null
  const { el, copyText } = deps
  return el('div', { class: 'sync-issue', role: 'status' }, [
    el('p', { class: 'hint warn', text: problem.message }),
    el('details', {}, [
      el('summary', { text: t`同步诊断` }),
      el('p', { class: 'hint', text: problem.summary }),
      el('button', { type: 'button', class: 'btn small', text: t`复制同步诊断`, onclick: () => copyText(problem.summary) }),
    ]),
  ])
}

/** "12-08 11:06": a time as the lists show it. */
function when(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = n => String(n).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** "3 分钟前": how long ago, roughly. */
function ago(value) {
  if (!value) return t`还没同步过`
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000)
  if (minutes < 1) return t`刚刚同步过`
  if (minutes < 60) return t`${minutes} 分钟前同步过`
  if (minutes < 24 * 60) return t`${Math.round(minutes / 60)} 小时前同步过`
  return t`${when(value)} 同步过`
}

/** What an item is, in words: 「角色卡「林雪」」. */
function itemName(entry) {
  const kind = KIND_SHORT()[entry.kind] ?? ''
  const key = String(entry.key ?? '')
  if (key === 'settings') return t`设置`
  if (key === 'providers') return t`供应商列表`
  if (key === 'globals') return t`全局脚本和插件`
  if (key.startsWith('frame:')) return entry.label ? t`「${entry.label}」界面存的内容` : t`界面存的内容`
  if (/^(pdata|plocal):/.test(key)) return entry.label ? t`插件存的数据「${entry.label}」` : t`插件存的数据`
  if (key.startsWith('file:')) return t`${kind}「${key.slice(5).replace(/\.json$/, '')}」`
  return entry.label ? t`${kind}「${entry.label}」` : kind
}

/**
 * @param d - { api, el, toast, guard, cards(): [{ id, name }] }
 */
export async function openSync(d) {
  deps = d
  const { el } = deps
  dialog = dialog ?? document.body.appendChild(el('dialog', { class: 'dialog card-pack sync', 'aria-label': t`多端同步` }))
  await home()
  if (!dialog.open) dialog.showModal()
  unlisten?.()
  // A sync finished elsewhere (automatic, the other device): the list as it is now.
  const refresh = event => {
    // The code on screen is void: someone got it wrong, or stopped halfway.
    if (dialog?.open && current === 'add' && event.detail?.what === 'pair-failed') codeVoid?.()
    // Used: the new device is in the list.
    if (dialog?.open && current === 'add' && event.detail?.what === 'paired') home().catch(() => {})
    if (dialog?.open && current === 'home' && event.detail?.what === 'progress' && onPhone) {
      const status = dialog.querySelector(`[data-peer="${event.detail.peer}"] .sync-status`)
      if (status) status.textContent = progressText(event.detail)
    }
    if (dialog?.open && current === 'home' && onPhone && ['start', 'calling'].includes(event.detail?.what)) home().catch(() => {})
    if (dialog?.open && current === 'home' && ['done', 'paired', 'unpaired', 'resolved', 'report', 'pair-failed'].includes(event.detail?.what)) home().catch(() => {})
  }
  window.addEventListener('cicatavern-sync', refresh)
  unlisten = () => window.removeEventListener('cicatavern-sync', refresh)
  dialog.addEventListener('close', () => {
    clearTimeout(codeTimer)
    addSession++
    current = null
    codeVoid = null
    lastIssue = null
    leaveCode?.()
    leaveCode = null
    unlisten?.()
  }, { once: true })
}

function frame(title, children, back) {
  const { el } = deps
  dialog.replaceChildren(el('form', { method: 'dialog', class: 'sync-form' }, [
    el('h2', {}, [title, guideMark('devices')]),
    ...children,
    el('div', { class: 'row between sync-foot' }, [
      el('span'),
      back ? el('button', { type: 'button', class: 'btn', text: t`返回`, onclick: () => back() }) : el('button', { class: 'btn', value: 'cancel', text: t`关闭` }),
    ]),
  ]))
}

async function home() {
  const { api, el, guard, toast } = deps
  current = 'home'
  leaveCode = null
  clearTimeout(codeTimer)
  const request = ++homeRequest
  const revision = autoRevision
  const view = await api('/api/sync')
  if (request !== homeRequest || current !== 'home') return
  // The answer predates a completed edit. Keep the new switch value and ask for the current list.
  if (revision !== autoRevision) return home()
  const { device } = view
  onPhone = device.phone === true
  const twoWays = onPhone && device.canServe
  const name = el('input', { type: 'text', class: 'sync-name', value: device.name, maxlength: 40, 'aria-label': t`本机名字` })
  name.onchange = guard(async () => {
    await api('/api/sync/device', { method: 'PUT', body: { name: name.value } })
    toast(t`已改名`, 2000)
  })
  const serve = el('input', { type: 'checkbox', checked: device.serve, onchange: guard(async () => {
    serve.disabled = true
    try {
      await api('/api/sync/device', { method: 'PUT', body: { serve: serve.checked } })
    } finally {
      await home()
    }
  }) })

  const own = el('section', { class: 'sync-section' }, [
    el('label', { class: 'sync-line' }, [el('span', { class: 'sync-label', text: t`本机名字` }), name]),
    twoWays ? null : device.canServe ? el('label', { class: 'sync-line sync-switch' }, [
      serve,
      el('span', { class: 'card-pack-name' }, [
        el('b', { text: t`让别的设备连过来同步` }),
        el('small', { class: 'hint', text: device.serve
          ? (device.addresses.length ? t`别的设备找不到这台时，手动填这个地址：${device.addresses.join(t`、`)}` : t`已打开，端口 ${device.port}`)
          : t`手机和另一台电脑要和这台同步，就打开它。只有配对过的设备能连，内容加密传输` }),
      ]),
    ]) : el('p', { class: 'hint', text: t`手机只能主动连电脑：先在电脑的 CicaTavern 里打开「让别的设备连过来同步」，再在这里添加设备。` }),
    el('div', { class: 'backup-actions' }, twoWays ? [
      el('button', { type: 'button', class: 'btn primary', text: t`让别的设备连过来`, onclick: guard(() => showCode()) }),
      el('button', { type: 'button', class: 'btn primary', text: t`连到另一台`, onclick: guard(() => connectTo()) }),
    ] : [
      el('button', { type: 'button', class: 'btn primary', text: t`添加设备…`, onclick: guard(() => addDevice()) }),
    ]),
    twoWays ? el('p', { class: 'hint', text: t`两台都开着 CicaTavern 时才会同步：手机、平板之间可以直接连，也可以连电脑。` }) : null,
  ])

  const peers = view.peers.map(peer => peerBlock(peer, view))
  frame(t`多端同步`, [
    issuePanel(lastIssue),
    view.trouble ? el('p', { class: 'hint warn', text: view.trouble }) : null,
    el('p', { class: 'muted small', text: t`同一个局域网里的电脑、手机和平板，配对一次以后自动保持一致：角色卡、对话、世界书、预设和设置。对话、卡这些两边都改过时会问你；卡和插件的界面自己存的内容不问，用较新的，换下来的在同步回收站里留 30 天。` }),
    own,
    el('h3', { class: 'sync-h', text: view.peers.length ? t`已配对的设备` : t`还没有配对的设备` }),
    ...peers,
    el('details', { class: 'sync-more', ontoggle: guard(async event => {
      if (event.currentTarget.open) await fillHistory(event.currentTarget.querySelector('.sync-history'))
    }) }, [
      el('summary', { text: t`同步记录和同步回收站` }),
      el('div', { class: 'sync-history' }),
    ]),
    el('p', { class: 'hint', text: t`同步只在局域网里直接进行，不经过任何服务器。手机访问电脑（扫码打开的那种）时，手机上看到的就是电脑上的数据，不需要同步。` }),
  ])
}

const progressText = ({ at, total }) => t`正在同步：第 ${at} 项，共 ${total} 项`

function peerBlock(peer, view) {
  const { api, el, guard, toast } = deps
  const moving = peer.syncing || peer.calling
  const status = moving ? (onPhone && peer.progress ? progressText(peer.progress) : t`正在同步…`) : peer.lastError === 'unpaired' ? t`对方已经取消了配对：删掉这台，再重新配对` : peer.lastError ? t`上次没同步成功：${peer.lastError}` : peer.away ? t`那台没开着，下次一起开着时再同步` : ago(peer.lastSync)
  const now = el('button', { type: 'button', class: 'btn primary small', text: t`立即同步`, disabled: moving, onclick: guard(async () => {
    now.disabled = true
    now.textContent = t`正在同步…`
    try {
      const done = await api(`/api/sync/peers/${peer.id}/now`, { method: 'POST' })
      if (!done.errors?.length && lastIssue?.peer === peer.id) lastIssue = null
      toast(summaryText(done, peer.name), 6000)
    } catch (error) {
      // The other phone is simply not open: its line says so.
      const seen = await api('/api/sync').catch(() => null)
      if (!seen?.peers.find(one => one.id === peer.id)?.away) throw error
    } finally {
      await home()
    }
  }) })
  // Keep the disabled checkbox itself across redraws until its write succeeds or fails.
  const auto = savingAuto.get(peer.id) ?? el('input', { type: 'checkbox', checked: peer.auto, onchange: guard(async () => {
    savingAuto.set(peer.id, auto)
    auto.disabled = true
    try {
      const view = await api(`/api/sync/peers/${peer.id}`, { method: 'PUT', body: { auto: auto.checked } })
      deps.onPeers?.(view)
    } catch (error) {
      auto.checked = !auto.checked
      throw error
    } finally {
      savingAuto.delete(peer.id)
      autoRevision++
      auto.disabled = false
    }
  }) })
  const unpair = el('button', { type: 'button', class: 'btn small subtle', text: t`取消配对`, onclick: guard(async () => {
    if (!confirm(t`取消和「${peer.name}」的配对？两边已有的内容不会删，只是以后不再同步。要再同步得重新配对。`)) return
    const view = await api(`/api/sync/peers/${peer.id}`, { method: 'DELETE' })
    deps.onPeers?.(view)
    await home()
  }) })
  const kinds = peer.include.map(kind => KIND_SHORT()[kind]).filter(Boolean).join(t`、`)
  const problems = peer.lastError ? [] : peer.problems ?? []
  const block = el('section', { class: 'sync-peer', 'data-peer': peer.id }, [
    el('div', { class: 'sync-peer-head' }, [
      el('b', { text: peer.name }),
      el('span', { class: `sync-status${peer.lastError ? ' bad' : ''}`, text: status }),
    ]),
    onPhone && moving && !peer.lastSync ? el('p', { class: 'hint', text: t`第一次同步要传的多，可能要几分钟。两台都别关，也别切到别的应用。` }) : null,
    // What the last sync left out, an automatic one too: nobody saw its toast.
    problems.length ? el('details', { class: 'sync-problems' }, [
      el('summary', { class: 'hint warn', text: t`上次有 ${problems.length} 项没同步成功，下次再试` }),
      ...problems.map(one => el('p', { class: 'hint', text: t`${itemName(one) || one.key}：${one.message}` })),
    ]) : null,
    el('p', { class: 'hint', text: peer.serves
      ? t`同步：${kinds}${peer.cards ? t`（只同步选中的 ${peer.cards.length} 张卡）` : ''}`
      : t`这台设备会自己连过来同步（同步：${kinds}）${peer.waitingThere ? t`。它那边有 ${peer.waitingThere} 处等你在它上面决定` : ''}` }),
    el('div', { class: 'sync-peer-actions' }, [
      peer.serves ? now : null,
      el('button', { type: 'button', class: 'btn small', text: t`同步内容…`, onclick: guard(() => kindsView(peer)) }),
      peer.serves ? el('label', { class: 'sync-auto' }, [auto, el('span', { text: t`自动同步` })]) : null,
      unpair,
    ]),
  ])
  const waiting = decisions(peer)
  if (waiting) block.append(waiting)
  return block
}

function summaryText(done, name) {
  const parts = []
  if (done.pulled) parts.push(t`拿来 ${done.pulled} 项`)
  if (done.pushed) parts.push(t`送去 ${done.pushed} 项`)
  if (done.merged) parts.push(t`合并 ${done.merged} 项`)
  if (done.deleted) parts.push(t`删除 ${done.deleted} 项`)
  const head = parts.length ? t`和「${name}」同步好了：${parts.join(t`，`)}` : t`和「${name}」已经一致`
  const tail = [
    done.conflicts ? t`${done.conflicts} 处两边都改过，等你决定` : '',
    done.held ? t`有 ${done.held} 项要删除，等你确认` : '',
    done.errors?.length ? t`${done.errors.length} 项没同步成功：${itemName(done.errors[0]) || done.errors[0].key}：${done.errors[0].message}` : '',
  ].filter(Boolean)
  return tail.length ? t`${head}。${tail.join(t`；`)}` : head
}

/** What waits for this device's decision: conflicts, deletions held, cards that look the same. */
function decisions(peer) {
  const { api, el, guard, toast } = deps
  const rows = []
  const act = (body, after) => guard(async event => {
    event.currentTarget.disabled = true
    try {
      await api(`/api/sync/peers/${peer.id}/resolve`, { method: 'POST', body })
      if (after) toast(after, 3000)
    } finally {
      await home()
    }
  })

  if (peer.deletes) {
    const { here, there, labels } = peer.deletes
    rows.push(el('div', { class: 'sync-decision warn' }, [
      el('p', { text: [here ? t`「${peer.name}」那边删了 ${here} 项，这边还有` : '', there ? t`这边删了 ${there} 项，「${peer.name}」那边还有` : ''].filter(Boolean).join(t`；`) + t`。一次删这么多，先问一下：` }),
      el('p', { class: 'hint', text: labels.filter(Boolean).join(t`、`) + (labels.length < here + there ? '…' : '') }),
      el('div', { class: 'sync-choice' }, [
        el('button', { type: 'button', class: 'btn small', text: t`也删掉`, onclick: guard(async () => {
          await api(`/api/sync/peers/${peer.id}/deletes`, { method: 'POST', body: { apply: true } })
          toast(t`删掉的东西在同步回收站里，30 天内能恢复`, 5000)
          await home()
        }) }),
        el('button', { type: 'button', class: 'btn small primary', text: t`不删，两边都留着`, onclick: guard(async () => {
          await api(`/api/sync/peers/${peer.id}/deletes`, { method: 'POST', body: { apply: false } })
          await home()
        }) }),
      ]),
    ]))
  }

  for (const same of peer.same) {
    rows.push(el('div', { class: 'sync-decision' }, [
      el('p', { text: t`两边各导入过一次角色卡「${same.name}」，内容一样。当成同一张卡吗？` }),
      el('p', { class: 'hint', text: t`当成一张：这边的对话改挂到同一张卡上，这边多出来的那份删掉（能在同步回收站里找回）。都留着：两边会各有两张。` }),
      el('div', { class: 'sync-choice' }, [
        el('button', { type: 'button', class: 'btn small primary', text: t`当成一张`, onclick: guard(async () => {
          await api(`/api/sync/peers/${peer.id}/same`, { method: 'POST', body: { ...same, link: true } })
          await home()
        }) }),
        el('button', { type: 'button', class: 'btn small', text: t`都留着`, onclick: guard(async () => {
          await api(`/api/sync/peers/${peer.id}/same`, { method: 'POST', body: { ...same, link: false } })
          await home()
        }) }),
      ]),
    ]))
  }

  for (const conflict of peer.conflicts) {
    const mineAt = conflict.mine?.at
    const theirsAt = conflict.theirs?.at
    const newer = (mineAt ?? 0) >= (theirsAt ?? 0) ? 'mine' : 'theirs'
    const sideName = side => (side === 'mine' ? t`这边` : t`「${peer.name}」`)
    let line
    let buttons
    if (conflict.memoryOverflow) {
      line = t`合并后记忆簿会超出 ${conflict.memoryOverflow} 条。两边都没改，精简记忆后再同步，或把两份对话都留下。`
      buttons = [el('button', { type: 'button', class: 'btn small primary', text: t`另存一份`, onclick: act({ key: conflict.key, action: 'copy' }, t`已另存一份`) })]
    } else if (conflict.type === 'deleted-here' || conflict.type === 'deleted-there') {
      const deletedSide = conflict.type === 'deleted-here' ? 'mine' : 'theirs'
      line = conflict.type === 'deleted-here' ? t`这边删了，「${peer.name}」那边改过（${when(theirsAt)}）` : t`「${peer.name}」那边删了，这边改过（${when(mineAt)}）`
      buttons = [
        el('button', { type: 'button', class: 'btn small', text: t`也删掉`, onclick: act({ key: conflict.key, action: 'replace', side: deletedSide }) }),
        el('button', { type: 'button', class: 'btn small primary', text: t`保留改过的`, onclick: act({ key: conflict.key, action: 'replace', side: deletedSide === 'mine' ? 'theirs' : 'mine' }) }),
      ]
    } else {
      line = conflict.type === 'first'
        ? t`两边各有一份，内容不一样。这边 ${when(mineAt)}，「${peer.name}」${when(theirsAt)}`
        : t`两边都改过。这边 ${when(mineAt)}，「${peer.name}」${when(theirsAt)}`
      const other = newer === 'mine' ? 'theirs' : 'mine'
      buttons = [
        el('button', { type: 'button', class: 'btn small primary', text: t`更新替换（用${sideName(newer)}较新的）`, onclick: act({ key: conflict.key, action: 'replace', side: newer }) }),
        conflict.canMerge ? el('button', { type: 'button', class: 'btn small', text: t`合并…`, onclick: guard(() => mergeView(peer, conflict)) }) : null,
        conflict.canCopy ? el('button', { type: 'button', class: 'btn small', text: t`另存一份`, title: t`「${peer.name}」的版本另存成一份新的，名字后面加「（来自 ${peer.name}）」；这边的留在原处`, onclick: act({ key: conflict.key, action: 'copy' }, t`已另存一份`) }) : null,
        el('button', { type: 'button', class: 'btn small subtle', text: t`改用${sideName(other)}的替换`, onclick: act({ key: conflict.key, action: 'replace', side: other }) }),
      ]
    }
    rows.push(el('div', { class: 'sync-decision' }, [
      el('p', {}, [el('b', { text: itemName(conflict) }), ' ', el('span', { class: 'hint', text: line })]),
      el('div', { class: 'sync-choice' }, buttons),
    ]))
  }
  if (!rows.length) return null
  const bulk = peer.conflicts.length > 1 && !peer.conflicts.some(c => c.memoryOverflow) ? el('div', { class: 'sync-choice' }, [
    el('button', { type: 'button', class: 'btn small', text: t`全部用较新的`, onclick: guard(async () => {
      await api(`/api/sync/peers/${peer.id}/resolve-all`, { method: 'POST', body: { how: 'newer' } })
      await home()
    }) }),
    el('button', { type: 'button', class: 'btn small', text: t`全部合并`, title: t`能合并的都合并（两边都改的同一处用较新的），不能合并的用较新的`, onclick: guard(async () => {
      await api(`/api/sync/peers/${peer.id}/resolve-all`, { method: 'POST', body: { how: 'merge' } })
      await home()
    }) }),
  ]) : null
  return el('div', { class: 'sync-waiting' }, [
    el('div', { class: 'sync-peer-head' }, [el('b', { text: t`待你决定（${rows.length}）` }), bulk]),
    ...rows,
  ])
}

/** 合并: the parts both changed, side by side, one pick each; the rest merges by itself. */
async function mergeView(peer, conflict) {
  const { api, el, guard, toast } = deps
  current = 'merge'
  frame(t`合并`, [el('p', { class: 'muted', text: t`正在比较两边…` })], home)
  const detail = await api(`/api/sync/peers/${peer.id}/conflict`, { method: 'POST', body: { key: conflict.key } })
  const picks = {}
  const newer = (detail.mine?.at ?? 0) >= (detail.theirs?.at ?? 0) ? 'mine' : 'theirs'
  const rows = detail.parts.map((part, i) => {
    picks[part.key] = newer
    const choice = (side, text) => {
      const radio = el('input', { type: 'radio', name: `part-${i}`, value: side, checked: newer === side, onchange: () => { picks[part.key] = side } })
      return el('label', { class: 'sync-side' }, [
        el('span', { class: 'sync-side-head' }, [radio, el('b', { text: side === 'mine' ? t`这边` : t`「${peer.name}」` })]),
        el('pre', { class: 'sync-text', text: text === null ? t`（没有）` : text.length > 4000 ? `${text.slice(0, 4000)}…` : text }),
      ])
    }
    return el('div', { class: 'sync-part' }, [
      el('p', { class: 'sync-part-name', text: part.name }),
      el('div', { class: 'sync-sides' }, [choice('mine', part.mine), choice('theirs', part.theirs)]),
    ])
  })
  const go = el('button', { type: 'button', class: 'btn primary', text: t`合并`, onclick: guard(async () => {
    go.disabled = true
    try {
      await api(`/api/sync/peers/${peer.id}/resolve`, { method: 'POST', body: { key: conflict.key, action: 'merge', side: newer, picks } })
      toast(t`已合并，两边都是合并后的样子`, 4000)
      await home()
    } finally {
      go.disabled = false
    }
  }) })
  frame(t`合并${itemName({ ...conflict, label: detail.label || conflict.label })}`, [
    el('p', { class: 'muted small', text: rows.length
      ? t`只有一边改过的地方已经自动合好了。下面 ${rows.length} 处两边都改了，每处选一边：`
      : t`两边改的不是同一处，可以直接合在一起。` }),
    el('div', { class: 'sync-parts' }, rows),
    el('div', { class: 'row between' }, [el('span', { class: 'hint', text: t`合并前的版本会留在同步记录里，能撤销。` }), go]),
  ], home)
}

/** 同步内容: the kinds ticked for a device, and which cards. */
async function kindsView(peer) {
  const { api, el, guard, toast } = deps
  current = 'kinds'
  const names = KIND_TEXT()
  const picked = new Set(peer.include)
  const boxes = new Map()
  const warning = el('p', { class: 'hint warn', text: t`勾上后，「${peer.name}」能用你的 API 额度。只在自己的设备之间勾。` })
  const settle = () => {
    if (picked.has('keys')) picked.add('providers')
    for (const [key, box] of boxes) {
      box.checked = picked.has(key)
      box.disabled = key === 'providers' && picked.has('keys')
    }
    warning.hidden = !picked.has('keys')
  }
  const rows = Object.keys(names).map(key => {
    const box = el('input', { type: 'checkbox', checked: picked.has(key), onchange: () => {
      if (box.checked && key === 'keys' && !confirm(t`同步密钥？「${peer.name}」会拿到你的 API Key，能用你的额度。`)) {
        box.checked = false
        return
      }
      if (box.checked) picked.add(key)
      else picked.delete(key)
      settle()
    } })
    boxes.set(key, box)
    return el('label', { class: 'card-pack-row' }, [box, el('span', { class: 'card-pack-name' }, [el('b', { text: names[key][0] }), el('small', { class: 'hint', text: names[key][1] })])])
  })
  // Which cards: all, or the ticked ones (and their chats).
  const cards = (await deps.cards()).filter(card => card.id !== 'direct')
  const chosen = new Set(peer.cards ?? cards.map(card => card.id))
  const some = el('input', { type: 'checkbox', checked: Array.isArray(peer.cards), onchange: () => { list.hidden = !some.checked } })
  const list = el('div', { class: 'sync-cards', hidden: !Array.isArray(peer.cards) }, cards.map(card => {
    const box = el('input', { type: 'checkbox', checked: chosen.has(card.id), onchange: () => (box.checked ? chosen.add(card.id) : chosen.delete(card.id)) })
    return el('label', { class: 'sync-card' }, [box, el('span', { text: card.name })])
  }))
  const save = el('button', { type: 'button', class: 'btn primary', text: t`保存`, onclick: guard(async () => {
    const updated = await api(`/api/sync/peers/${peer.id}`, { method: 'PUT', body: { include: [...picked], cards: some.checked ? [...chosen] : null } })
    deps.onPeers?.(updated)
    toast(t`已保存，下次同步按新的来`, 3000)
    await home()
  }) })
  frame(t`和「${peer.name}」同步什么`, [
    el('p', { class: 'muted small', text: t`两边各自勾选，两边都勾了的才会同步。` }),
    el('div', { class: 'card-pack-rows' }, rows),
    warning,
    el('label', { class: 'sync-line sync-switch' }, [some, el('span', { class: 'card-pack-name' }, [el('b', { text: t`只同步选中的卡` }), el('small', { class: 'hint', text: t`连同它们的对话。手机空间小时可以只带正在玩的几张` })])]),
    list,
    el('div', { class: 'row between' }, [el('span'), save]),
  ], home)
  settle()
}

/**
 * This device's pairing code on screen, counting down. `lead` says what to do with it, `gone` what to do once it has run
 * out, `again()` gets a new one.
 */
function codePanel(pairing, { lead, gone, addresses, active, again }) {
  const { el, guard } = deps
  const left = el('span', { class: 'hint' })
  let dead = false
  const tick = () => {
    if (dead || !active()) return
    const seconds = Math.max(0, Math.round((new Date(pairing.expiresAt).getTime() - Date.now()) / 1000))
    left.textContent = seconds ? t`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} 后失效` : gone
    if (seconds && current === 'add') codeTimer = setTimeout(tick, 1000)
  }
  tick()
  codeVoid = () => {
    dead = true
    clearTimeout(codeTimer)
    box.replaceChildren(
      el('p', { text: t`有设备输错了配对码，或者配到一半断了。为了安全，这个码已经作废。` }),
      el('button', { type: 'button', class: 'btn primary', text: t`换一个新的配对码`, onclick: guard(() => again()) }),
    )
  }
  const box = el('div', { class: 'sync-code-box' }, [
    el('p', { text: lead }),
    el('p', { class: 'sync-code', text: pairing.code.replace(/(\d{3})(\d{3})/, '$1 $2') }),
    left,
    addresses.length ? el('p', { class: 'hint', text: t`那边找不到这台的话，手动填地址：${addresses.join(t`、`)}` }) : null,
  ])
  return box
}

/** Pair with the device at `address` ("host:port") by the code it shows, then the first sync. `here()`: this page is still the one open. */
async function pairTo(address, pin, { here, showIssue, paired }) {
  const { api, toast } = deps
  const [, h, p] = /^\[?([^\]]+?)\]?:(\d+)$/.exec(address.trim()) ?? []
  if (!h) return showIssue(issue(t`地址要写成 192.168.1.20:8797 这样`, { stage: 'input', reason: 'address' }, performance.now()))
  const made = await api('/api/sync/pair', { method: 'POST', body: { host: h, port: Number(p), code: pin.replace(/\s/g, '') } })
  if (!here()) return
  toast(t`已和「${made.name}」配对，开始第一次同步`, 5000)
  paired()
  const since = performance.now()
  const done = await api(`/api/sync/peers/${made.id}/now`, { method: 'POST' }).catch(() => null)
  if (!here()) return
  if (!done || done.errors?.length) {
    lastIssue = { ...issue(t`已配对，但首次同步没有完成。请在设备列表点「立即同步」，不用重新配对。`, {stage:'first-sync', reason:'incomplete'}, since), peer: made.id }
    toast(lastIssue.message, 8000)
  } else {
    lastIssue = null
    toast(summaryText(done, made.name), 8000)
  }
  if (current === 'home' || current === 'add') await home()
}

/** 让别的设备连过来, on a phone: the pairing code at once. The phone listens as long as this page shows it, and then on if one paired. */
async function showCode() {
  const { api } = deps
  current = 'add'
  clearTimeout(codeTimer)
  const session = ++addSession
  const asked = ++codesAsked
  const active = () => session === addSession && current === 'add' && dialog.open
  const takeBack = () => api('/api/sync/pairing', { method: 'DELETE' }).catch(() => {})
  codeVoid = null
  let pairing
  try {
    pairing = await api('/api/sync/pairing', { method: 'POST' })
  } catch (error) {
    // The list is still what is on screen.
    if (active() && !leaveCode) current = 'home'
    throw error
  }
  // Gone from the page meanwhile; pressed twice, the code is the second one's.
  if (!active()) return asked === codesAsked ? takeBack() : undefined
  leaveCode = takeBack
  const { device } = await api('/api/sync')
  if (!active()) return
  frame(t`让别的设备连过来`, [
    codePanel(pairing, {
      lead: t`在另一台上打开 设置 → 更多 → 多端同步，点「连到另一台」（电脑上是「添加设备…」），输入这个配对码：`,
      gone: t`已失效，返回再点一次「让别的设备连过来」`,
      addresses: device.addresses, active, again: showCode,
    }),
    deps.el('p', { class: 'hint', text: t`两台要连同一个 Wi-Fi，或者一台开热点给另一台连。配好之前别离开这一页。` }),
  ], async () => {
    addSession++
    clearTimeout(codeTimer)
    await takeBack()
    await home()
  })
}

/** 连到另一台, on a phone: looks at once; one found is asked its code, several are chosen from, none opens the address by hand. */
async function connectTo() {
  const { api, el, guard } = deps
  current = 'add'
  clearTimeout(codeTimer)
  codeVoid = null
  leaveCode?.()
  leaveCode = null
  const session = ++addSession
  const here = () => session === addSession && dialog.open
  const active = () => here() && current === 'add'
  let finding = 0
  const status = el('p', { class: 'sync-find', role: 'status' })
  const found = el('div', { class: 'sync-found' })
  const feedback = el('div', { hidden: true })
  const showIssue = problem => {
    if (!active()) return
    feedback.hidden = !problem
    feedback.replaceChildren(...(problem ? [issuePanel(problem)] : []))
  }
  const host = el('input', { type: 'text', placeholder: '192.168.1.20:8797', class: 'sync-address', 'aria-label': t`地址`, oninput: () => { pinRow.hidden = false } })
  // The code is asked right under the device found, or under the address typed in.
  const manual = el('details', { class: 'sync-more', ontoggle: () => (manual.open ? manual.after(pinRow) : manual.before(pinRow)) }, [
    el('summary', { text: t`手动填地址` }),
    el('p', { class: 'hint', text: t`填另一台显示配对码时写着的地址，再填配对码。` }),
    el('div', { class: 'sync-pair-row' }, [host]),
  ])
  const code = el('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 7, placeholder: t`配对码`, class: 'sync-pin', 'aria-label': t`配对码`, onkeydown: event => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    pairButton.click()
  } })
  const choose = one => {
    host.value = `${one.host}:${one.port}`
    pinRow.hidden = false
    status.textContent = one.pairing
      ? t`找到「${one.name}」，输入它显示的 6 位配对码：`
      : t`找到「${one.name}」。在它上面点「让别的设备连过来」（电脑上是「添加设备…」），把显示的 6 位配对码填在这里：`
  }
  const search = el('button', { type: 'button', class: 'btn', text: t`再找一次`, onclick: guard(async () => {
    const since = performance.now()
    const request = ++finding
    showIssue(null)
    found.replaceChildren()
    host.value = ''
    pinRow.hidden = true
    manual.open = false
    search.disabled = true
    status.textContent = t`正在找…`
    try {
      const list = await api('/api/sync/find', { method: 'POST' })
      // Typed in by hand meanwhile: left alone.
      if (!active() || request !== finding) return
      if (host.value) return void (status.textContent = '')
      const fresh = list.filter(one => !one.paired)
      const waiting = fresh.filter(one => one.pairing)
      const offered = waiting.length ? waiting : fresh
      if (offered.length === 1) return choose(offered[0])
      status.textContent = offered.length ? t`找到 ${offered.length} 台，选要连的那台：` : ''
      found.replaceChildren(...offered.map(one => el('div', { class: 'sync-found-row' }, [
        el('span', { class: 'card-pack-name' }, [el('b', { text: one.name }), el('small', { class: 'hint', text: one.host })]),
        el('button', { type: 'button', class: 'btn small primary', text: t`选这台`, onclick: () => {
          choose(one)
          code.focus()
        } }),
      ])))
      if (offered.length) return
      manual.open = true
      pinRow.hidden = false
      const known = list.map(one => t`「${one.name}」`).join(t`、`)
      showIssue(issue(known
        ? t`只找到配对过的${known}。要连别的设备，先在那台上点「让别的设备连过来」（电脑上是「添加设备…」），再找一次。`
        : t`没找到。先在那台上点「让别的设备连过来」（电脑上要勾上「让别的设备连过来同步」），两台连同一个 Wi-Fi，再找一次。还是找不到，就手动填地址。`, { stage: 'discovery', reason: 'no-results' }, since))
    } catch {
      if (!active() || request !== finding) return
      status.textContent = ''
      manual.open = true
      pinRow.hidden = false
      showIssue(issue(t`局域网搜索没有完成，请手动填写那台显示的地址。`, { stage: 'discovery' }, since))
    } finally {
      if (request === finding) search.disabled = false
    }
  }) })
  const pairButton = el('button', { type: 'button', class: 'btn primary', text: t`配对`, onclick: guard(async () => {
    const since = performance.now()
    showIssue(null)
    finding++
    // A search it cuts short.
    if (search.disabled) status.textContent = ''
    pairButton.disabled = true
    search.disabled = true
    try {
      await pairTo(host.value, code.value, { here, showIssue, paired: () => { code.value = '' } })
    } catch (error) {
      if (error.syncFailure?.stage === 'confirm' || error.syncFailure?.reason === 'used') code.value = ''
      showIssue(issue(error.message || t`配对没有完成，请检查同步地址。`, error.syncFailure, since))
    } finally {
      search.disabled = false
      pairButton.disabled = false
    }
  }) })
  const pinRow = el('div', { class: 'sync-pair-row', hidden: true }, [code, pairButton])
  frame(t`连到另一台`, [
    status,
    found,
    pinRow,
    manual,
    feedback,
    el('div', { class: 'backup-actions' }, [search]),
  ], async () => {
    addSession++
    await home()
  })
  search.click()
}

/** 添加设备: this device's pairing code (when others may connect), the devices found, or an address typed in. */
async function addDevice() {
  const { api, el, guard } = deps
  current = 'add'
  clearTimeout(codeTimer)
  let finding = 0
  const session = ++addSession
  const active = () => session === addSession && current === 'add' && dialog.open
  const view = await api('/api/sync')
  if (!active()) return
  let codeBox = null
  codeVoid = null
  if (view.device.serve) {
    const pairing = await api('/api/sync/pairing', { method: 'POST' })
    if (!active()) return
    codeBox = codePanel(pairing, {
      lead: t`在另一台设备上打开 设置 → 更多 → 多端同步，点「添加设备…」（手机上是「连到另一台」），选「${view.device.name}」，输入这个配对码：`,
      gone: t`已失效，返回再点一次「添加设备」`,
      addresses: view.device.addresses, active, again: addDevice,
    })
  }
  const feedback = el('div', { hidden: true })
  const showIssue = problem => {
    if (!active()) return
    feedback.hidden = !problem
    feedback.replaceChildren(...(problem ? [issuePanel(problem)] : []))
  }
  const found = el('div', { class: 'sync-found' })
  const host = el('input', { type: 'text', placeholder: '192.168.1.20:8797', class: 'sync-address', 'aria-label': t`地址` })
  const code = el('input', { type: 'text', inputmode: 'numeric', maxlength: 7, placeholder: t`配对码`, class: 'sync-pin', 'aria-label': t`配对码` })
  // Whether this page has searched the network yet: its button says 再找一次 only then.
  let searched = false
  const search = el('button', { type: 'button', class: 'btn', text: t`在局域网里找`, onclick: guard(async () => {
    const since = performance.now()
    showIssue(null)
    const request = ++finding
    searched = true
    search.disabled = true
    search.textContent = t`正在找…`
    try {
      const list = await api('/api/sync/find', { method: 'POST' })
      if (!active() || request !== finding) return
      if (!list.length) showIssue(issue(t`没找到。两台要连同一个 Wi-Fi，那边开着 CicaTavern 和「让别的设备连过来同步」；路由器隔离了设备时，手动填地址。`, {stage:'discovery', reason:'no-results'}, since))
      found.replaceChildren(...list.map(one => el('div', { class: 'sync-found-row' }, [
        el('span', { class: 'card-pack-name' }, [el('b', { text: one.name }), el('small', { class: 'hint', text: one.paired ? t`已配对` : one.pairing ? t`正在等配对` : t`没在等配对：先在它上面点「添加设备…」（手机上是「让别的设备连过来」）` })]),
        one.paired ? null : el('button', { type: 'button', class: 'btn small primary', text: t`选这台`, onclick: () => {
          host.value = `${one.host}:${one.port}`
          code.focus()
        } }),
      ])))
    } catch {
      if (!active() || request !== finding) return
      found.replaceChildren()
      showIssue(issue(t`局域网搜索没有完成，请手动填写电脑上的同步地址。`, {stage:'discovery'}, since))
    } finally {
      if (request === finding) {
        search.disabled = false
        search.textContent = t`再找一次`
      }
    }
  }) })
  const pairButton = el('button', { type: 'button', class: 'btn primary', text: t`配对`, onclick: guard(async () => {
    const since = performance.now()
    showIssue(null)
    finding++
    pairButton.disabled = true
    search.disabled = true
    try {
      await pairTo(host.value, code.value, { here: () => dialog.open && session === addSession, showIssue, paired: () => { code.value = '' } })
    } catch (error) {
      if (error.syncFailure?.stage === 'confirm' || error.syncFailure?.reason === 'used') code.value = ''
      showIssue(issue(error.message || t`配对没有完成，请检查同步地址。`, error.syncFailure, since))
    } finally {
      search.disabled = false
      // A search it cut short reads as before it began; none at all, as the page opened.
      search.textContent = searched ? t`再找一次` : t`在局域网里找`
      pairButton.disabled = false
    }
  }) })
  frame(t`添加设备`, [
    codeBox,
    el('h3', { class: 'sync-h', text: view.device.serve ? t`或者，连别的设备` : t`连电脑` }),
    el('p', { class: 'hint', text: t`在要连的那台上点「添加设备…」（手机上是「让别的设备连过来」），它会显示配对码。` }),
    el('div', { class: 'backup-actions' }, [search]),
    found,
    el('div', { class: 'sync-pair-row' }, [host, code, pairButton]),
    feedback,
  ], async () => {
    addSession++
    clearTimeout(codeTimer)
    if (view.device.serve) await api('/api/sync/pairing', { method: 'DELETE' }).catch(() => {})
    await home()
  })
}

async function fillHistory(box) {
  const { api, el, guard, toast } = deps
  const [batches, trash] = await Promise.all([api('/api/sync/history'), api('/api/sync/trash')])
  const rows = batches.slice(0, 20).map(batch => {
    const counts = { changed: 0, added: 0, deleted: 0 }
    for (const item of batch.items) counts[item.deleted ? 'deleted' : item.existed ? 'changed' : 'added']++
    const what = batch.what === 'undo' ? t`撤销` : batch.what === 'restore' ? t`恢复` : batch.peer ? t`和「${batch.peer.name}」同步` : t`同步`
    const parts = [counts.added ? t`新增 ${counts.added}` : '', counts.changed ? t`更新 ${counts.changed}` : '', counts.deleted ? t`删除 ${counts.deleted}` : ''].filter(Boolean).join(t`，`)
    return el('div', { class: 'sync-history-row' }, [
      el('span', { class: 'card-pack-name' }, [
        el('b', { text: `${when(batch.at)} ${what}` }),
        el('small', { class: 'hint', text: t`${parts}：${batch.items.slice(0, 4).map(itemName).join(t`、`)}${batch.items.length > 4 ? '…' : ''}` }),
      ]),
      batch.undone ? el('span', { class: 'hint', text: t`已撤销` }) : el('button', { type: 'button', class: 'btn small', text: t`撤销这次`, onclick: guard(async () => {
        if (!confirm(t`把这次同步在这台设备上改的 ${batch.items.length} 项恢复成同步前的样子？恢复后下次同步会带到另一边。`)) return
        const done = await api(`/api/sync/history/${batch.id}/undo`, { method: 'POST' })
        const left = [
          done.busy?.length ? t`正在生成的 ${done.busy.length} 段对话等写完再撤销` : '',
          done.changed?.length ? t`有 ${done.changed.length} 项同步之后又改过或删了，没有动` : '',
        ].filter(Boolean)
        toast(left.length ? t`已撤销。${left.join(t`；`)}` : t`已撤销`, left.length ? 7000 : 4000)
        await fillHistory(box)
      }) }),
    ])
  })
  const bin = trash.map(item => el('div', { class: 'sync-history-row' }, [
    el('span', { class: 'card-pack-name' }, [el('b', { text: itemName(item) }), el('small', { class: 'hint', text: item.replaced ? t`换下来的旧数据 · ${when(item.at)} 两边都改过，留了较新的` : t`${when(item.at)} 同步时删除${item.peer ? t`（「${item.peer.name}」那边删的）` : ''}` })]),
    el('button', { type: 'button', class: 'btn small', text: t`恢复`, onclick: guard(async () => {
      await api('/api/sync/trash/restore', { method: 'POST', body: { batch: item.batch, key: item.key } })
      toast(t`已恢复，下次同步会带到另一边`, 4000)
      await fillHistory(box)
    }) }),
  ]))
  box.replaceChildren(
    el('h4', { text: t`同步记录` }),
    ...(rows.length ? rows : [el('p', { class: 'hint', text: t`还没有同步改过这台设备上的东西。` })]),
    el('h4', { text: t`同步回收站` }),
    el('p', { class: 'hint', text: t`因为同步删掉的，和两边都改过时换下来的，留 30 天。` }),
    ...(bin.length ? bin : [el('p', { class: 'hint', text: t`空的。` })]),
  )
}
