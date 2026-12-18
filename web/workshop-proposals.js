// 共同更新 (plans/19 第五节): on an item's page, 「提交更新…」 for those its 贡献者 names; in 我的发布, the updates handed
// in to my items (a dot while some wait: 看改了什么, 装到本机看看, 采纳并发布, 婉拒) and those I handed in (撤回), and
// each of my items' 接受更新提交 switch. The server does the work (server/workshop/proposals.mjs).
import { t } from '/i18n.js'

// The kinds an update can be handed in for (a mod is made on its card, not handed in so).
export const PROPOSAL_TYPES = ['card', 'preset', 'style', 'worldbook', 'regex', 'palette', 'theme', 'look', 'genre', 'plugin']
// A file picked here goes in one request: past this, it is read in here first and picked from the list.
const MAX_PICKED = 25 * 1024 * 1024

/** Why I may not hand in an update (proposal-rules' `why`), said as what to do. */
export function ruleWords(why) {
  return ({
    'not-listed': t`这个作品还没在官方工坊上架，不能提交更新。`,
    own: t`这是你自己的作品：别人提交的更新在「我的发布」里处理。`,
    closed: t`作者关掉了这个作品的更新提交。`,
    handle: t`先在「我的发布」里设定作者短名，才能提交更新。`,
    banned: t`这个工坊账号被禁止提交。`,
    unknown: t`作者还没为现在这一版登记贡献者：等作者发布下一版之后才能提交。`,
    'not-credited': t`只有作者在「贡献者」里写了你的工坊短名，你才能提交更新。`,
    limit: t`你已经有 2 份提交在等作者处理：等作者处理，或者撤回一份再交。`,
  })[why] ?? t`现在不能提交更新。`
}

export const STATUS_WORDS = () => ({ waiting: t`等作者处理`, adopted: t`已采纳`, declined: t`已婉拒`, stale: t`已过时`, withdrawn: t`已撤回` })

/** The version after this one: its last number one more (1.2.9 → 1.2.10); anything else, nothing to suggest. */
export function nextVersion(version) {
  const parts = String(version ?? '').split('.')
  if (!parts.length || !parts.every(part => /^\d+$/.test(part))) return ''
  parts[parts.length - 1] = String(Number(parts.at(-1)) + 1)
  return parts.join('.')
}

