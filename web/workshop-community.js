// @ts-check
// 工坊的评论和社区 (plans/19 第十三节, M5): the comments under an item, author pages and 关注, the 管理 tab for
// moderators, polls from the source's notices, and 把这次错误发给作者. Everything goes through the app's server to the
// workshop backend (server/workshop/backend.mjs); reading needs no login, writing does.
import { locale, t } from '/i18n.js'
import { initBadges, isBadge } from '/workshop-badges.js'

const MAX_COMMENT = 1000
const FOLLOWS_KEY = 'cicatavern.workshop.follows'
const SEEN_KEY = 'cicatavern.workshop.followSeen'
// 评论区排序 (plans/19 第十节): 有用 (the default) or 最新, remembered on this device as the list's filters are.
const COMMENT_SORT_KEY = 'cicatavern.workshop.commentSort'
export const commentSortOf = (storage = globalThis.localStorage) => {
  try {
    return storage.getItem(COMMENT_SORT_KEY) === 'new' ? 'new' : 'useful'
  } catch {
    return 'useful'
  }
}

/**
 * Someone's 头像 (plans/19 第十三节 4): their picture, through this app's server only (/api/workshop/avatar/<sha256>: the
 * page never loads one from the backend), else (none, or it does not load) the first character of their name.
 * `size`: 'small' (comments, lists), 'mid' (an item's author line), or the profile's own.
 */
const AVATAR_SHA = /^[a-f0-9]{64}$/
/** Where a reported 头像 is shown to an admin (this app's server), or null for a name that is not one (L-c on b730d1a). */
export function reviewAvatarSrc(sha) {
  return typeof sha === 'string' && AVATAR_SHA.test(sha) ? `/api/workshop/moderation/avatars/${sha}` : null
}
export function avatarEl(el, who, { size = '', letter = null } = {}) {
  const text = String(letter ?? (who?.name || who?.handle || '?')).trim().slice(0, 1).toUpperCase() || '?'
  const box = el('span', { class: `ws-avatar${size ? ` ${size}` : ''}`, 'aria-hidden': 'true', text })
  if (typeof who?.avatar === 'string' && AVATAR_SHA.test(who.avatar)) {
    const img = el('img', { src: `/api/workshop/avatar/${who.avatar}`, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' })
    img.addEventListener('error', () => {
      img.remove()
      box.textContent = text
    })
    box.textContent = ''
    box.append(img)
  }
  return box
}

/**
 * An achievement's line on an author's page (plans/19 第十三节 5): its item named only when the backend gives one (an item
 * of the 成人源, 深渊区 too, never: 「一个条目」), and opened only when this app lists it now (`shown`: id → item).
 */
export function achievementItem(achievement, shown) {
  if (achievement.itemHidden) return { text: t`一个条目`, id: null }
  if (!achievement.item) return null
  return { text: achievement.item.name || achievement.item.id, id: shown.has(achievement.item.id) ? achievement.item.id : null }
}

/** A time as the interface's language writes it (2026/12/6 06:34 in Chinese), not the system's (the player's ask, 2026-12-06). */
export const when = (iso, lang = locale) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(lang, { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
}
/**
 * Who someone is, as comments, author pages, an item's author line and 我的发布 show it: the nickname they chose, else
 * their handle (the backend says no name until one is chosen: it once said 「新作者」 for everyone, 2026-12-06), else none.
 */
export const authorName = (name, handle) => (String(name ?? '').trim() || (handle ? `@${handle}` : t`未起名的用户`))
const readJson = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '') ?? fallback
  } catch {
    return fallback
  }
}

/** Whether a logged-in person must name themselves before a comment goes: no nickname and no handle. */
export const needsName = account => Boolean(account?.loggedIn && !String(account.identity?.name ?? '').trim() && !account.identity?.handle)

/**
 * Before a comment goes (ensureName): who they are now, from the backend (the identity kept at login may be older: the
 * review of 2026-12-06), and with neither a nickname nor a handle, a nickname asked for and saved first; closed, nothing
 * goes and it says why. `cached()` → the identity kept here, when the backend cannot be asked. → whether it may go.
 */
export async function nameFirst({ api, cached, askName, toast }) {
  const live = await api('/api/workshop/me').catch(() => null)
  const who = live?.identity ? { loggedIn: true, identity: live.identity } : await cached()
  if (!needsName(who)) return true
  const name = await askName()
  if (!name) {
    toast(t`评论没有发出去：先起个昵称，别人才知道是谁说的。`, 5000)
    return false
  }
  await api('/api/workshop/me', { method: 'PUT', body: { name } })
  return true
}

