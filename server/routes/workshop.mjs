// @ts-check
// The two groups flank frame-storage in http.mjs. Keep their dispatch positions;
// streamed downloads and the one-use export token belong to the app, not this module.
import { msg } from '../i18n.mjs'
import { httpError } from '../store.mjs'
import { AVATAR_BYTES, avatarKind } from '../workshop/avatars.mjs'
import { CREATOR_KIT, creatorKitLinks, ITEM_REPORT_NOTE, ITEM_REPORT_REASONS } from '../workshop/format.mjs'

export function workshopCommunityRoutes({ workshop, workshopBackend, workshopOptions, version, platform }) {
  return [
    // 工坊 (plans/19 M1). Nothing connects before POST /api/workshop/agree.
    // With the 创作者工具包's links for the 发布 page (none while its place is not set; a test passes workshop.creatorKit).
    ['GET', /^\/api\/workshop$/, async () => ({ ...(await workshop.status()), creatorKit: creatorKitLinks(workshopOptions.creatorKit ?? CREATOR_KIT) })],
    ['POST', /^\/api\/workshop\/agree$/, (_, body) => workshop.agree({ show15: body?.show15, report: typeof body?.report === 'boolean' ? body.report : undefined })],
    ['PUT', /^\/api\/workshop\/settings$/, (_, body) => workshop.settings({ show15: body?.show15, checkAtStart: body?.checkAtStart, adult: typeof body?.adult === 'boolean' ? body.adult : undefined, adultConfirmed: body?.adultConfirmed === true, abyss: typeof body?.abyss === 'boolean' ? body.abyss : undefined, abyssConfirmed: body?.abyssConfirmed === true, blur18: typeof body?.blur18 === 'boolean' ? body.blur18 : undefined, report: typeof body?.report === 'boolean' ? body.report : undefined })],
    // 第三方源 (plans/19 第九节): look at a link first (the confirmation page), then add; remove.
    ['POST', /^\/api\/workshop\/sources\/inspect$/, (_, body) => workshop.inspectSource(body?.link)],
    ['POST', /^\/api\/workshop\/sources$/, (_, body) => workshop.addSource(body?.link, { adultConfirmed: body?.adultConfirmed === true, print: typeof body?.print === 'string' ? body.print : null })],
    ['DELETE', /^\/api\/workshop\/sources\/([\w.-]+)$/, ([id]) => workshop.removeSource(id)],
    // 喜欢 (第十二节 6): logged in, the official sources' items only.
    // Only what the player sees now (none in 深渊区 while it is not open: the reviewer's 第 7 条 on 9473618).
    ['GET', /^\/api\/workshop\/likes$/, async () => {
      if (!(await workshopBackend.status()).loggedIn) return { items: [] }
      // The ids only: nothing else the backend says passes through (the reviewer's L7 on 153d2cf).
      return { items: await workshop.seenIds((await workshopBackend.likes())?.items) }
    }],
    ['PUT', /^\/api\/workshop\/likes\/([\w.-]+)$/, async ([id]) => {
      if (!workshop.officialKindOf(id)) throw httpError(400, msg`第三方源的条目没有喜欢`)
      // One the player does not see now: as one not there.
      if (!(await workshop.officialSeen(id))) throw httpError(400, msg`第三方源的条目没有喜欢`)
      return workshopBackend.like(id)
    }],
    ['DELETE', /^\/api\/workshop\/likes\/([\w.-]+)$/, ([id]) => workshopBackend.unlike(id)],
    // 评论和社区 (plans/19 第十三节, M5): the official sources' items only; an 18+ item's only with 成人内容 on.
    // An item in 深渊区 only with that open too.
    // ?sort=new: newest first (评论区排序, plans/19 第十节); else 有用 first, as the backend does by default.
    ['GET', /^\/api\/workshop\/items\/([\w.-]+)\/comments$/, async ([id], _, url) => {
      const seen = await workshop.officialSeen(id)
      if (!seen) return { comments: [], count: 0, none: true }
      return workshopBackend.comments(id, seen.kind === 'adult', url.searchParams.get('sort') === 'new' ? 'new' : '')
    }],
    // 最近回复 (plans/19 第十节): each item's last visible comment time, for the items the player sees (only their ids go to
    // the backend, 500 at a time). Not reached: an error, and the page leaves that sort out.
    ['GET', /^\/api\/workshop\/last-comments$/, async () => {
      const ids = await workshop.shownOfficialIds()
      const items = {}
      for (let i = 0; i < ids.length; i += 500) Object.assign(items, (await workshopBackend.lastComments(ids.slice(i, i + 500)))?.items ?? {})
      const asked = new Set(ids)
      return { items: Object.fromEntries(Object.entries(items).filter(([id, at]) => asked.has(id) && typeof at === 'string')) }
    }],
    // 创作者等级、成就、称号、Discord (plans/19 第十三节 5): mine (logged in), and the switches (title, Discord, 喜报, seen).
    ['GET', /^\/api\/workshop\/creator$/, async () => ((await workshopBackend.status()).loggedIn ? workshopBackend.creator() : { loggedIn: false })],
    ['PUT', /^\/api\/workshop\/creator$/, (_, body) => {
      const change = {}
      if (body?.title === null || typeof body?.title === 'string') change.title = body.title
      for (const key of ['discord', 'congrats']) if (typeof body?.[key] === 'boolean') change[key] = body[key]
      if (body?.seen === 'all' || (Array.isArray(body?.seen) && body.seen.every(code => typeof code === 'string'))) change.seen = body.seen
      // 主页展示的徽章: in order; none, an empty list; null, never chosen.
      if (body?.badges === null || (Array.isArray(body?.badges) && body.badges.every(code => typeof code === 'string'))) change.badges = body.badges
      return workshopBackend.setCreator(change)
    }],
    ['POST', /^\/api\/workshop\/items\/([\w.-]+)\/comments$/, async ([id], body) => {
      const seen = await workshop.officialSeen(id)
      if (!seen) throw httpError(400, msg`第三方源的条目没有评论`)
      return workshopBackend.comment(id, String(body?.text ?? ''), typeof body?.replyTo === 'string' ? body.replyTo : undefined)
    }],
    ['PUT', /^\/api\/workshop\/comments\/([\w-]+)$/, ([id], body) => workshopBackend.editComment(id, String(body?.text ?? ''))],
    ['DELETE', /^\/api\/workshop\/comments\/([\w-]+)$/, ([id]) => workshopBackend.deleteComment(id)],
    ['PUT', /^\/api\/workshop\/comments\/([\w-]+)\/useful$/, ([id]) => workshopBackend.useful(id, true)],
    ['DELETE', /^\/api\/workshop\/comments\/([\w-]+)\/useful$/, ([id]) => workshopBackend.useful(id, false)],
    ['POST', /^\/api\/workshop\/comments\/([\w-]+)\/report$/, ([id], body) => workshopBackend.report(id, String(body?.reason ?? '').slice(0, 200))],
    // 条目举报 (用户 2026-12-07): an item of the official sources the player sees (成人源 too), a reason from the list, a
    // note of at most 500 characters; 5 new items a day (the backend counts).
    ['POST', /^\/api\/workshop\/items\/([\w.-]+)\/report$/, async ([id], body) => {
      if (!(await workshop.officialSeen(id))) throw httpError(400, msg`只有官方源和成人源的作品能在这里举报`)
      const reason = String(body?.reason ?? '')
      if (!ITEM_REPORT_REASONS.includes(reason)) throw httpError(400, msg`先选一个举报原因`)
      const note = [...String(body?.note ?? '').trim()].slice(0, ITEM_REPORT_NOTE).join('')
      try {
        return await workshopBackend.reportItem(id, reason, note)
      } catch (error) {
        if (error.code === 'rate') throw httpError(429, msg`今天已经举报了 5 个作品，明天再来`)
        throw error
      }
    }],
    ['POST', /^\/api\/workshop\/comments\/([\w-]+)\/pin$/, ([id], body) => workshopBackend.pin(id, body?.pinned !== false)],
    ['POST', /^\/api\/workshop\/comments\/([\w-]+)\/hide$/, ([id], body) => workshopBackend.hide(id, body?.hidden !== false)],
    ['GET', /^\/api\/workshop\/moderation\/queue$/, () => workshopBackend.moderationQueue()],
    ['POST', /^\/api\/workshop\/moderation\/comments\/([\w-]+)$/, ([id], body) => workshopBackend.moderate(id, String(body?.action ?? ''), String(body?.reason ?? '').slice(0, 200))],
    // 头像 (plans/19 第十三节 4): mine set from what the page drew (base64 of a 256×256 webp or png, at most 200 KB, its
    // kind checked by its first bytes here too), or back to the default; someone's reported.
    ['PUT', /^\/api\/workshop\/me\/avatar$/, (_, body) => {
      const bytes = typeof body?.data === 'string' ? Buffer.from(body.data, 'base64') : Buffer.alloc(0)
      if (bytes.length > AVATAR_BYTES) throw httpError(413, msg`头像超过 200 KB，换一张小一点的图`)
      if (!avatarKind(bytes)) throw httpError(400, msg`头像只能是 webp 或 png 图片`)
      return workshopBackend.setAvatar(bytes)
    }],
    ['DELETE', /^\/api\/workshop\/me\/avatar$/, () => workshopBackend.dropAvatar()],
    ['POST', /^\/api\/workshop\/avatars\/report$/, (_, body) => workshopBackend.reportAvatar(String(body?.handle ?? ''), String(body?.reason ?? '').slice(0, 200))],
    // 管理: a reported avatar put back or kept reset; someone's reset.
    ['POST', /^\/api\/workshop\/moderation\/avatars\/([\w-]+)$/, ([id], body) => workshopBackend.moderateAvatar(id, String(body?.action ?? ''), String(body?.reason ?? '').slice(0, 200))],
    ['POST', /^\/api\/workshop\/moderation\/avatar$/, (_, body) => workshopBackend.resetAvatar(String(body?.uid ?? ''), String(body?.reason ?? '').slice(0, 200))],
    ['POST', /^\/api\/workshop\/moderation\/mute$/, (_, body) => workshopBackend.mute(String(body?.uid ?? ''), Number(body?.days) || 1, String(body?.reason ?? '').slice(0, 200))],
    ['GET', /^\/api\/workshop\/authors\/([\w-]+)$/, ([handle]) => workshopBackend.author(handle)],
    ['GET', /^\/api\/workshop\/follows$/, async () => ((await workshopBackend.status()).loggedIn ? workshopBackend.follows() : { handles: [] })],
    ['PUT', /^\/api\/workshop\/follows\/([\w-]+)$/, ([handle]) => workshopBackend.follow(handle, true)],
    ['DELETE', /^\/api\/workshop\/follows\/([\w-]+)$/, ([handle]) => workshopBackend.follow(handle, false)],
    ['GET', /^\/api\/workshop\/polls\/([\w-]+)$/, ([id]) => workshopBackend.poll(id)],
    ['PUT', /^\/api\/workshop\/polls\/([\w-]+)$/, ([id], body) => workshopBackend.vote(id, Math.floor(Number(body?.choice)))],
    // 把这次错误发给作者 (第十二节 6): only what the page showed the player first, sent when they say so.
    ['POST', /^\/api\/workshop\/error-reports$/, (_, body) => workshopBackend.errorReport(String(body?.text ?? '').slice(0, 4000), { ...(body?.context && typeof body.context === 'object' ? body.context : {}), app: version, platform })],
    // The page's start: 下架 news on what is installed (read again at most once a day, 启动时检查下架 on).
    ['POST', /^\/api\/workshop\/start$/, () => workshop.atStart()],
  ]
}