const day = at => String(at ?? '').slice(0, 10)
const base64Of = async file => {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

/**
 * @param askLogin - (then) → the login over the window, `then` once in.
 * @param openPublish - ({ type, localId, adopt }) → the publish page, filled in from an adopted update.
 * @param localLists - ({ all }) → { [type]: [{ id, name }] }: the things here (all: those from the workshop too).
 * @param setDot - (kind, count): the 我的发布 tab's mark and the workshop button's dot.
 * @param onReplaced - (type, localId): a thing here was put over (an open editor of it shut, its picture read again).
 * @param onInstalled - (types) → once the lists that show them are read again (as 选文件更新 does: workshop.js).
 */
export function initProposals({ api, el, toast, guard, askLogin = () => {}, openPublish = () => {}, localLists = async () => ({}), setDot = () => {}, goMine = () => {}, onReplaced = () => {}, onInstalled = async () => {} }) {
  /** The waiting ones on my items: the dot (read when the window opens and after each change here). */
  async function readCount() {
    const answer = await api('/api/workshop/proposals').catch(() => null)
    const waiting = (answer?.received ?? []).filter(one => one.status === 'waiting').length
    setDot('proposals', waiting)
    return answer
  }

  /** An item's 「共同更新」 block: shown on a reviewed item whose 贡献者 name someone by 工坊短名. */
  function detailBlock(item, { loggedIn }) {
    if (!item.badge?.reviewed || !PROPOSAL_TYPES.includes(item.type) || !item.credits?.some(one => one.handle)) return null
    const body = el('div', { class: 'ws-proposal-rule' }, [el('p', { class: 'muted', text: t`正在读取…` })])
    const block = el('section', { class: 'ws-block ws-proposal-block' }, [el('h3', { text: t`共同更新` }), body])
    if (!loggedIn) {
      body.replaceChildren(
        el('p', { class: 'muted', text: t`作者在「贡献者」里写了你的工坊短名的话，你可以给它提交新版本，作者看过、用自己的钥匙发布后才上架。` }),
        el('button', { type: 'button', class: 'btn small', text: t`登录后提交更新`, onclick: () => askLogin() }),
      )
      return block
    }
    api(`/api/workshop/items/${encodeURIComponent(item.id)}/proposal-rules`).then(rules => {
      if (!rules.loggedIn) return body.replaceChildren(el('p', { class: 'muted', text: t`先登录工坊账号。` }))
      if (rules.allowed) {
        body.replaceChildren(
          el('p', { class: 'muted', text: t`你在这个作品的贡献者里。改好的新版本交给作者，作者看过、用自己的钥匙发布后才上架。` }),
          el('button', { type: 'button', class: 'btn small', text: t`提交更新…`, onclick: guard(() => openSubmit(item, rules)) }),
        )
      } else if (rules.why === 'own') {
        body.replaceChildren(el('p', { class: 'muted', text: ruleWords('own') }), el('button', { type: 'button', class: 'btn small ghost', text: t`去「我的发布」`, onclick: () => goMine() }))
      } else body.replaceChildren(el('p', { class: 'muted ws-proposal-why', text: ruleWords(rules.why) }))
    }, error => body.replaceChildren(el('p', { class: 'muted', text: error.message })))
    return block
  }

  /** 提交更新: a thing here of the same kind, or a file; the new version and what changed; the 成人投稿说明 for 18+. */
  async function openSubmit(item, rules) {
    const lists = await localLists({ all: true }).catch(() => ({}))
    const mine = lists[item.type] ?? []
    const box = el('dialog', { class: 'dialog ws-choice ws-proposal-submit' })
    const close = () => {
      box.close()
      box.remove()
    }
    box.addEventListener('cancel', event => {
      event.preventDefault()
      close()
    })
    let picked = null
    const fromHere = el('select', { 'aria-label': t`本机的作品` }, [
      el('option', { value: '', text: mine.length ? t`选一个本机的…` : t`本机没有这一类作品` }),
      ...mine.map(one => el('option', { value: one.id, text: one.name || one.id })),
    ])
    const fileLine = el('span', { class: 'muted small' })
    const filePick = el('input', {
      type: 'file', accept: item.type === 'card' ? '.png,.cicapack' : '.json',
      onchange: () => {
        picked = filePick.files?.[0] ?? null
        if (picked && picked.size > MAX_PICKED) {
          picked = null
          filePick.value = ''
          toast(t`文件太大：先导入到本机，再从上面的列表里选`)
        }
        fileLine.textContent = picked ? picked.name : ''
        if (picked) fromHere.value = ''
      },
    })
    fromHere.addEventListener('change', () => {
      if (fromHere.value) {
        picked = null
        filePick.value = ''
        fileLine.textContent = ''
      }
    })
    const version = el('input', { type: 'text', maxlength: 64, value: nextVersion(rules.version), 'aria-label': t`新版本号` })
    const note = el('textarea', { rows: 3, maxlength: 600, placeholder: t`改了什么（会给作者看，采纳时预填到发布页）` })
    const pledge = rules.rating === '18' ? el('input', { type: 'checkbox' }) : null
    const result = el('p', { class: 'ws-note', hidden: true })
    const send = el('button', {
      type: 'button', class: 'btn primary', text: t`提交给作者`, onclick: guard(async () => {
        if (!fromHere.value && !picked) return toast(t`选一个本机的作品或者一个文件`)
        if (!note.value.trim()) return toast(t`写一下「改了什么」`)
        if (pledge && !pledge.checked) return toast(t`成人区的作品要先看完并勾选成人投稿说明`)
        send.disabled = true
        result.hidden = false
        result.className = 'ws-note'
        result.textContent = t`正在上传…`
        try {
          await api('/api/workshop/proposals', { method: 'POST', body: {
            itemId: item.id, version: version.value.trim(), note: note.value.trim(),
            ...(fromHere.value ? { localId: fromHere.value } : { file: { name: picked.name, data: await base64Of(picked) } }),
            ...(pledge ? { pledge: rules.adultPledge } : {}),
          } })
          close()
          toast(t`已提交给作者：作者处理后会收到通知`)
        } catch (error) {
          result.className = 'ws-note bad'
          result.textContent = error.message
          send.disabled = false
        }
      }),
    })
    box.append(...[
      el('h2', { text: t`给「${item.name}」提交更新` }),
      el('p', { class: 'muted small', text: t`现在上架的是 ${rules.version}。你的版本交给作者，作者看过、用自己的钥匙签名发布，审核通过后才上架；采纳了你会出现在贡献者里。` }),
      el('label', { class: 'ws-field' }, [el('span', { text: t`本机的作品` }), fromHere]),
      el('label', { class: 'ws-field' }, [el('span', { text: t`或者选一个文件` }), filePick, fileLine]),
      el('label', { class: 'ws-field' }, [el('span', { text: t`新版本号（要比 ${rules.version} 大）` }), version]),
      el('label', { class: 'ws-field' }, [el('span', { text: t`改了什么` }), note]),
      pledge ? el('label', { class: 'check-row' }, [pledge, el('span', { text: t`我看过并遵守成人投稿说明（这是成人区的作品）` })]) : null,
      result,
      el('div', { class: 'ws-choice-list' }, [send, el('button', { type: 'button', class: 'btn', text: t`取消`, onclick: close })]),
    ].filter(Boolean))
    document.body.append(box)
    box.showModal()
  }

  /** 看改了什么: the update against the version up now, section by section (a 文件包: its files too). */
  async function openDiff(one) {
    const box = el('dialog', { class: 'dialog ws-choice ws-diff-dialog' })
    const close = () => {
      box.close()
      box.remove()
    }
    box.addEventListener('cancel', event => {
      event.preventDefault()
      close()
    })
    const body = el('div', { class: 'ws-diff' }, [el('p', { class: 'muted', text: t`正在下载和对照…` })])
    box.append(
      el('h2', { text: t`@${one.by?.handle ?? '?'} 的 ${one.version} 改了什么` }),
      el('p', { class: 'muted small', text: t`来自 @${one.by?.handle ?? '?'} 的提交（未审核），对照的是现在上架的版本。` }),
      body,
      el('div', { class: 'ws-choice-list' }, [el('button', { type: 'button', class: 'btn', text: t`关闭`, onclick: close })]),
    )
    document.body.append(box)
    box.showModal()
    try {
      const diff = await api(`/api/workshop/proposals/${encodeURIComponent(one.id)}/diff`)
      const parts = [el('p', { class: 'muted small', text: t`对照：现在上架的 ${diff.against} → 提交的 ${one.version}` })]
      if (diff.note) parts.push(el('p', { class: 'ws-note', text: diff.note }))
      if (diff.same) parts.push(el('p', { text: t`和现在上架的版本内容一样。` }))
      // The card's picture, apart from its text (which the sections compare).
      if (diff.picture) parts.push(el('p', { class: 'ws-note ws-diff-picture', text: t`卡的图片换了。` }))
      if (diff.files) {
        const line = (label, names) => (names.length ? el('li', { text: `${label}${names.slice(0, 50).join(t`、`)}${names.length > 50 ? ` ${t`等 ${names.length} 个`}` : ''}` }) : null)
        parts.push(el('section', { class: 'ws-diff-files' }, [el('h3', { text: t`包里的文件` }), el('ul', {}, [line(t`新增：`, diff.files.added), line(t`删除：`, diff.files.removed), line(t`改动：`, diff.files.changed)])]))
      }
      for (const section of diff.sections ?? []) {
        parts.push(el('section', { class: 'ws-diff-section' }, [
          el('h3', { text: t`${section.label}（+${section.added} −${section.removed}）` }),
          section.tooLong ? el('p', { class: 'muted', text: t`太长了，不能逐行对照：装到本机看看` }) : el('pre', { class: 'ws-diff-rows' }, section.rows.map(row => (row.kind === 'gap'
            ? el('span', { class: 'gap', text: `${t`…（${row.lines} 行没变）`}\n` })
            : el('span', { class: row.kind, text: `${row.kind === 'add' ? '+ ' : row.kind === 'del' ? '- ' : '  '}${row.text}\n` })))),
          section.clipped ? el('p', { class: 'muted small', text: t`还有 ${section.clipped} 行没显示` }) : null,
        ]))
      }
      body.replaceChildren(...parts)
    } catch (error) {
      body.replaceChildren(el('p', { class: 'ws-note bad', text: error.message }))
    }
  }

  /** 装到本机看看: asked first (it is someone else's and unreviewed), put in beside the author's own. */
  function askTry(one) {
    return new Promise(resolve => {
      const box = el('dialog', { class: 'dialog ws-choice' })
      const done = value => {
        box.close()
        box.remove()
        resolve(value)
      }
      box.addEventListener('cancel', event => {
        event.preventDefault()
        done(false)
      })
      box.append(
        el('h2', { text: t`装来自 @${one.by?.handle ?? '?'} 的提交（未审核）？` }),
        el('ul', {}, [
          el('li', { text: t`装的是 @${one.by?.handle ?? '?'} 交的文件，不是你自己的作品；你本机的那份不会被改动。` }),
          el('li', { text: t`它没经过审核：卡的脚本第一次运行前会问你是否信任，插件装上后是关着的，看过代码再打开。` }),
          el('li', { text: t`装好后名字或分组里写着「来自 @${one.by?.handle ?? '?'} 的提交（未审核）」，看完可以删掉。` }),
        ]),
        el('div', { class: 'ws-choice-list' }, [
          el('button', { type: 'button', class: 'btn', text: t`装到本机`, onclick: () => done(true) }),
          el('button', { type: 'button', class: 'btn primary', text: t`取消`, onclick: () => done(false) }),
        ]),
      )
      document.body.append(box)
      box.showModal()
    })
  }

  /** 采纳并发布: asked first (my thing here becomes the update; what it was is kept), then the publish page, filled in. */
  function askAdopt(one) {
    return new Promise(resolve => {
      const box = el('dialog', { class: 'dialog ws-choice' })
      const done = value => {
        box.close()
        box.remove()
        resolve(value)
      }
      box.addEventListener('cancel', event => {
        event.preventDefault()
        done(false)
      })
      box.append(
        el('h2', { text: t`采纳 @${one.by?.handle ?? '?'} 的 ${one.version}？` }),
        el('ul', {}, [
          el('li', { text: one.here ? t`本机的「${one.here.name}」会换成提交的版本，换之前的那份留一个备份。` : t`本机没有这个作品：会把提交的版本装进来，接上这个作品的发布记录。` }),
          el('li', { text: t`然后打开发布页：版本号、「改了什么」和贡献者都填好了，可以改。用你自己的钥匙签名发布，审核通过后上架。` }),
          one.type === 'plugin' || one.files?.some(file => /plugin/.test(file.name)) ? el('li', { text: t`插件换上后先关着：代码是别人写的，看过再打开。` }) : null,
        ]),
        el('div', { class: 'ws-choice-list' }, [
          el('button', { type: 'button', class: 'btn', text: t`换上并去发布`, onclick: () => done(true) }),
          el('button', { type: 'button', class: 'btn primary', text: t`取消`, onclick: () => done(false) }),
        ]),
      )
      document.body.append(box)
      box.showModal()
    })
  }

  /** 婉拒: a reason (may be empty), sent to who handed it in. */
  function askDecline(one) {
    return new Promise(resolve => {
      const box = el('dialog', { class: 'dialog ws-choice' })
      const reason = el('textarea', { rows: 2, maxlength: 300, placeholder: t`说一句为什么（可以不写，会告诉提交的人）` })
      const done = value => {
        box.close()
        box.remove()
        resolve(value)
      }
      box.addEventListener('cancel', event => {
        event.preventDefault()
        done(null)
      })
      box.append(
        el('h2', { text: t`婉拒 @${one.by?.handle ?? '?'} 的 ${one.version}？` }),
        reason,
        el('div', { class: 'ws-choice-list' }, [
          el('button', { type: 'button', class: 'btn', text: t`婉拒`, onclick: () => done(reason.value.trim()) }),
          el('button', { type: 'button', class: 'btn primary', text: t`取消`, onclick: () => done(null) }),
        ]),
      )
      document.body.append(box)
      box.showModal()
    })
  }

  /**
   * 我的发布's 「更新提交」: those on my items (waiting first, each with its dot), those I handed in, and the switch of
   * each of my items (`items`: [{ itemId, name }] published from here or the account).
   */
  async function minePanel({ items = [], redraw = () => {} } = {}) {
    const answer = await readCount()
    if (!answer?.loggedIn) return null
    const status = STATUS_WORDS()
    const again = async () => redraw()
    const nameOf = id => items.find(one => one.itemId === id)?.name || id
    const waitingFirst = list => [...list].sort((a, b) => (a.status === 'waiting') === (b.status === 'waiting') ? 0 : a.status === 'waiting' ? -1 : 1)
    const received = waitingFirst(answer.received ?? [])
    const row = (one, actions) => el('li', { class: `ws-proposal${one.status === 'waiting' ? ' waiting' : ''}`, 'data-proposal': one.id }, [
      el('div', { class: 'ws-proposal-head' }, [
        one.status === 'waiting' && actions === 'author' ? el('span', { class: 'ws-proposal-dot', title: t`等你处理`, 'aria-label': t`等你处理` }) : null,
        el('strong', { text: nameOf(one.itemId) }),
        el('span', { class: 'muted small', text: actions === 'author'
          ? t`@${one.by?.handle ?? '?'} 提交的 ${one.version}（在 ${one.baseVersion} 上改的）· ${day(one.at)} · ${status[one.status] ?? one.status}`
          : t`${one.version}（在 ${one.baseVersion} 上改的）· ${day(one.at)} · ${status[one.status] ?? one.status}` }),
      ]),
      el('p', { class: 'ws-proposal-note', text: one.note }),
      one.status === 'waiting' && one.current && one.current !== one.baseVersion ? el('p', { class: 'ws-note', text: t`作品已经有 ${one.current} 了：这份会过时，要在新版上重做。` }) : null,
      one.status === 'declined' && one.reason ? el('p', { class: 'muted small', text: t`理由：${one.reason}` }) : null,
      one.status === 'waiting' ? el('div', { class: 'ws-proposal-actions' }, actions === 'author' ? [
        el('button', { type: 'button', class: 'btn small', text: t`看改了什么`, onclick: guard(() => openDiff(one)) }),
        el('button', { type: 'button', class: 'btn small', text: t`装到本机看看`, onclick: guard(async () => {
          if (!(await askTry(one))) return
          const put = await api(`/api/workshop/proposals/${encodeURIComponent(one.id)}/try`, { method: 'POST' })
          await onInstalled([put.type ?? one.type])
          toast(t`装好了：「${put.label}」`)
        }) }),
        el('button', { type: 'button', class: 'btn small primary', text: t`采纳并发布…`, onclick: guard(async () => {
          if (!(await askAdopt(one))) return
          const made = await api(`/api/workshop/proposals/${encodeURIComponent(one.id)}/adopt`, { method: 'POST' })
          // What shows the thing here read again before its publish page opens, as after 选文件更新.
          if (made.backup) onReplaced(made.type, made.localId)
          await onInstalled([made.type])
          if (made.backup) toast(t`已换成提交的版本，旧的备份在：${made.backup}`)
          openPublish({ type: made.type, localId: made.localId, adopt: made.adopt })
        }) }),
        el('button', { type: 'button', class: 'btn small ghost', text: t`婉拒…`, onclick: guard(async () => {
          const reason = await askDecline(one)
          if (reason === null) return
          await api(`/api/workshop/proposals/${encodeURIComponent(one.id)}/decline`, { method: 'POST', body: { reason } })
          toast(t`已婉拒，提交的人会收到通知`)
          await again()
        }) }),
      ] : [
        el('button', { type: 'button', class: 'btn small ghost', text: t`撤回`, onclick: guard(async () => {
          await api(`/api/workshop/proposals/${encodeURIComponent(one.id)}`, { method: 'DELETE' })
          toast(t`已撤回`)
          await again()
        }) }),
      ]) : null,
    ])
    const closed = new Set(answer.closed ?? [])
    const switches = items.map(one => el('label', { class: 'check-row' }, [
      el('input', { type: 'checkbox', checked: !closed.has(one.itemId), onchange: guard(async event => {
        const open = event.target.checked
        try {
          await api(`/api/workshop/items/${encodeURIComponent(one.itemId)}/proposals`, { method: 'PUT', body: { open } })
          toast(open ? t`「${one.name || one.itemId}」接受更新提交` : t`「${one.name || one.itemId}」不再接受更新提交（在等的照旧）`)
        } catch (error) {
          event.target.checked = !open
          throw error
        }
      }) }),
      el('span', { text: one.name || one.itemId }),
    ]))
    const waiting = received.filter(one => one.status === 'waiting').length
    return el('section', { class: 'ws-block ws-proposals' }, [
      el('h3', { text: waiting ? t`更新提交（${waiting} 份等你处理）` : t`更新提交` }),
      el('p', { class: 'muted small', text: t`作品「贡献者」里写了工坊短名的人可以给它提交新版本。你看过、用自己的钥匙发布才算数；提交的文件没审核过，装到本机看时按别人的东西对待。` }),
      received.length ? el('ul', { class: 'ws-proposal-list' }, received.map(one => row(one, 'author'))) : el('p', { class: 'muted', text: t`还没有人给你的作品提交更新。` }),
      answer.sent?.length ? el('h4', { text: t`我交的` }) : null,
      answer.sent?.length ? el('ul', { class: 'ws-proposal-list' }, answer.sent.map(one => row(one, 'sender'))) : null,
      switches.length ? el('details', { class: 'ws-proposal-switches' }, [el('summary', { text: t`哪些作品接受更新提交` }), ...switches]) : null,
    ])
  }

  return { readCount, detailBlock, openSubmit, openDiff, minePanel }
}