/** The 评论规则 (第十三节 4), shown beside the box where a comment is written. */
export const RULES = () => [
  t`不人身攻击，不骂人。`,
  t`剧透要先提示。`,
  t`不发广告、收款码和站外引流。`,
  t`不讨论怎么绕过分级。`,
  t`条目的问题先看作者置顶的那条。`,
  t`头像会显示在所有地方，包括全年龄的页面：不用露骨的图。三个人举报的头像会先换回默认，交给管理员看。`,
  t`违反的评论会被折叠或删除，严重的会被禁言。`,
]

/**
 * @param go - (view) opens a view of the workshop window; render - draws the current one again.
 * @param tile - (item) the workshop's grid tile.
 */
/**
 * @param requireLogin - (action) → the action now when logged in, else the login over the page and then it (workshop.js).
 */
export function initCommunity({ api, el, toast, guard, go, render, tile, requireLogin = async action => action(), emptyState = /** @type {(options: { icon?: string, title: string, text?: string, actions?: Node[] }) => HTMLElement} */ (({ title, text }) => el('p', { class: 'ws-empty', text: [title, text].filter(Boolean).join(' ') })), onFollowSeen = () => {}, onComments = /** @type {(itemId: string) => void} */ (() => {}), editBadges = () => {} }) {
  const medals = initBadges({ el, toast, guard })
  let account = null
  // Authors' profiles, read once (forget clears them).
  const profiles = new Map()

  /** Who I am here (from the login kept on this device, no connection): { loggedIn, identity: { handle, role, … } }. */
  async function me() {
    if (!account) account = await api('/api/workshop/account').catch(() => ({ loggedIn: false, identity: null }))
    return account
  }
  // Who I am read again; the authors' pictures stay (forgetProfiles drops one, or all when the window opens).
  const forget = () => {
    account = null
  }
  const forgetProfiles = handle => {
    if (!handle) newsShown.clear()
    if (handle) profiles.delete(handle)
    else profiles.clear()
  }

  /** The nickname asked for in a small window: → it, or '' when the window is closed. */
  function askName() {
    return new Promise(resolve => {
      const input = el('input', { type: 'text', maxlength: 30, placeholder: t`比如：雨夜写卡人`, 'aria-label': t`昵称` })
      const box = el('dialog', { class: 'dialog ws-choice ws-ask-name' })
      let answer = ''
      const done = () => {
        answer = input.value.trim()
        if (!answer) return toast(t`先填一个昵称`)
        box.close()
      }
      input.addEventListener('keydown', event => {
        if (event.key === 'Enter') done()
      })
      box.append(
        el('h2', { text: t`先起个昵称` }),
        el('p', { class: 'hint', text: t`你还没有昵称，也没有作者短名。起个昵称，评论上才知道是谁说的（30 天内只能改一次）。` }),
        input,
        el('div', { class: 'row ws-actions' }, [
          el('button', { type: 'button', class: 'btn ghost', text: t`取消`, onclick: () => box.close() }),
          el('button', { type: 'button', class: 'btn primary', text: t`起好了，发表`, onclick: done }),
        ]),
      )
      box.addEventListener('close', () => {
        box.remove()
        resolve(answer)
      })
      document.body.append(box)
      box.showModal()
      input.focus()
    })
  }

  /**
   * Before a comment goes: someone with neither a nickname nor a handle names themselves first (the player's ask,
   * 2026-12-06), or it does not go and says why. → whether it may go.
   */
  async function ensureName() {
    forget()
    const go = await nameFirst({ api, cached: me, askName, toast })
    forget()
    return go
  }

  function rulesDialog() {
    const box = el('dialog', { class: 'dialog ws-choice' })
    box.append(el('h2', { text: t`评论规则` }), el('ul', {}, RULES().map(line => el('li', { text: line }))), el('div', { class: 'row ws-actions' }, [el('button', { type: 'button', class: 'btn primary', text: t`知道了`, onclick: () => box.close() })]))
    box.addEventListener('close', () => box.remove())
    document.body.append(box)
    box.showModal()
  }

  // ─── comments ─────────────────────────────────────────────────────────

  /** The comment section of an item's 详情, filled in once it has loaded (the rest of the page does not wait). */
  function commentsBlock(item) {
    const box = el('div', { class: 'ws-block ws-comments' }, [el('h3', { text: t`评论` }), el('p', { class: 'muted small', text: t`正在读评论…` })])
    if (!item.badge.reviewed) {
      box.replaceChildren(el('h3', { text: t`评论` }), el('p', { class: 'muted small', text: t`第三方源的条目没有评论区。` }))
      return box
    }
    const state = { replyTo: null, editing: null, sort: commentSortOf() }
    const draw = async () => {
      let data
      let who
      try {
        ;[data, who] = await Promise.all([api(`/api/workshop/items/${encodeURIComponent(item.id)}/comments${state.sort === 'new' ? '?sort=new' : ''}`), me()])
      } catch {
        box.replaceChildren(el('h3', { text: t`评论` }), el('p', { class: 'muted', text: t`评论暂时看不了。安装和更新不受影响。` }))
        return
      }
      if (data.adult || data.abyss) {
        box.replaceChildren(el('h3', { text: t`评论` }), el('p', { class: 'muted small', text: data.abyss ? t`在「源」里开启深渊区后才能看这里的评论。` : t`打开成人内容后才能看这里的评论。` }))
        return
      }
      const myHandle = who.identity?.handle ?? null
      const moderating = ['moderator', 'owner'].includes(who.identity?.role)
      const authorHere = myHandle && myHandle === item.author.handle
      const act = fn => guard(async () => {
        await fn()
        await draw()
      })
      // The same, logged in first when not (用户 2026-12-06): the login, then the action, then the comments read again.
      const withLogin = fn => guard(() => requireLogin(async () => {
        await fn()
        forget()
        await draw()
      }))
      const composer = (replyTo = null, start = '', onSend) => {
        const text = el('textarea', { rows: replyTo ? 2 : 3, maxlength: MAX_COMMENT, placeholder: replyTo ? t`回复…` : t`说点什么（纯文本，最多 1000 字）` })
        text.value = start
        const left = el('span', { class: 'hint', text: `${start.length}/${MAX_COMMENT}` })
        text.addEventListener('input', () => {
          left.textContent = `${text.value.length}/${MAX_COMMENT}`
        })
        return el('div', { class: 'ws-composer' }, [
          text,
          el('div', { class: 'row' }, [
            left,
            el('button', { type: 'button', class: 'btn small ghost', text: t`评论规则`, onclick: rulesDialog }),
            replyTo || start ? el('button', { type: 'button', class: 'btn small ghost', text: t`取消`, onclick: () => { state.replyTo = null; state.editing = null; draw() } }) : null,
            el('button', {
              type: 'button', class: 'btn small primary', text: start ? t`保存` : replyTo ? t`回复` : t`发表`, onclick: guard(async () => {
                if (!text.value.trim()) return toast(t`写点内容再发`)
                // Not logged in: the login first, then it goes (用户 2026-12-06).
                await requireLogin(async () => {
                  if (!(await ensureName())) return
                  await onSend(text.value)
                  state.replyTo = null
                  state.editing = null
                  forget()
                  await draw()
                })
              }),
            }),
          ]),
        ])
      }
      const one = (comment, top) => {
        const name = comment.author ? authorName(comment.author.name, comment.author.handle) : t`已注销的用户`
        const mark = comment.author?.mark === 'author' ? t`作者` : comment.author?.mark === 'moderator' ? t`管理员` : null
        const body = comment.state === 'hidden'
          ? el('p', { class: 'muted ws-comment-text', text: t`一条评论被作者隐藏` })
          : comment.state === 'deleted'
            ? el('p', { class: 'muted ws-comment-text', text: t`这条评论已删除` })
            : comment.state === 'folded'
              ? el('details', { class: 'ws-comment-text' }, [el('summary', { class: 'muted', text: t`这条评论被多人举报，已折叠` }), el('p', { text: comment.text })])
              : state.editing === comment.id
                ? composer(null, comment.text, text => api(`/api/workshop/comments/${encodeURIComponent(comment.id)}`, { method: 'PUT', body: { text } }))
                : el('p', { class: 'ws-comment-text', text: comment.text })
        const live = comment.state === 'shown' || comment.state === 'folded'
        const actions = [
          live && !comment.mine ? el('button', { type: 'button', class: `btn small ghost${comment.myUseful ? ' on' : ''}`, text: t`有用 ${comment.useful || ''}`.trim(), onclick: withLogin(() => api(`/api/workshop/comments/${encodeURIComponent(comment.id)}/useful`, { method: comment.myUseful ? 'DELETE' : 'PUT' })) }) : comment.useful ? el('span', { class: 'muted small', text: t`${comment.useful} 人觉得有用` }) : null,
          top && live ? el('button', { type: 'button', class: 'btn small ghost', text: t`回复`, onclick: withLogin(() => { state.replyTo = comment.id }) }) : null,
          comment.mine && comment.state === 'shown' ? el('button', { type: 'button', class: 'btn small ghost', text: t`编辑`, onclick: () => { state.editing = comment.id; draw() } }) : null,
          comment.mine && comment.state !== 'deleted' ? el('button', { type: 'button', class: 'btn small ghost danger', text: t`删除`, onclick: act(async () => { if (confirm(t`删除这条评论？`)) await api(`/api/workshop/comments/${encodeURIComponent(comment.id)}`, { method: 'DELETE' }) }) }) : null,
          live && !comment.mine ? el('button', {
            type: 'button', class: 'btn small ghost', text: t`举报`, onclick: withLogin(async () => {
              const reason = prompt(t`举报的理由（可以不写）：人身攻击、剧透没提示、广告……`)
              if (reason === null) return
              await api(`/api/workshop/comments/${encodeURIComponent(comment.id)}/report`, { method: 'POST', body: { reason } })
              toast(t`已举报。三个人举报后会先折叠，交给管理员看。`)
            }),
          }) : null,
          // 管理: a 头像 that should not be there, reset (the admins only; not their own).
          moderating && comment.author?.avatar && !comment.mine ? el('button', { type: 'button', class: 'btn small ghost danger', text: t`重置头像`, onclick: act(() => resetAvatar(comment.author.uid)) }) : null,
          authorHere && top && comment.state === 'shown' ? el('button', { type: 'button', class: 'btn small ghost', text: comment.pinned ? t`取消置顶` : t`置顶`, onclick: act(() => api(`/api/workshop/comments/${encodeURIComponent(comment.id)}/pin`, { method: 'POST', body: { pinned: !comment.pinned } })) }) : null,
          authorHere && !comment.mine && (comment.state === 'shown' || comment.state === 'hidden') ? el('button', {
            type: 'button', class: 'btn small ghost', text: comment.state === 'hidden' ? t`取消隐藏` : t`隐藏`, title: t`隐藏后原处留一行「一条评论被作者隐藏」`,
            onclick: act(() => api(`/api/workshop/comments/${encodeURIComponent(comment.id)}/hide`, { method: 'POST', body: { hidden: comment.state !== 'hidden' } })),
          }) : null,
        ].filter(Boolean)
        return el('li', { class: `ws-comment${comment.pinned ? ' pinned' : ''}`, 'data-comment': comment.id }, [
          el('div', { class: 'ws-comment-head' }, [
            avatarEl(el, comment.author ? { avatar: comment.author.avatar, name, handle: comment.author.handle } : null, { size: 'small', letter: comment.author ? null : '?' }),
            comment.author ? el('button', { type: 'button', class: 'btn-link', text: name, onclick: () => go({ kind: 'author', handle: comment.author.handle }) }) : el('span', { class: 'muted', text: name }),
            // Their 称号: the one they picked, else their level (plans/19 第十三节 5).
            comment.author?.title?.name ? el('span', { class: 'ws-badge ws-title', text: comment.author.title.name }) : null,
            mark ? el('span', { class: `ws-badge ${mark === t`作者` ? 'ok' : 'warn'}`, text: mark }) : null,
            comment.pinned ? el('span', { class: 'ws-badge rating', text: t`置顶` }) : null,
            el('span', { class: 'muted small', text: `${when(comment.at)}${comment.edited ? t`（已编辑）` : ''}` }),
          ]),
          body,
          actions.length ? el('div', { class: 'ws-comment-actions' }, actions) : null,
          top && (comment.replies?.length || state.replyTo === comment.id) ? el('ul', { class: 'ws-replies' }, [
            ...(comment.replies ?? []).map(reply => one(reply, false)),
            state.replyTo === comment.id ? el('li', {}, [composer(comment.id, '', text => api(`/api/workshop/items/${encodeURIComponent(item.id)}/comments`, { method: 'POST', body: { text, replyTo: comment.id } }))]) : null,
          ]) : null,
        ])
      }
      const sorting = el('select', {
        class: 'ws-comment-sort', 'aria-label': t`评论排序`, onchange: event => {
          state.sort = event.target.value === 'new' ? 'new' : 'useful'
          try { localStorage.setItem(COMMENT_SORT_KEY, state.sort) } catch {}
          draw()
        },
      }, [['useful', t`有用`], ['new', t`最新`]].map(([value, text]) => el('option', { value, text, selected: state.sort === value })))
      box.replaceChildren(
        el('div', { class: 'ws-comments-head' }, [el('h3', { text: t`评论（${data.count ?? data.comments.length}）` }), data.comments.length > 1 ? sorting : null]),
        composer(null, '', text => api(`/api/workshop/items/${encodeURIComponent(item.id)}/comments`, { method: 'POST', body: { text } })),
        data.comments.length ? el('ul', { class: 'ws-comment-list' }, data.comments.map(comment => one(comment, true))) : el('p', { class: 'muted small', text: t`还没有评论。` }),
      )
    }
    draw().finally(() => onComments(item.id))
    return box
  }

  // ─── authors and 关注 ──────────────────────────────────────────────────

  /** The handles I follow: from the backend when logged in, kept here so the workshop button can show a dot later. */
  async function follows({ fresh = false } = {}) {
    if (!fresh) return readJson(FOLLOWS_KEY, [])
    const list = (await api('/api/workshop/follows').catch(() => null))?.handles
    if (Array.isArray(list)) localStorage.setItem(FOLLOWS_KEY, JSON.stringify(list))
    return Array.isArray(list) ? list : readJson(FOLLOWS_KEY, [])
  }

  /** An author's page: who they are, how many follow them, and their items in the sources read. */
  async function authorView(handle, items) {
    const [author, who] = await Promise.all([api(`/api/workshop/authors/${encodeURIComponent(handle)}`).catch(() => null), me()])
    const theirs = items.filter(item => item.author.handle === handle)
    // An item's author line says the handle when there is no name (format.mjs): not a name either.
    const listed = theirs[0]?.author.name
    const name = authorName(author ? author.name : listed !== handle ? listed : '', handle)
    const following = author?.following === true
    return el('div', { class: 'ws-list ws-author' }, [
      el('div', { class: 'ws-author-name' }, [
        avatarEl(el, { avatar: author?.avatar, name, handle }),
        el('h2', { text: name }),
        // 称号 (their pick, else their level) and the level (plans/19 第十三节 5).
        author?.title?.name ? el('span', { class: 'ws-badge ws-title', text: author.title.name }) : null,
        author?.level?.name && author.level.name !== author?.title?.name ? el('span', { class: 'ws-badge', text: author.level.name }) : null,
      ]),
      // Each fact kept whole: a narrow phone breaks between them, never inside the date.
      el('p', { class: 'muted small ws-who-line' }, [`@${handle}`, author?.since ? t`${author.since.slice(0, 10)} 加入` : null, author ? t`${author.followers ?? 0} 人关注` : null].filter(Boolean).map(text => el('span', { text }))),
      author?.about ? el('p', { class: 'ws-text', text: author.about }) : null,
      author?.achievements?.length ? achievementsBlock(author, items, who.identity?.handle === handle) : null,
      // 头像 shows in all-ages places too: one that should not be there can be reported (three people: reset, and the admins look).
      author?.avatar && who.identity?.handle !== handle ? el('div', { class: 'row' }, [el('button', {
        type: 'button', class: 'btn small ghost', text: t`举报头像`, onclick: guard(async () => {
          await requireLogin(async () => {
            const reason = prompt(t`举报这个头像的理由（可以不写）：露骨、冒充别人、广告……`)
            if (reason === null) return
            await api('/api/workshop/avatars/report', { method: 'POST', body: { handle, reason } })
            toast(t`已举报。三个人举报后头像会先换回默认，交给管理员看。`)
          })
        }),
      })]) : null,
      !author ? el('p', { class: 'muted small', text: t`作者的资料暂时看不了。` }) : null,
      who.identity?.handle !== handle && author ? el('div', { class: 'row ws-actions' }, [el('button', {
        type: 'button', class: `btn${following ? '' : ' primary'}`, text: following ? t`已关注（点一下取消）` : t`关注`, onclick: guard(async () => {
          await requireLogin(async () => {
            await api(`/api/workshop/follows/${encodeURIComponent(handle)}`, { method: following ? 'DELETE' : 'PUT' })
            await follows({ fresh: true })
            render()
          })
        }),
      })]) : null,
      el('h3', { class: 'ws-section', text: t`作品（${theirs.length}）` }),
      theirs.length ? el('div', { class: 'ws-grid' }, theirs.map(tile)) : emptyState({ icon: 'box', title: t`还没有上架的作品`, text: t`这位作者的作品审核通过后会列在这里。` }),
    ])
  }

  /**
   * An author's badges (up to six, as they chose them) and under them 全部成就, folded; an item named in one opens it only
   * when this app lists it now. On one's own page, 编辑展示 (not with a backend that does not keep them yet).
   */
  function achievementsBlock(author, items, own) {
    const shown = new Map(items.filter(item => !item.sealed).map(item => [item.id, item]))
    const places = { itemOf: one => achievementItem(one, shown), openItem: id => go({ kind: 'detail', id }) }
    const count = author.achievements.filter(one => isBadge(one.code)).length
    return el('div', { class: 'ws-achievements' }, [
      medals.shelf(author, places),
      own && Array.isArray(author.badges) && count ? el('button', { type: 'button', class: 'btn small ghost ws-medal-editor', text: t`编辑展示…`, onclick: guard(editBadges) }) : null,
      el('details', { class: 'ws-all-achievements' }, [el('summary', { text: t`全部成就（${author.achievements.length}）` }), medals.list(author.achievements, places)]),
    ])
  }

  // Authors' profiles read once while the window is open (an item's author line and 关注 show their 头像).
  const profileOf = handle => {
    if (!profiles.has(handle)) profiles.set(handle, api(`/api/workshop/authors/${encodeURIComponent(handle)}`).catch(() => null))
    return profiles.get(handle)
  }
  /** An author's 头像 where only the handle is known: their letter now, their picture once their profile has come. */
  function authorAvatar(handle, name = '', size = 'mid') {
    const box = el('span', { class: 'ws-avatar-slot' }, [avatarEl(el, { name, handle }, { size })])
    profileOf(handle).then(profile => {
      if (profile?.avatar) box.replaceChildren(avatarEl(el, { avatar: profile.avatar, name: name || profile.name, handle }, { size }))
    })
    return box
  }

  // New when this window first showed them in 关注: marked as new until the window is opened again, however often the page
  // is drawn (read again behind, another tab and back).
  const newsShown = new Set()
  /** New items and updates of the authors I follow since I last looked: what the workshop button's dot counts. */
  function followNews(items, handles = readJson(FOLLOWS_KEY, []), seen = Number(localStorage.getItem(SEEN_KEY)) || 0) {
    // A 深渊区 one while it is not open (a stub): listed, never counted as news (there is nothing of it to see).
    return items.filter(item => !item.sealed && handles.includes(item.author.handle) && Date.parse(item.updatedAt ?? '') > seen)
  }

  /**
   * 关注: the items of the authors I follow, newest first; looking at it clears the dot (`seen()`), once they are drawn:
   * not while the list is still read, nor logged out (nothing is shown then).
   */
  async function followingView(items) {
    const who = await me()
    if (!who.loggedIn) return emptyState({
      icon: 'user', title: t`关注喜欢的作者`, text: t`登录后可以关注作者：他们有新作品或更新时，这里会列出来，工坊按钮上也会有个小点。不会推送。`,
      actions: [el('button', { type: 'button', class: 'btn primary', text: t`登录`, onclick: guard(() => requireLogin(async () => render())) })],
    })
    // Drawn at once from the list kept here (an Android phone's report, 2026-12-07); the backend's read behind it and the
    // page drawn again only if it changed. What is new is counted from when I looked last, before this look.
    const kept = readJson(FOLLOWS_KEY, null)
    const box = el('div', { class: 'ws-following' })
    const draw = handles => {
      if (!handles) return box.replaceChildren(el('p', { class: 'ws-loading', role: 'status', text: t`正在读取…` }))
      const news = followNews(items, handles)
      for (const item of news) newsShown.add(item.id)
      box.replaceChildren(followingList(items, handles))
      // On the page (not a drawing that another took the place of): seen, up to the newest shown, as one dated ahead of
      // this device's clock would otherwise be new for ever.
      requestAnimationFrame(() => {
        if (!box.isConnected) return
        localStorage.setItem(SEEN_KEY, String(Math.max(Date.now(), ...news.map(item => Date.parse(item.updatedAt)))))
        onFollowSeen()
      })
    }
    draw(kept)
    follows({ fresh: true }).then(handles => {
      if (JSON.stringify(handles) !== JSON.stringify(kept)) draw(handles)
    }, () => {})
    return box
  }

  function followingList(items, handles) {
    const news = new Set(items.filter(item => newsShown.has(item.id) && handles.includes(item.author.handle)).map(item => item.id))
    const list = items.filter(item => handles.includes(item.author.handle)).sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
    if (!handles.length) return emptyState({ icon: 'user', title: t`还没有关注任何作者`, text: t`在作品页点作者的名字，到作者主页点「关注」。他们有新作品或更新时会列在这里。` })
    return el('div', { class: 'ws-list' }, [
      el('p', { class: 'muted small', text: t`关注了 ${handles.length} 位作者：` }),
      el('div', { class: 'ws-follow-row' }, handles.map(handle => el('button', { type: 'button', class: 'ws-follow-chip', title: t`作者主页`, onclick: () => go({ kind: 'author', handle }) }, [authorAvatar(handle, '', 'small'), `@${handle}`]))),
      news.size ? el('p', { class: 'ws-note', text: t`上次看过之后有 ${news.size} 个新作品或更新。` }) : null,
      list.length ? el('div', { class: 'ws-grid' }, list.map(item => {
        const node = tile(item)
        if (news.has(item.id)) {
          node.classList.add('ws-tile-new')
          node.querySelector('.ws-tile-name')?.append(el('span', { class: 'ws-chip ws-new', text: t`新` }))
        }
        return node
      })) : emptyState({ icon: 'box', title: t`关注的作者还没有作品`, text: t`他们有新作品或更新时会列在这里。` }),
    ])
  }

  // ─── 管理 (第十三节 3) ─────────────────────────────────────────────────

  async function isModerator() {
    const role = (await me()).identity?.role
    return role === 'moderator' || role === 'owner'
  }

  async function moderationView() {
    let queue
    try {
      queue = await api('/api/workshop/moderation/queue')
    } catch (error) {
      return el('p', { class: 'ws-note bad', text: error.message })
    }
    const reasonOf = question => {
      const reason = prompt(question)
      return reason && reason.trim() ? reason.trim().slice(0, 200) : null
    }
    return el('div', { class: 'ws-list' }, [
      el('p', { class: 'muted small', text: t`被三个人举报、已经折叠的评论。每个操作都会记下是谁、什么时候、为什么，站长能看全部记录、能撤销。自己条目下的评论不在这里。` }),
      queue.comments.length ? el('ul', { class: 'ws-comment-list' }, queue.comments.map(comment => el('li', { class: 'ws-comment' }, [
        el('div', { class: 'ws-comment-head' }, [el('strong', { text: comment.author ? authorName(comment.author.name, comment.author.handle) : t`已注销的用户` }), el('span', { class: 'muted small', text: `${comment.itemId} · ${when(comment.at)}` })]),
        el('p', { class: 'ws-comment-text', text: comment.text }),
        el('p', { class: 'muted small', text: t`举报：${(comment.reports ?? []).map(one => one.reason || t`（没写理由）`).join(t`；`)}` }),
        el('div', { class: 'ws-comment-actions' }, [
          el('button', { type: 'button', class: 'btn small', text: t`恢复`, onclick: guard(async () => { const reason = reasonOf(t`恢复的理由：`); if (!reason) return; await api(`/api/workshop/moderation/comments/${encodeURIComponent(comment.id)}`, { method: 'POST', body: { action: 'restore', reason } }); render() }) }),
          el('button', { type: 'button', class: 'btn small danger', text: t`删除`, onclick: guard(async () => { const reason = reasonOf(t`删除的理由：`); if (!reason) return; await api(`/api/workshop/moderation/comments/${encodeURIComponent(comment.id)}`, { method: 'POST', body: { action: 'delete', reason } }); render() }) }),
          comment.author ? el('button', {
            type: 'button', class: 'btn small ghost danger', text: t`禁言…`, onclick: guard(async () => {
              const days = Math.round(Number(prompt(t`禁言几天（1 到 7）：`, '1')))
              if (!(days >= 1 && days <= 7)) return
              const reason = reasonOf(t`禁言的理由：`)
              if (!reason) return
              await api('/api/workshop/moderation/mute', { method: 'POST', body: { uid: comment.author.uid, days, reason } })
              toast(t`已禁言 ${days} 天`)
            }),
          }) : null,
        ]),
      ]))) : el('p', { class: 'ws-empty', text: t`没有待处理的评论。` }),
      // 头像 reported (plans/19 第十三节 4): already back to the default (put it back, or keep it so); or, one an admin decided
      // on before (`reviewOnly`), still in use (keep it, or reset it now).
      el('h3', { class: 'ws-section', text: t`被举报的头像` }),
      queue.avatars?.length ? el('ul', { class: 'ws-comment-list' }, queue.avatars.map(one => el('li', { class: 'ws-comment' }, [
        el('div', { class: 'ws-comment-head' }, [
          el('span', { class: 'ws-avatar mid' }, reviewAvatarSrc(one.sha256) ? [el('img', { src: reviewAvatarSrc(one.sha256), alt: '' })] : []),
          el('strong', { text: authorName(one.name, one.handle) }),
          el('span', { class: 'muted small', text: when(one.at) }),
        ]),
        el('p', { class: 'muted small', text: t`举报：${(one.reports ?? []).map(report => report.reason || t`（没写理由）`).join(t`；`)}` }),
        one.reviewOnly ? el('p', { class: 'muted small', text: t`这张图之前处理过，这次没有自动换回默认，还在用。` }) : null,
        el('div', { class: 'ws-comment-actions' }, [
          el('button', { type: 'button', class: 'btn small', text: one.reviewOnly ? t`继续用这个头像` : t`恢复这个头像`, onclick: guard(async () => { const reason = reasonOf(t`恢复的理由：`); if (!reason) return; await api(`/api/workshop/moderation/avatars/${encodeURIComponent(one.id)}`, { method: 'POST', body: { action: 'restore', reason } }); render() }) }),
          el('button', { type: 'button', class: 'btn small danger', text: one.reviewOnly ? t`换回默认` : t`保持默认`, onclick: guard(async () => { const reason = reasonOf(t`保持默认的理由：`); if (!reason) return; await api(`/api/workshop/moderation/avatars/${encodeURIComponent(one.id)}`, { method: 'POST', body: { action: 'keep', reason } }); render() }) }),
        ]),
      ]))) : el('p', { class: 'ws-empty', text: t`没有待处理的头像。` }),
    ])
  }

  /** 管理: someone's 头像 back to the default, with a reason (logged; the owner can undo it). */
  async function resetAvatar(uid) {
    const reason = prompt(t`重置头像的理由：`)
    if (!reason || !reason.trim()) return
    await api('/api/workshop/moderation/avatar', { method: 'POST', body: { uid, reason: reason.trim().slice(0, 200) } })
    toast(t`头像已重置为默认`)
  }

  // ─── 投票 (第十三节 4) ─────────────────────────────────────────────────

  /** A poll the source announced: its options, the votes so far once read, mine; changeable until it closes. */
  function pollBlock(notice) {
    const box = el('div', { class: 'ws-note ws-poll' }, [el('p', { text: notice.text })])
    const closed = notice.until && Date.parse(notice.until) < Date.now()
    const draw = async () => {
      const [counts, who] = await Promise.all([api(`/api/workshop/polls/${encodeURIComponent(notice.id)}`).catch(() => null), me()])
      const total = (counts?.counts ?? []).reduce((sum, n) => sum + n, 0)
      box.replaceChildren(
        el('p', { text: notice.text }),
        el('div', { class: 'ws-poll-options' }, notice.options.map((option, i) => {
          const n = counts?.counts?.[i] ?? 0
          return el('button', {
            type: 'button', class: `btn small${counts?.mine === i ? ' primary' : ''}`, disabled: closed,
            text: counts ? t`${option}（${n}）` : option,
            onclick: guard(async () => {
              await requireLogin(async () => {
                await api(`/api/workshop/polls/${encodeURIComponent(notice.id)}`, { method: 'PUT', body: { choice: i } })
                forget()
                await draw()
              })
            }),
          })
        })),
        el('p', { class: 'hint', text: [counts ? t`共 ${total} 票` : t`票数暂时看不了`, notice.until ? (closed ? t`已截止` : t`${when(notice.until)} 截止，之前可以改选`) : null].filter(Boolean).join(' · ') }),
      )
    }
    draw()
    return box
  }

  // ─── 把这次错误发给作者 (第十二节 6) ───────────────────────────────────

  /** A button beside an error: shows everything that would be sent, sends only on 发送. Nothing of the chats, no keys. */
  function reportButton(message, context = {}) {
    return el('button', {
      type: 'button', class: 'btn small ghost', text: t`把这次错误发给作者`, onclick: () => {
        const text = String(message ?? '').slice(0, 4000)
        const shown = `${text}\n\n${JSON.stringify(context, null, 2)}`
        const box = el('dialog', { class: 'dialog ws-choice' })
        box.append(
          el('h2', { text: t`把这次错误发给作者` }),
          el('p', { class: 'muted small', text: t`会发送下面这些（另加应用版本和系统），不带对话内容和任何 Key：` }),
          el('pre', { class: 'ws-error-report', text: shown }),
          el('div', { class: 'ws-choice-list' }, [
            el('button', {
              type: 'button', class: 'btn', text: t`发送`, onclick: guard(async () => {
                await api('/api/workshop/error-reports', { method: 'POST', body: { text, context } })
                box.close()
                toast(t`发出去了，谢谢`)
              }),
            }),
            el('button', { type: 'button', class: 'btn primary', text: t`不发`, onclick: () => box.close() }),
          ]),
        )
        box.addEventListener('close', () => box.remove())
        document.body.append(box)
        box.showModal()
      },
    })
  }

  return { me, forget, forgetProfiles, authorAvatar, commentsBlock, authorView, followingView, followNews, follows, isModerator, moderationView, pollBlock, reportButton }
}