export function workshopCatalogRoutes({
  assetJobs, phoneTrust, extensionWorks,
  workshop, workshopBackend, workshopCatalog, accountView, registerKeyIfIn, authorKey,
  publisher, rememberExport, submissionsOfBackend, withListing, readHiddenSubmissions, saveHiddenSubmissions, proposals, fromFile,
}) {
  const downloadList = () => ({
    downloads: workshop.downloads(),
    tasks: [...workshop.tasks(), ...assetJobs.tasks()].sort((a,b) => a.at.localeCompare(b.at)),
  })
  return [
    // What trust goes by (file prints taken down as malicious, and the official ones): read before a chat is drawn.
    ['GET', /^\/api\/workshop\/trust-marks$/, async () => {
      const marks = await workshop.trustMarks()
      if (phoneTrust) marks.deviceTrust = await phoneTrust.read().catch(() => null)
      return marks
    }],
    ...(phoneTrust ? [['PUT', /^\/api\/workshop\/plugin-trust$/, (_, body) => phoneTrust.change(body)]] : []),
    // 重新整理: the record of malicious files made again from what can be worked out now, when it does not read.
    ['POST', /^\/api\/workshop\/trust-marks\/rebuild$/, () => workshop.rebuildMarks()],
    ['GET', /^\/api\/workshop\/catalog$/, (_, __, url) => workshopCatalog(url)],
    // The window opened: read again only when the last read is over an hour old; { refreshed } and, if so, the new list.
    ['POST', /^\/api\/workshop\/refresh-if-stale$/, async () => ((await workshop.refreshIfStale()) ? { refreshed: true, ...(await workshop.catalog()) } : { refreshed: false })],
    ['POST', /^\/api\/workshop\/refresh$/, async () => {
      await workshop.refresh({ force: true, manual: true })
      return workshop.catalog()
    }],
    ['GET', /^\/api\/workshop\/items\/([\w.-]+)$/, ([id]) => workshop.detail(id)],
    ['GET', /^\/api\/workshop\/items\/([\w.-]+)\/preview$/, ([id]) => workshop.preview(id)],
    ['POST', /^\/api\/workshop\/items\/([\w.-]+)\/install$/, ([id], body) => workshop.install(id, { withDeps: body?.withDeps !== false, choice: body?.choice ?? null, ticket: typeof body?.ticket === 'string' ? body.ticket.slice(0, 40) : '', device: typeof body?.device === 'string' ? body.device : '', snapshot: body?.snapshot !== false, replaceOther: body?.replaceOther === true })],
    // `choice` when it was changed here: 'overwrite' or 'new' (不更新 sends nothing).
    ['POST', /^\/api\/workshop\/items\/([\w.-]+)\/update$/, ([id], body) => workshop.update(id, { choice: body?.choice ?? null, confirmMore: body?.confirmMore === true, ticket: typeof body?.ticket === 'string' ? body.ticket.slice(0, 40) : '', snapshot: body?.snapshot !== false })],
    ['POST', /^\/api\/workshop\/items\/([\w.-]+)\/rollback$/, ([id], body) => workshop.update(id, { choice: body?.choice ?? null, confirmMore: body?.confirmMore === true, back: true, ticket: typeof body?.ticket === 'string' ? body.ticket.slice(0, 40) : '', snapshot: body?.snapshot !== false })],
    ['GET', /^\/api\/workshop\/installed$/, () => workshop.installed()],
    ['POST', /^\/api\/workshop\/update-all$/, (_, body) => workshop.updateAll({ except: Array.isArray(body?.except) ? body.except.map(String) : [] })],
    ['POST', /^\/api\/workshop\/undo$/, () => workshop.undo()],
    // What a big download (a 文件包, a mod) has got so far: the page shows it while installing.
    ['GET', /^\/api\/workshop\/downloads$/, downloadList],
    ['POST', /^\/api\/workshop\/downloads\/assets\/(a-[\w-]+)\/(pause|resume)$/, ([ticket, action]) => assetJobs.control(ticket, action)],
    // The whole install or update it is part of (下载列表): stopped; those that ended taken off the list (one, or all).
    ['POST', /^\/api\/workshop\/downloads\/tasks\/([\w-]{1,40})\/cancel$/, ([ticket]) => workshop.cancelTask(ticket)],
    ['POST', /^\/api\/workshop\/downloads\/clear$/, (_, body) => {
      const ticket = typeof body?.ticket === 'string' ? body.ticket : null
      if (!body?.assetsOnly) workshop.clearTasks(ticket)
      assetJobs.clear(ticket)
      return downloadList()
    }],
    ['POST', /^\/api\/workshop\/downloads\/([0-9a-f]{16})\/cancel$/, ([id]) => workshop.cancelDownload(id)],
    // 批量卸载: what uses each of { ids }, then those the player kept ticked out in one go.
    ['POST', /^\/api\/workshop\/installed\/check$/, (_, body) => workshop.checkRemoval(body?.ids)],
    ['POST', /^\/api\/workshop\/installed\/remove$/, (_, body) => workshop.removeSeveral(body?.ids)],
    ['DELETE', /^\/api\/workshop\/installed\/([\w.-]+)$/, ([id], body) => workshop.remove(id, { keep: body?.keep === true, choice: body?.choice ?? null })],
    // A mod's 开 / 关 and its place among its card's (plans/19 第八节 3).
    ['POST', /^\/api\/workshop\/mods\/([\w.-]+)$/, ([id], body) => workshop.setMod(id, { ...(typeof body?.enabled === 'boolean' ? { enabled: body.enabled } : {}), move: Number(body?.move) || 0, choice: body?.choice ?? null, confirmMore: body?.confirmMore === true })],
    ['POST', /^\/api\/workshop\/installed\/([\w.-]+)\/seen$/, ([id]) => workshop.acknowledge(id)],
    // 工坊 M3: 登录, 作者钥匙, 发布, 我的发布 (backend.mjs talks to the backend; nothing here prints the token or the key).
    ['GET', /^\/api\/workshop\/account$/, () => accountView()],
    ['POST', /^\/api\/workshop\/login\/email$/, (_, body) => workshopBackend.loginEmail(String(body?.email ?? '').trim())],
    ['POST', /^\/api\/workshop\/login\/resend$/, (_, body) => workshopBackend.resend(String(body?.ticket ?? ''), String(body?.via ?? ''))],
    ['POST', /^\/api\/workshop\/login\/verify$/, async (_, body) => {
      const done = await workshopBackend.verify(String(body?.ticket ?? ''), String(body?.code ?? '').trim())
      await registerKeyIfIn({ replace: false }).catch(() => null)
      return { ...done, account: await accountView() }
    }],
    ['POST', /^\/api\/workshop\/login\/oauth$/, (_, body) => workshopBackend.oauthStart(String(body?.provider ?? ''), body?.link === true)],
    ['POST', /^\/api\/workshop\/login\/oauth\/poll$/, async (_, body) => {
      const code = typeof body?.code === 'string' ? body.code.slice(0, 20) : undefined
      const done = await workshopBackend.oauthPoll(String(body?.state ?? ''), code, body?.link === true)
      if (done.waiting || done.confirm || done.linked) return done
      await registerKeyIfIn({ replace: false }).catch(() => null)
      return { ...done, account: await accountView() }
    }],
    ['POST', /^\/api\/workshop\/logout$/, async (_, body) => {
      await (body?.all === true ? workshopBackend.logoutAll() : workshopBackend.logout())
      return accountView()
    }],
    ['GET', /^\/api\/workshop\/sessions$/, () => workshopBackend.sessions()],
    ['GET', /^\/api\/workshop\/me$/, () => workshopBackend.me()],
    ['PUT', /^\/api\/workshop\/me$/, async (_, body) => {
      await workshopBackend.setMe({ ...(typeof body?.handle === 'string' ? { handle: body.handle.trim().toLowerCase() } : {}), ...(typeof body?.name === 'string' ? { name: body.name.trim() } : {}), ...(typeof body?.about === 'string' ? { about: body.about } : {}) })
      return accountView()
    }],
    ['DELETE', /^\/api\/workshop\/me$/, async (_, body) => {
      await workshopBackend.deleteMe(body?.withdrawItems === true)
      return accountView()
    }],
    ['POST', /^\/api\/workshop\/key\/rotate$/, async () => {
      await authorKey.rotate()
      return registerKeyIfIn()
    }],
    // 导出钥匙: the key locked with the player's passphrase, as text the page saves as a file.
    ['POST', /^\/api\/workshop\/key\/export$/, async (_, body) => ({ name: 'cicatavern-author-key.json', text: await authorKey.exportKey(body?.passphrase) })],
    ['POST', /^\/api\/workshop\/key\/import$/, async (_, body) => {
      await authorKey.importKey(body?.text, body?.passphrase)
      return registerKeyIfIn()
    }],
    // 扩展 that can be published; one picked as a file (`data`, base64), or the one installed under `id` after all.
    ['GET', /^\/api\/workshop\/publish\/extensions$/, () => extensionWorks.list()],
    ['POST', /^\/api\/workshop\/publish\/extension$/, (_, body) => (typeof body?.data === 'string' ? extensionWorks.pick(Buffer.from(body.data, 'base64')) : extensionWorks.useInstalled(String(body?.id ?? '')))],
    ['POST', /^\/api\/workshop\/publish\/prepare$/, (_, body) => publisher.prepare({ type: String(body?.type ?? ''), localId: String(body?.localId ?? '') })],
    ['POST', /^\/api\/workshop\/publish\/submit$/, (_, body) => publisher.submit(body ?? {})],
    // 接上: a record whose item is gone made this item's (its next 发布 is that work's next version); `move` takes one
    // whose item is still here (asked twice on the page).
    ['POST', /^\/api\/workshop\/publish\/relink$/, (_, body) => publisher.relink({ type: String(body?.type ?? ''), localId: String(body?.localId ?? ''), itemId: String(body?.itemId ?? ''), move: body?.move === true })],
    // 不是，当新作品: not asked again whether a thing here is the new version of those.
    ['POST', /^\/api\/workshop\/publish\/not-same$/, (_, body) => publisher.notSame({ type: String(body?.type ?? ''), localId: String(body?.localId ?? ''), itemIds: body?.itemIds })],
    // 选文件更新 (file-updates.mjs): a file ({ filename, data }, or an uploaded zip's { pack }) over the thing a work was
    // published from. `check`: what it would do, to be asked about first.
    ['POST', /^\/api\/workshop\/publish\/from-file$/, (_, body) => fromFile({ itemId: String(body?.itemId ?? ''), check: body?.check === true, file: { filename: String(body?.filename ?? ''), ...(typeof body?.pack === 'string' && body.pack ? { pack: body.pack } : { data: String(body?.data ?? '') }) } })],
    // What the 提交 under way is doing (the page says 服务器正在核对文件… while the backend checks a big file).
    ['GET', /^\/api\/workshop\/publish\/stage$/, () => publisher.stage()],
    ['POST', /^\/api\/workshop\/publish\/export$/, async (_, body) => {
      const made = await publisher.exportFile(body ?? {})
      return rememberExport(made)
    }],
    // 我的发布: what was published from here, and (logged in) every 投稿 of the player's with its state. ?remote=0: only
    // what is on this device, at once (the page asks the backend's part by itself, /api/workshop/submissions, and fills
    // it in when it comes: a slow backend does not hold the page; an Android phone's report, 2026-12-07).
    ['GET', /^\/api\/workshop\/published$/, async (_, __, url) => {
      const [local, account] = await Promise.all([publisher.published(), accountView()])
      const remote = url.searchParams.get('remote') === '0' || !account.loggedIn ? { submissions: null, error: null } : await submissionsOfBackend()
      return { account, local: await withListing(Object.values(local.items)), ...remote }
    }],
    ['GET', /^\/api\/workshop\/submissions$/, async () => ((await workshopBackend.status()).loggedIn ? submissionsOfBackend() : { submissions: null, error: null })],
    // 投过的作品 hidden on this device (不再显示: a 投稿 by its id, one handed in as a file by 编号@版本), and the 申诉
    // answers seen there (no longer 要处理). Never the backend's.
    ['GET', /^\/api\/workshop\/hidden-submissions$/, () => readHiddenSubmissions()],
    ['POST', /^\/api\/workshop\/hidden-submissions$/, async (_, body) => {
      const kept = await readHiddenSubmissions()
      const key = typeof body?.key === 'string' ? body.key.slice(0, 160) : ''
      if (key) kept.keys = body.hidden === false ? kept.keys.filter(one => one !== key) : [...new Set([key, ...kept.keys])].slice(0, 5000)
      if (Array.isArray(body?.answersSeen)) kept.answersSeen = [...new Set([...body.answersSeen.filter(one => typeof one === 'string').map(one => one.slice(0, 80)), ...kept.answersSeen])].slice(0, 5000)
      await saveHiddenSubmissions(kept)
      return kept
    }],
    ['DELETE', /^\/api\/workshop\/submissions\/([\w-]+)$/, ([id]) => workshopBackend.cancel(id)],
    // 共同更新 (plans/19 第五节).
    ['GET', /^\/api\/workshop\/items\/([\w.-]+)\/proposal-rules$/, ([id]) => proposals.rules(id)],
    ['PUT', /^\/api\/workshop\/items\/([\w.-]+)\/proposals$/, ([id], body) => proposals.setOpen(id, body?.open === true)],
    ['POST', /^\/api\/workshop\/proposals$/, (_, body) => proposals.submit({ itemId: String(body?.itemId ?? ''), localId: typeof body?.localId === 'string' ? body.localId : '', file: body?.file && typeof body.file === 'object' ? { name: String(body.file.name ?? ''), data: String(body.file.data ?? '') } : null, version: body?.version, note: body?.note, pledge: typeof body?.pledge === 'string' ? body.pledge : null })],
    ['GET', /^\/api\/workshop\/proposals$/, () => proposals.list()],
    ['GET', /^\/api\/workshop\/proposals\/([\w]+)\/diff$/, ([id]) => proposals.diff(id)],
    ['POST', /^\/api\/workshop\/proposals\/([\w]+)\/try$/, ([id]) => proposals.tryHere(id)],
    ['POST', /^\/api\/workshop\/proposals\/([\w]+)\/adopt$/, ([id]) => proposals.adopt(id)],
    ['POST', /^\/api\/workshop\/proposals\/([\w]+)\/decline$/, ([id], body) => proposals.decline(id, String(body?.reason ?? ''))],
    ['DELETE', /^\/api\/workshop\/proposals\/([\w]+)$/, ([id]) => proposals.withdraw(id)],
    ['POST', /^\/api\/workshop\/withdraw$/, (_, body) => publisher.withdraw(body ?? {})],
    ['POST', /^\/api\/workshop\/appeal$/, (_, body) => workshopBackend.appeal({ ...(body?.submission ? { submission: String(body.submission) } : { itemId: String(body?.itemId ?? '') }), text: String(body?.text ?? '').slice(0, 2000) })],
    ['GET', /^\/api\/workshop\/notices$/, () => workshopBackend.notices()],
    ['POST', /^\/api\/workshop\/notices\/read$/, (_, body) => workshopBackend.readNotices(body?.all === true ? 'all' : Array.isArray(body?.ids) ? body.ids.map(String) : [])],
  ]
}
