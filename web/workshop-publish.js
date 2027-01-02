// 发布到工坊 (plans/19 第七节 1): a card (its ⋯) or a content pack (工坊 → 我的发布) handed in for review, in five steps:
//   检查     the program's 检查这张卡 (free, no model): an error stops here
//   用到什么  (an extension) what it uses and why, and where it connects: from its manifest.json, put right here
//   脚本     what the card's code can do; each of 自己发送 / 调用模型 / 联网 needs a line of why
//   信息     name, summary, tags, 分级 and 分区 (required, no defaults), source and license, version and what changed, pictures,
//            and for a card what goes along (立绘、场景图… make it a 文件包)
//   声明     the declaration; 18+ adds the 成人投稿说明
//   提交     to the backend (logged in), or 只导出文件 to hand in by other means
// One published before opens on 发布更新 instead (plans/44): one page with what changes each time (the version, 改了什么,
// what the new version can do more, the 素材 of a card) and the last version's 信息 as a line, 改一改… opening the steps
// with everything kept. The 声明, and the 18+ one line by line, are ticked there as ever.
// The server builds the 投稿 (server/workshop/publish.mjs): the file, the 投稿单 and the author key's signature.
import { t } from '/i18n.js'
import { inputQuery } from '/finger.js'
import { guideMark } from '/manual-links.js'
import { PART_TEXT, sizeText } from '/card-pack.js'
import { leftWords } from '/workshop-downloads.js'
import { captureLookPair } from '/look-capture.js'
import { moreLines, ZONE_NAMES } from '/workshop.js'
import { compareReleases } from '/shared/whatsnew.js'
import { ABILITIES, REASONED, abilityWords, declaredBy, wordsOf } from '/shared/abilities.js'
import { pluginNoteForAi } from '/shared/kit-links.js'
import { cropImage, drawCrop } from '/crop.js'
import { fitPicture, MAX_PREVIEWS, openPictures } from '/workshop-pictures.js'

const TYPE_NAMES = () => ({ card: t`角色卡`, preset: t`预设`, style: t`文风`, worldbook: t`世界书`, regex: t`正则集`, mod: t`mod`, palette: t`界面配色`, theme: t`主题`, look: t`状态栏外观`, genre: t`题材包`, plugin: t`插件`, extension: t`扩展` })
// The parts of a card a mod may bring (server/workshop/mods.mjs MOD_PARTS).
const MOD_PARTS = ['roster', 'sprites', 'scenes', 'cgs', 'stickers', 'rules', 'foes', 'skills']
const FIELD_NAMES = () => ({ description: t`描述`, personality: t`性格`, scenario: t`场景`, systemPrompt: t`系统提示`, postHistory: t`历史后指令`, depthPrompt: t`角色备注`, firstMes: t`第一条开场` })
/** One change 做成 mod found, in words. */
const changeText = change => ({
  'entry-add': () => t`加了设定「${change.title}」`,
  'entry-replace': () => t`改了设定「${change.title}」`,
  'entry-off': () => t`关掉了设定「${change.title}」`,
  'entry-gone': () => t`删掉了设定「${change.title}」（mod 里是把它关掉）`,
  'field-append': () => t`「${FIELD_NAMES()[change.title] ?? change.title}」后面加了一段`,
  'field-replace': () => t`改了「${FIELD_NAMES()[change.title] ?? change.title}」`,
  opening: () => t`加了开场「${change.title}」`,
  'regex-add': () => t`加了正则「${change.title}」`,
  'regex-replace': () => t`改了正则「${change.title}」`,
  'regex-off': () => t`关掉了正则「${change.title}」`,
  'script-add': () => t`加了脚本「${change.title}」`,
  'script-replace': () => t`改了脚本「${change.title}」`,
  'script-off': () => t`关掉了脚本「${change.title}」`,
  statusBar: () => t`换了状态栏`,
})[change.kind]?.() ?? change.kind
// The abilities an author writes why for (shared/abilities.js REASONED), as the page names them: { code: words }.
const ASKED = () => {
  const all = abilityWords({ t })
  return Object.fromEntries(REASONED.map(code => [code, wordsOf(code, all).words]))
}
const ADULT_PLEDGE = '2026-12-7'

/**
 * A picture made small for the grid: 480×360, as webp (png where the browser makes no webp). `rect`: the part the
 * player framed (crop.js); none: cropped to fill from the middle, as it always was.
 */
async function thumbOf(src, rect = null) {
  const image = new Image()
  image.src = src
  await image.decode()
  const canvas = rect ? await drawCrop(image, rect, 480, 360) : document.createElement('canvas')
  if (!rect) {
    canvas.width = 480
    canvas.height = 360
    const scale = Math.max(480 / image.naturalWidth, 360 / image.naturalHeight)
    const w = image.naturalWidth * scale
    const h = image.naturalHeight * scale
    canvas.getContext('2d').drawImage(image, (480 - w) / 2, (360 - h) / 2, w, h)
  }
  const webp = canvas.toDataURL('image/webp', 0.86)
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png')
}

/** The framed part of a picture (a file, or a data URL) at its own size, in its own format (PNG, JPG or WebP; quality 0.92). */
async function croppedFile(source, rect) {
  const url = typeof source === 'string' ? source : URL.createObjectURL(source)
  const canvas = await drawCrop(url, rect, rect.w, rect.h)
  const was = typeof source === 'string' ? /^data:([^;,]+)/.exec(source)?.[1] : source.type
  const type = ['image/png', 'image/jpeg', 'image/webp'].includes(was) ? was : 'image/png'
  const blob = await new Promise(resolve => canvas.toBlob(resolve, type, 0.92))
  if (!blob) throw new Error(t`这张图读不了，换一张试试`)
  return blob
}

const fileAsDataUrl = file => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result)
  reader.onerror = reject
  reader.readAsDataURL(file)
})

/**
 * @param openAccount - opens 工坊 → 我的发布 (to set the 作者短名).
 * @param login - (then) → the workshop's login over this window, then `then` (workshop.js askLogin).
 * @param saveUrl - (path, name) saves a file the server made (the phone app has its own way).
 * @param setAside - (plugin id, 'off' | 'remove') the old copy of a plugin once its new one took its record over.
 */
export function initPublish({ api, el, toast, guard, openAccount, saveUrl, login = () => openAccount(), setAside = async () => {}, copyText = text => navigator.clipboard.writeText(String(text)), appVersion = () => '' }) {
  let dialog = null

  function close() {
    dialog?.close()
    dialog?.remove()
    dialog = null
  }

  const RATINGS_SHOWN = ['all', '15', '18']
  // `adopt` (共同更新): an update someone handed in, adopted: its version and 改了什么 filled in, its sender among the 贡献者
  // (once), and the 投稿单 naming it ({ proposal: { id, by }, version, changes, credit }).
  // `fresh` (选文件更新): the version the file just put in says it is.
  async function open({ type, localId, avatar = null, adopt = null, fresh = null }) {
    close()
    dialog = el('dialog', { class: 'dialog forge-dialog workshop-dialog ws-publish' })
    // Its own window only: closed and another opened at once (接上 opens the page again), the close comes after.
    const box = dialog
    box.addEventListener('close', () => box.remove())
    document.body.append(dialog)
    dialog.showModal()
    dialog.append(el('p', { class: 'ws-empty', text: t`正在检查…` }))
    let prep
    try {
      prep = await api('/api/workshop/publish/prepare', { method: 'POST', body: { type, localId } })
    } catch (error) {
      if (dialog !== box || !box.open) return
      box.replaceChildren(el('div', { class: 'ws-body' }, [el('p', { class: 'ws-note bad', text: error.message }), el('button', { type: 'button', class: 'btn', text: t`关闭`, onclick: close })]))
      return
    }
    if (dialog !== box || !box.open) return
    // 扩展: the words for what one uses, loaded for one only.
    const uses = prep.extension ? await Promise.all([import('/shared/extension-access.js'), import('/extension-uses.js')]).then(([access, page]) => ({ ...access, ...page })) : null
    // A card's 素材 (a mod's pictures and rules). Not read (`failed`: why): said, to read again, never taken for none.
    let parts = { parts: [] }
    const readParts = async () => {
      if (type !== 'card' && type !== 'mod') return
      const got = await api(`/api/cards/${localId}/pack`).catch(error => ({ parts: [], failed: error.message || String(error) }))
      // A mod brings pictures and rules, not the card's other settings. 附带文件 are not taken in yet: said (filesLeft).
      parts = { ...got, filesLeft: (got.parts ?? []).some(part => part.key === 'files'), parts: (got.parts ?? []).filter(part => part.key !== 'files' && (type !== 'mod' || MOD_PARTS.includes(part.key))) }
    }
    await readParts()
    if (dialog !== box || !box.open) return
    const before = prep.before?.info ?? {}
    const state = {
      step: 0,
      info: {
        slug: prep.before ? prep.before.itemId.split('.').slice(1).join('.') : '',
        // A mod is named by its author: the card's own name would read as the card.
        name: before.name ?? (type === 'mod' ? '' : prep.label ?? ''),
        // The words the item has online, where a review (or another device) changed them since they were filled in here (introNote).
        summary: prep.before?.intro?.summary ?? before.summary ?? '',
        description: prep.before?.intro?.description ?? before.description ?? '',
        version: prep.nextVersion,
        // A new version: the last one's 分级 and 分区 picked, to change (深渊区 only while it is open).
        rating: RATINGS_SHOWN.includes(before.rating) ? before.rating : '',
        zone: before.zone && (before.zone !== 'abyss' || prep.abyssOpen) ? before.zone : '',
        ratingWhy: before.ratingWhy ?? [],
        tags: before.tags ?? [],
        language: before.language ?? 'zh',
        terms: before.terms ?? { repost: null, remix: null, credit: null, source: '', basedOn: '' },
        // 贡献者: the last version's, to change (a copy: what is typed here is not the record until it is sent).
        credits: Array.isArray(before.credits) ? before.credits.map(one => ({ name: one?.name ?? '', role: one?.role ?? '', handle: one?.handle ?? '' })) : [],
        scriptsWhy: { ...(before.scriptsWhy ?? {}) },
        changes: prep.changes || '',
        requiresItems: before.requiresItems ?? [],
        conflicts: before.conflicts ?? [],
        // A card: others may make mods for it. A mod: the versions of its card it is for.
        mods: before.mods ?? true,
        // An extension: { code: why } and addresses, as its manifest.json has them; what is changed here goes into the file.
        ...(prep.extension ? { access: { ...prep.extension.access }, hosts: [...prep.extension.hosts], accessNote: before.accessNote ?? '' } : {}),
        forVersion: before.forVersion ?? (prep.mod ? `>=${prep.mod.for.version}` : ''),
      },
      parts: [],
      leave: [],
      thumb: null,
      previews: [],
      pledge: { ownWork: false, adult: null },
      // The 成人投稿说明's lines ticked so far (by their words), while this window is open: kept through 改一改… and back.
      adultTicked: new Set(),
      adultLines: '',
      contact: '',
      handle: prep.handle,
      proposal: null,
      // 发布更新: the steps or the one page; the 投稿 of it waiting for review ({ id, version }), once the backend said.
      view: 'steps',
      queued: null,
      sent: null,
      changesAsked: false,
      // What 提交 handed in ({ submission, item }): the page says so, drawn again or not, and does not hand it in twice.
      done: null,
    }
    // A card's 素材: those of the last version, ticked again (the ones it still has). A record from before they were kept
    // says nothing: the player chooses once, none is never taken for none. Not read: nothing chosen until they are.
    const has = key => (parts.parts ?? []).some(part => part.key === key)
    const lastParts = prep.before?.parts ?? null
    const askParts = () => type === 'card' && Boolean(prep.before) && lastParts === null && parts.parts.length > 0
    let partsGone = []
    const settleParts = () => {
      state.parts = lastParts && !parts.failed ? lastParts.filter(has) : []
      partsGone = parts.failed ? [] : (lastParts ?? []).filter(key => !has(key))
      state.partsChosen = type !== 'card' || (!parts.failed && !askParts())
    }
    settleParts()
    const partsWords = () => (parts.failed ? t`读不到这张卡的素材：点「重新读取」再试` : t`先选这次带不带素材`)
    if (fresh?.version && prep.before && compareReleases(fresh.version, prep.before.version) > 0) state.info.version = fresh.version
    if (adopt?.proposal?.id) {
      state.proposal = adopt.proposal
      if (adopt.version) state.info.version = adopt.version
      if (adopt.changes) state.info.changes = String(adopt.changes).slice(0, 600)
      const credit = adopt.credit
      if (credit?.handle && !state.info.credits.some(one => one.handle === credit.handle) && state.info.credits.length < 10) state.info.credits.push({ name: credit.name || credit.handle, role: credit.role || '', handle: credit.handle })
    }
    // A new version starts with the last one's thumbnail and previews (沿用上一版: kept here, or a source's cached ones),
    // to change or take away; a first one (a card) with its picture.
    const last = prep.lastPictures
    if (last?.thumb || last?.previews?.length) {
      state.thumb = last.thumb ?? null
      state.previews = [...(last.previews ?? [])]
      state.last = { thumb: state.thumb, previews: [...state.previews] }
    }
    if (!state.thumb && avatar) state.thumb = await thumbOf(avatar).catch(() => null)
    // Not logged in: the login over this window; once in, the step is drawn again as logged in (用户 2026-12-06).
    const signIn = () => login(async () => {
      const fresh = await api('/api/workshop/publish/prepare', { method: 'POST', body: { type, localId } })
      prep.loggedIn = fresh.loggedIn
      prep.handle = fresh.handle
      state.handle = fresh.handle || state.handle
      redraw()
      readQueued()
    })
    // Which introduction is in: the one online, or the one filled in here last. What is changed in one is kept with it.
    const intros = prep.before?.intro ? { online: prep.before.intro, mine: { summary: before.summary ?? '', description: before.description ?? '' } } : null
    let introFrom = 'online'
    const introNote = () => intros && el('div', { class: 'ws-note row ws-intro-note' }, [
      el('span', { text: introFrom === 'online' ? t`简介和详细介绍用的是线上的，和你上次在这里填的不一样（可能是审核时改过）。` : t`简介和详细介绍用的是你上次在这里填的，和线上的不一样。` }),
      el('button', { type: 'button', class: 'btn small', text: introFrom === 'online' ? t`换回我上次填的` : t`改用线上的`, onclick: () => {
        intros[introFrom] = { summary: state.info.summary, description: state.info.description }
        introFrom = introFrom === 'online' ? 'mine' : 'online'
        Object.assign(state.info, intros[introFrom])
        redraw()
      } }),
    ])
    const signInOr = () => (prep.loggedIn ? (close(), openAccount()) : signIn())
    // 接上 (the user, 2026-12-10): published from here before under an item since gone (deleted, imported again), this
    // one takes its record over; the page opens again as that work's next version (its form, its pictures, version +1).
    const relinkTo = guard(async (target, move = false) => {
      await api('/api/workshop/publish/relink', { method: 'POST', body: { type, localId, itemId: target.itemId, move } })
      toast(t`接上了：这次是「${target.itemId}」的新版本`)
      await open({ type, localId, avatar })
    })
    /** At the top of the first step: published records this may be the next version of (orphans: their item is gone). */
    function relinkBlock() {
      const asked = prep.before || state.notRelink ? [] : prep.relink ?? []
      if (!asked.length) return null
      const yes = one => el('button', { type: 'button', class: 'btn primary ws-relink-yes', text: t`是，接着发新版本`, onclick: () => relinkTo(one) })
      const no = el('button', { type: 'button', class: 'btn ghost ws-relink-no', text: t`不是，当新作品`, onclick: () => { state.notRelink = true; go(state.step) } })
      const question = one => t`这是不是投过的「${one.name}」（${one.itemId} ${one.version}）的新版本？`
      return el('section', { class: 'ws-block ws-relink', role: 'group', 'aria-label': t`接上以前的发布` }, [
        ...(asked.length === 1
          ? [el('p', { class: 'ws-relink-q', text: question(asked[0]) })]
          : asked.map(one => el('div', { class: 'ws-relink-one' }, [el('p', { class: 'ws-relink-q', text: question(one) }), yes(one)]))),
        el('p', { class: 'hint', text: t`发布它的那一份已经不在这台设备上了（删掉了，或者重新导入过）。接上以后照上一版填好表单，版本号接着往上加，条目名不变。` }),
        el('div', { class: 'row ws-relink-actions' }, [asked.length === 1 ? yes(asked[0]) : null, no]),
      ])
    }
    /**
     * At the top too: one put in beside the old version of itself (plans/44 第二节 4), whose record is the old one's. Yes:
     * the record comes over, and the old copy of a plugin is switched off, uninstalled or left as the player says.
     */
    function sameBlock() {
      const asked = prep.before || state.notSame ? [] : prep.same ?? []
      if (!asked.length) return null
      let aside = 'off'
      const take = one => guard(async () => {
        await api('/api/workshop/publish/relink', { method: 'POST', body: { type, localId, itemId: one.itemId, move: true } })
        if (type === 'plugin' && aside !== 'keep') await setAside(one.localId, aside)
        toast(t`接上了：这次是「${one.itemId}」的新版本`)
        await open({ type, localId, avatar })
      })
      const yes = one => el('button', { type: 'button', class: 'btn primary ws-same-yes', text: t`是，发布更新`, onclick: take(one) })
      const question = one => (one.owner && one.owner !== one.name ? t`这是「${one.name}」（投过 ${one.version}，本机叫「${one.owner}」）的新版本吗？` : t`这是「${one.name}」（投过 ${one.version}）的新版本吗？`)
      const old = (value, label) => el('label', { class: 'check-row' }, [el('input', { type: 'radio', name: 'ws-aside', value, checked: value === aside, onchange: () => { aside = value } }), label])
      return el('section', { class: 'ws-block ws-relink ws-same', role: 'group', 'aria-label': t`接上以前的发布` }, [
        ...(asked.length === 1
          ? [el('p', { class: 'ws-relink-q', text: question(asked[0]) })]
          : asked.map(one => el('div', { class: 'ws-relink-one' }, [el('p', { class: 'ws-relink-q', text: question(one) }), yes(one)]))),
        el('p', { class: 'hint', text: t`选「是」，发布记录会从旧的那份挪过来，照上一版填好，只要写版本号和改了什么。` }),
        type === 'plugin' ? el('div', { class: 'ws-same-old', role: 'radiogroup', 'aria-label': t`旧的那份怎么办` }, [
          el('span', { class: 'ws-row-label', text: t`旧的那份：` }), old('off', t`关掉`), old('remove', t`卸载（它存的设置和数据一起删掉）`), old('keep', t`都留着`),
        ]) : null,
        el('div', { class: 'row ws-relink-actions' }, [
          asked.length === 1 ? yes(asked[0]) : null,
          el('button', { type: 'button', class: 'btn ghost ws-same-no', text: t`不是，当新作品`, onclick: guard(async () => {
            await api('/api/workshop/publish/not-same', { method: 'POST', body: { type, localId, itemIds: asked.map(one => one.itemId) } })
            state.notSame = true
            redraw()
          }) }),
        ]),
      ])
    }
    /** The 条目名 typed: one another record here has (the same type): 接上 when its item is gone, else whose it is. */
    const slugRecord = slug => {
      const want = String(slug ?? '').trim().toLowerCase()
      if (prep.before || !want) return null
      return (prep.others ?? []).find(one => {
        const [handle, ...rest] = one.itemId.split('.')
        return rest.join('.') === want && (!state.handle || handle === state.handle)
      }) ?? null
    }
    function slugNote(box) {
      const one = slugRecord(state.info.slug)
      if (!one) return box.replaceChildren()
      const owner = one.owner || one.name
      box.replaceChildren(one.orphan
        ? el('div', { class: 'ws-note warn ws-slug-taken' }, [
          el('p', { text: t`这个编号是投过的「${one.name}」（${one.itemId} ${one.version}）的，发布它的那一份已经不在这台设备上了。这是它的新版本吗？` }),
          el('button', { type: 'button', class: 'btn small primary ws-relink-yes', text: t`是，接着发新版本`, onclick: () => relinkTo(one) }),
        ])
        : el('div', { class: 'ws-note warn ws-slug-taken' }, [
          el('p', { text: type === 'card' || type === 'mod' ? t`这个编号已经是「${owner}」的，换个名字，或者把发布记录挪到这张` : t`这个编号已经是「${owner}」的，换个名字，或者把发布记录挪到这个` }),
          el('button', {
            type: 'button', class: 'btn small ws-relink-move', text: type === 'card' || type === 'mod' ? t`把发布记录挪到这张` : t`把发布记录挪到这个`,
            onclick: () => {
              const ask = type === 'card' || type === 'mod' ? t`把「${one.itemId}」的发布记录从「${owner}」挪到这张？以后「${owner}」再发布，就是一个新作品了。` : t`把「${one.itemId}」的发布记录从「${owner}」挪到这个？以后「${owner}」再发布，就是一个新作品了。`
              if (!confirm(ask)) return
              relinkTo(one, true)
            },
          }),
        ]))
    }
    // What the steps ask for that is not there: its name, or null. With all of it, 发布更新 is one page.
    const missingOf = info => (!info.name.trim() ? t`名字` : !info.summary.trim() ? t`一句话简介` : !/^[a-z0-9][a-z0-9-]{0,47}$/.test(info.slug) ? t`条目名` : !info.rating ? t`分级` : !info.zone ? t`分区` : !info.terms.source?.trim() ? t`来源` : ['repost', 'remix', 'credit'].some(key => typeof info.terms[key] !== 'boolean') ? t`许可` : null)
    /** What is not right about what an extension says it uses, in words, or null. */
    const accessProblem = () => {
      if (!prep.extension) return null
      const { access, hosts } = state.info
      const words = uses.accessWords({ t })
      const codes = uses.ACCESS.filter(code => access[code] !== undefined)
      if (!codes.length) return t`至少勾一项它会用到什么`
      const silent = codes.find(code => !access[code].trim())
      if (silent) return t`「${words[silent]}」要写一句为什么需要`
      if (access.net !== undefined && !hosts.length) return t`勾了联网，要写连接哪些地址`
      if (hosts.length && access.net === undefined) return t`写了要连接的地址，「联网」也要勾上`
      return null
    }
    const canUpdate = type !== 'mod' && Boolean(prep.before) && !missingOf(state.info) && !(prep.extension && accessProblem())
    const steps = [type === 'mod' ? modStep : checkStep, scriptsStep, accessStep, infoStep, pledgeStep, sendStep].filter(step => (step !== scriptsStep || prep.scripts) && (step !== accessStep || prep.extension))

    const title = type === 'mod' ? t`做成 mod：${prep.label}` : t`发布到工坊：${prep.label}`
    const head = () => el('header', { class: 'ws-head' }, [
      el('h2', { class: 'ws-title', text: title, 'data-phone': title }),
      guideMark('workshop'),
      el('nav', { class: 'ws-tabs' }, steps.map((step, i) => el('span', { class: `ws-step${i === state.step ? ' active' : ''}${i < state.step ? ' done' : ''}`, text: step.title() }))),
      el('div', { class: 'ws-tools' }, [el('button', { type: 'button', class: 'btn small ghost ws-close', text: '×', title: t`关闭`, 'aria-label': t`关闭`, onclick: close })]),
    ])
    const nav = ({ next = true, nextText = t`下一步`, ok = () => true } = {}) => el('div', { class: 'row ws-actions' }, [
      canUpdate ? el('button', { type: 'button', class: 'btn primary ws-back-update', text: t`改好了，回到发布更新`, onclick: () => showUpdate() }) : null,
      state.step > 0 ? el('button', { type: 'button', class: 'btn ghost', text: t`上一步`, onclick: () => go(state.step - 1) }) : null,
      next ? el('button', { type: 'button', class: canUpdate ? 'btn ghost' : 'btn primary', text: nextText, onclick: () => { if (ok()) go(state.step + 1) } }) : null,
    ])
    const redraw = () => (state.view === 'update' ? showUpdate() : go(state.step))
    // 共同更新: said on every step, as what is published is someone else's work the author adopts.
    const adoptingNote = () => (state.proposal ? el('p', { class: 'ws-note ws-adopting', text: t`采纳 @${state.proposal.by || '?'} 提交的更新：文件已经换成提交的版本。用你自己的钥匙签名发布，审核通过后提交标「已采纳」。` }) : null)
    function go(step) {
      state.view = 'steps'
      state.step = step
      if (dialog !== box || !box.open) return
      box.replaceChildren(head(), el('div', { class: 'ws-body' }, [adoptingNote(), el('div', { class: 'ws-preview' }, steps[step]())]))
    }

    // ── 检查 ──
    function checkStep() {
      return [
        sameBlock(),
        relinkBlock(),
        el('h2', { text: t`检查` }),
        prep.capacity ? el('pre', { class: 'hint', style: 'white-space:pre-wrap', text: prep.capacity.text }) : null,
        prep.errors.length
          ? el('div', { class: 'ws-block' }, [el('h3', { class: 'bad', text: t`有 ${prep.errors.length} 个错误，修好才能发布` }), el('ul', { class: 'ws-blocks' }, prep.errors.map(item => el('li', { text: item.why ? t`${item.title}：${item.why}` : item.title })))])
          : el('p', { class: 'ws-note', text: type === 'card' ? t`「检查这张卡」没有发现错误。` : prep.capacity ? t`已检查插件容量。` : prep.extension ? t`程序没发现不能收的地方。代码由人来读：自己写的 ${prep.extension.lines} 行，审核时会全部读完，所以比别的种类慢。` : t`内容包不用检查。` }),
        prep.warnings.length ? el('div', { class: 'ws-block' }, [el('h3', { text: t`提醒（可以继续）` }), el('ul', {}, prep.warnings.map(item => el('li', { text: prep.extension && item.why ? t`${item.title}。${item.why}` : item.title })))]) : null,
        el('div', { class: 'ws-block' }, [
          el('h3', { text: t`作者` }),
          prep.loggedIn
            ? el('p', { text: prep.handle ? t`以「${prep.handle}」的身份发布。条目编号会是「${prep.handle}.条目名」，定了不改。` : t`还没有设作者短名：先到「我的发布」里设好。` })
            : el('p', { text: t`还没有登录。可以先登录再发布，也可以只导出文件、交给站长。` }),
          prep.loggedIn && prep.handle ? null : el('button', { type: 'button', class: 'btn small', text: prep.loggedIn ? t`去设作者短名` : t`去登录`, onclick: signInOr }),
        ]),
        prep.before ? el('p', { class: 'muted small', text: t`这张以前发布过（${prep.before.itemId} ${prep.before.version}），这次是新版本。` }) : null,
        nav({ next: !prep.errors.length }),
      ]
    }

    // ── 做成 mod: what changed since the workshop installed the card, each to keep or leave out ──
    function authorBlock() {
      return el('div', { class: 'ws-block' }, [
        el('h3', { text: t`作者` }),
        prep.loggedIn
          ? el('p', { text: prep.handle ? t`以「${prep.handle}」的身份发布。条目编号会是「${prep.handle}.条目名」，定了不改。` : t`还没有设作者短名：先到「我的发布」里设好。` })
          : el('p', { text: t`还没有登录。可以先登录再发布，也可以只导出文件、交给站长。` }),
        prep.loggedIn && prep.handle ? null : el('button', { type: 'button', class: 'btn small', text: prep.loggedIn ? t`去设作者短名` : t`去登录`, onclick: signInOr }),
      ])
    }

    function modStep() {
      const changes = prep.mod.changes
      const kept = () => changes.filter(change => !state.leave.includes(change.key)).length + state.parts.length
      return [
        relinkBlock(),
        el('h2', { text: t`做成 mod` }),
        el('p', { class: 'muted', text: t`mod 是给某张卡做的扩展。程序拿你现在的卡和从工坊装的那一版比，找出下面这些改动；不想放进 mod 的取消勾选。发出去的只有这些改动，不会把整张卡带出去。` }),
        el('div', { class: 'ws-block ws-form' }, [
          el('h3', { text: t`给哪张卡` }),
          el('p', { text: t`「${prep.mod.for.name}」（${prep.mod.for.id}），你装的是 ${prep.mod.for.version}` }),
          el('label', { class: 'ws-field' }, [el('span', { text: t`适用的版本` }), el('input', { type: 'text', value: state.info.forVersion, maxlength: 40, placeholder: '>=1.0.0', oninput: event => { state.info.forVersion = event.target.value.trim() } }), el('span', { class: 'hint', text: t`写成 >=1.0.0 这样；空着就是各个版本都适用。原卡更新到不适用的版本时，玩家那里的 mod 会先停着。` })]),
        ]),
        el('div', { class: 'ws-block' }, [
          el('h3', { text: t`改动（${changes.length}）` }),
          changes.length ? null : el('p', { class: 'muted', text: t`文字上和装的那一版没有差别。可以只带下面的图片。` }),
          ...changes.map(change => el('label', { class: 'check-row' }, [
            el('input', { type: 'checkbox', checked: !state.leave.includes(change.key), onchange: event => { state.leave = event.target.checked ? state.leave.filter(key => key !== change.key) : [...state.leave, change.key] } }),
            el('span', {}, [changeText(change), change.detail ? el('span', { class: 'muted small', text: ` —— ${change.detail}` }) : null]),
          ])),
          prep.mod.notes.includes('opening-removed') ? el('p', { class: 'hint', text: t`你删掉了原卡的开场：mod 只能加开场、不能删，这一处不会进 mod。` }) : null,
        ]),
        parts.parts?.length ? el('div', { class: 'ws-block ws-form' }, [
          el('h3', { text: t`带上图片和规则（可以不带）` }),
          el('p', { class: 'hint', text: t`勾了的会整类带上；和原卡同名的，玩家那里以 mod 的为准。mod 文件最大 500 MB。` }),
          ...parts.parts.map(part => el('label', { class: 'check-row' }, [
            el('input', { type: 'checkbox', checked: state.parts.includes(part.key), onchange: event => { state.parts = event.target.checked ? [...state.parts, part.key] : state.parts.filter(key => key !== part.key) } }),
            t`${PART_TEXT()[part.key]?.[0] ?? part.key}（${part.count}，${sizeText(part.bytes)}）`,
          ])),
        ]) : null,
        authorBlock(),
        prep.before ? el('p', { class: 'muted small', text: t`这张卡的 mod 以前发布过（${prep.before.itemId} ${prep.before.version}），这次是新版本。` }) : null,
        nav({ ok: () => kept() > 0 || (toast(t`至少留一处改动，或者带上图片`), false) }),
      ]
    }

    // ── 脚本 ──
    const whyField = code => el('label', { class: 'ws-why' }, [ASKED()[code], el('input', { type: 'text', value: state.info.scriptsWhy[code] ?? '', maxlength: 300, oninput: event => { state.info.scriptsWhy[code] = event.target.value } })])
    // 复制给 AI 的说明 (plans/55 第四节): the plugin, this app, where the kit is; nothing of the player's.
    const aiNoteButton = () => el('button', { type: 'button', class: 'btn small ghost', text: t`复制给 AI 的说明`, title: t`复制一小段说明（插件名、应用版本、能力、最低版本、创作者工具包的地址），粘贴给你的编程助手。不含你的对话、Key 和数据`, onclick: guard(async () => {
      const words = abilityWords({ t })
      const note = api('/api/plugins').then(list => {
        const plugin = list.find(one => one.id === localId) ?? { name: state.info.name ?? '' }
        return pluginNoteForAi({ t }, { ...plugin, uses: prep.scripts?.uses ?? declaredBy(plugin) }, appVersion(), Object.fromEntries(ABILITIES.map(code => [code, wordsOf(code, words).words])))
      })
      await copyText(note)
      toast(t`已复制：粘贴给你的编程助手`)
    }) })
    function scriptsStep() {
      const asked = (prep.scripts.uses ?? []).filter(code => ASKED()[code])
      return [
        el('h2', { text: t`脚本` }),
        el('p', { text: t`程序在卡里读到 ${prep.scripts.count} 段会运行的代码。` }),
        prep.scripts.remote ? el('p', { class: 'ws-note bad', text: t`有从网上加载代码的脚本：官方的工坊不收。把代码放进卡里，或者投到第三方源。` }) : null,
        prep.scripts.hosts.length ? el('p', { class: 'muted', text: t`会连接：${prep.scripts.hosts.join(t`、`)}。装上以后联网请求只能发到这些地址。` }) : null,
        asked.length ? el('p', { text: t`下面这几项要写一句为什么需要，玩家装之前会看到：` }) : el('p', { class: 'muted', text: t`没有要写理由的能力。` }),
        ...asked.map(whyField),
        type === 'plugin' ? aiNoteButton() : null,
        nav({ next: !prep.scripts.remote, ok: () => asked.every(code => (state.info.scriptsWhy[code] ?? '').trim()) || (toast(t`每一项都写一句理由`), false) }),
      ]
    }

    // ── 用到什么 (扩展) ──
    /** The places the program found something at, a few of them. */
    const placesText = places => (places.length > 4 ? t`${places.slice(0, 4).join(t`、`)} 等 ${places.length} 处` : places.join(t`、`))
    /** What it uses, each to tick with why; found in the code and not said is lit, with where. → the block, drawn in place. */
    function accessBlock() {
      const { info } = state
      const { found, foundHosts, reasons } = prep.extension
      const words = uses.accessWords({ t })
      const block = el('div', { class: 'ws-block ws-form ws-access' })
      const hosts = el('textarea', { rows: 2, class: 'ws-access-hosts', placeholder: 'example.com', 'aria-label': t`连接哪些地址`, oninput: event => { info.hosts = [...new Set(event.target.value.split(/[\s,，、]+/).map(uses.hostOf).filter(Boolean))] }, onchange: () => draw() })
      const row = code => {
        const on = info.access[code] !== undefined
        const places = found[code] ?? []
        const why = el('input', { type: 'text', maxlength: 300, value: info.access[code] ?? '', placeholder: t`一句话写为什么需要，玩家装之前会看到`, 'aria-label': t`${words[code]}：为什么需要`, oninput: event => { info.access[code] = event.target.value } })
        return el('div', { class: 'ws-access-row', 'data-access': code }, [
          el('label', { class: 'check-row' }, [el('input', { type: 'checkbox', checked: on, onchange: event => {
            if (event.target.checked) info.access[code] = reasons[code] ?? ''
            else delete info.access[code]
            draw()
            block.querySelector(`[data-access="${code}"] input[type=${event.target.checked ? 'text' : 'checkbox'}]`)?.focus()
          } }), words[code]]),
          on ? why : null,
          !on && places.length ? el('p', { class: 'ws-inst-note warn', text: t`代码里用到了：${placesText(places)}。补上，或者在下面说明` }) : null,
        ].filter(Boolean))
      }
      function draw() {
        hosts.value = info.hosts.join('\n')
        const missed = foundHosts.filter(one => !uses.hostListed(one.host, info.hosts))
        block.replaceChildren(...[
          ...uses.ACCESS.map(row),
          info.access.net !== undefined || info.hosts.length || missed.length ? el('div', { class: 'ws-field' }, [el('span', { text: t`连接哪些地址（一行一个）` }), hosts]) : null,
          ...missed.map(one => el('p', { class: 'ws-inst-note warn' }, [
            t`代码里有 ${one.host}：${placesText(one.where)} `,
            el('button', { type: 'button', class: 'btn small', text: t`加上`, onclick: () => {
              info.hosts = [...info.hosts, one.host].sort()
              info.access.net = info.access.net ?? reasons.net ?? ''
              draw()
            } }),
          ])),
        ].filter(Boolean))
      }
      draw()
      return block
    }
    function accessStep() {
      const note = el('textarea', { rows: 3, maxlength: 600, placeholder: t`比如：index.js 第 40 行的 eval 只算玩家自己写的公式`, oninput: event => { state.info.accessNote = event.target.value } })
      note.value = state.info.accessNote
      return [
        el('h2', { text: t`它会用到什么` }),
        el('p', { text: t`照实勾选，各写一句为什么。玩家装之前看得到，审核时会对着代码核实。这里改的会写进投稿文件的 manifest.json。` }),
        accessBlock(),
        el('div', { class: 'ws-block ws-form' }, [el('label', { class: 'ws-field' }, [
          el('span', { text: t`给审核的人的说明（可以不填）` }), note,
          el('span', { class: 'hint', text: t`标出来的地方为什么要那样写、源码对应哪个提交，写在这里。只有审核的人看得到。` }),
        ])]),
        nav({ ok: () => { const wrong = accessProblem(); if (wrong) toast(wrong); return !wrong } }),
      ]
    }

    /** A card's 素材 to tick. Ticked or not here, they are chosen (发布更新 asks of a record that does not say). */
    const partRows = () => [...parts.parts.map(part => el('label', { class: 'check-row' }, [
      el('input', { type: 'checkbox', checked: state.parts.includes(part.key), onchange: event => {
        state.parts = event.target.checked ? [...state.parts, part.key] : state.parts.filter(key => key !== part.key)
        state.partsChosen = !askParts() || state.parts.length > 0
      } }),
      t`${PART_TEXT()[part.key]?.[0] ?? part.key}（${part.count}，${sizeText(part.bytes)}）`,
    ])), parts.filesLeft ? el('p', { class: 'hint', text: t`这张卡的附带文件（模型、声音等）还不能投到工坊，这次不会带上。` }) : null].filter(Boolean)
    /** Only the card, or with those ticked: asked of a record that does not say (askParts), on 发布更新 and in the steps. */
    const partsPick = () => {
      const rows = el('div', { class: 'ws-form', hidden: !state.parts.length }, partRows())
      const pick = (value, label) => el('label', { class: 'check-row' }, [el('input', { type: 'radio', name: 'ws-parts', value, checked: state.partsChosen && (value === 'with') === state.parts.length > 0, onchange: () => {
        rows.hidden = value !== 'with'
        if (value === 'with') state.partsChosen = state.parts.length > 0
        else {
          state.parts = []
          state.partsChosen = true
          for (const input of rows.querySelectorAll('input')) input.checked = false
        }
      } }), label])
      return [pick('only', t`只发卡本身`), pick('with', t`带上下面勾选的`), rows]
    }
    /** The 素材 not read: said, with 重新读取. */
    const partsFailed = () => el('div', { class: 'ws-note warn ws-parts-failed', role: 'alert' }, [
      el('p', { text: t`读不到这张卡的素材（${parts.failed}），不知道这次该带哪些。` }),
      el('button', { type: 'button', class: 'btn small ws-parts-retry', text: t`重新读取`, onclick: guard(async () => {
        await readParts()
        settleParts()
        redraw()
      }) }),
    ])

    // ── 信息 ──
    function infoStep() {
      const info = state.info
      const field = (label, input, hint) => el('label', { class: 'ws-field' }, [el('span', { text: label }), input, hint ? el('span', { class: 'hint', text: hint }) : null])
      const text = (key, attrs = {}) => el('input', { type: 'text', value: info[key] ?? '', ...attrs, oninput: event => { info[key] = event.target.value } })
      const area = (key, attrs = {}) => el('textarea', { rows: 4, ...attrs, oninput: event => { info[key] = event.target.value } }, [])
      // 贡献者: a row a person (名字, 做了什么, 工坊短名), added and taken away here; drawn again in place, so what is typed in
      // the other fields stays.
      const creditRows = el('div', { class: 'ws-credits' })
      const addCredit = el('button', { type: 'button', class: 'btn small', text: t`加一位`, onclick: () => {
        info.credits.push({ name: '', role: '', handle: '' })
        drawCredits()
        creditRows.querySelector('.ws-credit:last-child input')?.focus()
      } })
      function drawCredits() {
        creditRows.replaceChildren(...info.credits.map((one, i) => el('div', { class: 'ws-credit' }, [
          el('input', { type: 'text', value: one.name, maxlength: 30, placeholder: t`名字`, 'aria-label': t`第 ${i + 1} 位贡献者的名字`, oninput: event => { one.name = event.target.value } }),
          el('input', { type: 'text', value: one.role, maxlength: 30, placeholder: t`做了什么，比如：牌堆扩充`, 'aria-label': t`第 ${i + 1} 位贡献者做了什么`, oninput: event => { one.role = event.target.value } }),
          el('input', { type: 'text', value: one.handle, maxlength: 33, placeholder: t`工坊短名（可以不填）`, 'aria-label': t`第 ${i + 1} 位贡献者的工坊短名`, oninput: event => { one.handle = event.target.value.trim() } }),
          el('button', { type: 'button', class: 'btn small ghost', text: t`删`, title: t`删掉这一位`, onclick: () => { info.credits.splice(i, 1); drawCredits() } }),
        ])))
        addCredit.disabled = info.credits.length >= 10
      }
      drawCredits()
      const description = area('description', { maxlength: 2000 })
      description.value = info.description
      const changes = area('changes', { maxlength: 600, rows: 2 })
      changes.value = info.changes
      const radio = (name, value, label, checked, onchange) => el('label', { class: 'check-row' }, [el('input', { type: 'radio', name, value, checked, onchange }), label])
      const zoneNames = ZONE_NAMES()
      const zonesFor = rating => rating === '18' ? Object.keys(zoneNames).filter(zone => zone !== 'sfw') : rating ? ['sfw'] : []
      // 深渊区 not open yet: shown, greyed out, 暂未开放 (the server refuses it too).
      const closed = zone => zone === 'abyss' && prep.abyssOpen === false
      const zoneRadios = () => zonesFor(info.rating).map(zone => (closed(zone)
        ? el('label', { class: 'check-row muted', title: t`深渊区暂未开放` }, [el('input', { type: 'radio', name: 'zone', value: zone, disabled: true }), t`${zoneNames[zone]}（暂未开放）`])
        : radio('zone', zone, zoneNames[zone], info.zone === zone, () => { info.zone = zone; forgetAdult() })))
      const zones = el('div', { class: 'row', role: 'group', 'aria-label': t`分区（必选）` }, zoneRadios())
      // The pictures' rule under the pictures follows the rating (用户 2026-12-07: 18+ ones show no nudity either).
      const pictures = picturesBlock()
      const setRating = rating => {
        forgetAdult()
        info.rating = rating
        if (!zonesFor(rating).includes(info.zone)) info.zone = ''
        zones.replaceChildren(...zoneRadios())
        pictures.draw()
      }
      const yesNo = (key, label) => el('div', { class: 'ws-row' }, [
        el('span', { class: 'ws-row-label', text: label }),
        radio(`terms-${key}`, 'yes', t`可以`, info.terms[key] === true, () => { info.terms[key] = true }),
        radio(`terms-${key}`, 'no', t`不可以`, info.terms[key] === false, () => { info.terms[key] = false }),
      ])
      const slugBox = el('div', { class: 'ws-slug-box', 'aria-live': 'polite' })
      const slugInput = text('slug', { placeholder: 'yanhuiguan', disabled: Boolean(prep.before), maxlength: 48 })
      slugInput.addEventListener('input', () => slugNote(slugBox))
      slugNote(slugBox)
      return [
        el('h2', { text: t`填信息` }),
        el('div', { class: 'ws-block ws-form' }, [
          field(t`条目名`, slugInput, prep.before ? t`发布过的不能改` : t`小写字母、数字和连字符；编号会是「${state.handle || t`作者短名`}.条目名」，定了不改`),
          slugBox,
          field(t`名字`, text('name', { maxlength: 80 })),
          introNote(),
          field(t`一句话简介`, text('summary', { maxlength: 200 })),
          field(t`详细介绍`, description),
          field(t`标签`, el('input', { type: 'text', value: info.tags.join(' '), oninput: event => { info.tags = event.target.value.split(/[\s,，、]+/).filter(Boolean).slice(0, 8) } }), t`用空格隔开，最多 8 个`),
          field(t`版本`, text('version', { maxlength: 40, disabled: Boolean(prep.extension) }), prep.extension ? t`就是 manifest.json 里的 release` : undefined),
          prep.before ? field(t`这次改了什么`, changes) : null,
        ]),
        el('div', { class: 'ws-block ws-form' }, [
          el('h3', { text: t`分级（必选）` }),
          el('div', { class: 'row' }, [
            radio('rating', 'all', t`全年龄`, info.rating === 'all', () => setRating('all')),
            radio('rating', '15', t`15+（有部分轻微暴力、恐怖等描写，但不露骨）`, info.rating === '15', () => setRating('15')),
            radio('rating', '18', t`18+（露骨的性描写）`, info.rating === '18', () => setRating('18')),
          ]),
          field(t`分级的原因`, el('input', { type: 'text', value: info.ratingWhy.join(' '), oninput: event => { info.ratingWhy = event.target.value.split(/[\s,，、]+/).filter(Boolean).slice(0, 6) } }), t`比如：暴力 恐怖。全年龄可以不写`),
          el('h3', { text: t`分区（必选）` }),
          zones,
        ]),
        el('div', { class: 'ws-block ws-form' }, [
          el('h3', { text: t`来源和许可（必填）` }),
          field(t`来源`, el('input', { type: 'text', value: info.terms.source ?? '', placeholder: t`原创 / 同人：原作名 / 获授权转载`, oninput: event => { info.terms.source = event.target.value } })),
          yesNo('repost', t`能否转载`),
          yesNo('remix', t`能否改编`),
          el('div', { class: 'ws-row' }, [
            el('span', { class: 'ws-row-label', text: t`署名` }),
            radio('terms-credit', 'yes', t`转载或改编要署名`, info.terms.credit === true, () => { info.terms.credit = true }),
            radio('terms-credit', 'no', t`不用`, info.terms.credit === false, () => { info.terms.credit = false }),
          ]),
          field(t`改编自（工坊里的条目编号，可以不填）`, el('input', { type: 'text', value: info.terms.basedOn ?? '', oninput: event => { info.terms.basedOn = event.target.value.trim() } })),
          type === 'card' ? el('label', { class: 'check-row' }, [el('input', { type: 'checkbox', checked: info.mods !== false, onchange: event => { info.mods = event.target.checked } }), t`接受别人给这张卡做 mod（还要「能否改编」选可以）`]) : null,
        ]),
        el('div', { class: 'ws-block ws-form' }, [
          el('h3', { text: t`贡献者（可以不填）` }),
          el('p', { class: 'hint', text: t`帮过忙的人，一行一位，最多 10 位。详情页上会写「贡献者：名字（做了什么）」；填了工坊短名的，名字能点到他的作者主页。不会出现在他们自己的主页上，也不算他们的人气。` }),
          creditRows,
          addCredit,
        ]),
        pictures.block,
        type === 'card' && (parts.parts.length || parts.failed) ? el('div', { class: 'ws-block ws-form ws-info-parts' }, [
          el('h3', { text: t`带上素材（可以不带）` }),
          parts.failed ? partsFailed() : el('p', { class: 'hint', text: t`勾了就打成「文件包」，玩家装上时一起装好；不勾就只发卡本身（PNG）。文件包最大 500 MB。` }),
          ...(parts.failed ? [] : askParts() ? partsPick() : partRows()),
        ]) : null,
        nav({
          ok: () => {
            const missing = missingOf(info)
            if (missing) toast(t`还没填好：${missing}`)
            // An id published from here as something else: 接上 it or take another (the server refuses it too).
            else if (slugRecord(info.slug)) {
              toast(t`这个条目名已经发布过：接上它，或者换一个`)
              return false
            } else if (!state.partsChosen) {
              toast(partsWords())
              box.querySelector('.ws-info-parts')?.scrollIntoView({ block: 'center' })
              return false
            }
            return !missing
          },
        }),
      ]
    }

    // ── 图片 ──
    /**
     * The thumbnail and the previews, to add to, look at large, crop, order and take away: on 填信息 and on 发布更新 alike.
     * It draws itself again where it stands (what is typed beside it stays). → { block, draw }; `onChange`: after each.
     */
    function picturesBlock({ onChange = () => {} } = {}) {
      const info = state.info
      const pictureRule = () => (info.rating === '18' ? t`缩略图和预览图不能有裸露，18+ 也一样；不合格的会退回。` : t`缩略图和预览图按全年龄的标准：15+ 的作品也一样。`)
      const block = el('div', { class: 'ws-block ws-form ws-pictures-block' })
      // 沿用上一版: said while the picture is still the last version's.
      const reused = () => el('span', { class: 'ws-reused muted small', text: t`沿用上一版` })
      const changed = () => { draw(); onChange() }
      /** One more preview: over 2 MB made to fit, said when it cannot be. */
      const addPreview = async (file, name) => {
        const fits = await fitPicture(file).catch(() => null)
        if (!fits) return toast(t`「${name}」读不了，或者压不到 2 MB 以内，没有加`)
        if (state.previews.length < MAX_PREVIEWS) state.previews.push(await fileAsDataUrl(fits))
      }
      const picked = guard(async event => {
        const all = [...event.target.files]
        event.target.value = ''
        const room = MAX_PREVIEWS - state.previews.length
        const files = all.slice(0, room)
        // One picture: any shape, or as it is (the frame starts on the whole picture: left there, the file as it came).
        // Several: as they are, each with its own 裁切 after.
        if (files.length === 1) {
          const chosen = await cropImage(files[0], { whole: true, start: 'whole', title: t`裁切预览图` })
          if (!chosen) return
          await addPreview(chosen.whole || !chosen.moved ? files[0] : await croppedFile(files[0], chosen), files[0].name)
        } else for (const file of files) await addPreview(file, file.name)
        if (all.length > room) toast(t`预览图最多 ${MAX_PREVIEWS} 张，多出来的 ${all.length - room} 张没有加`)
        changed()
      })
      const cropAgain = i => guard(async () => {
        const src = state.previews[i]
        const chosen = await cropImage(src, { whole: true, start: 'whole', title: t`裁切预览图` })
        if (!chosen || chosen.whole || !chosen.moved) return
        const file = await fitPicture(await croppedFile(src, chosen))
        if (!file) return
        // The same one still there (the page may have been changed under the crop window).
        const at = state.previews.indexOf(src)
        if (at < 0) return
        state.previews[at] = await fileAsDataUrl(file)
        changed()
      })
      const move = i => {
        [state.previews[i - 1], state.previews[i]] = [state.previews[i], state.previews[i - 1]]
        changed()
        block.querySelectorAll('.ws-preview-one')[i - 1]?.querySelector('.ws-preview-move, .ws-preview-crop')?.focus()
      }
      const previewOne = (src, i) => el('span', { class: 'ws-preview-one' }, [
        el('button', { type: 'button', class: 'ws-preview-open', 'aria-label': t`看第 ${i + 1} 张预览图的大图`, onclick: () => openPictures({ el, sources: state.previews, at: i, title: info.name }) }, [el('img', { src, alt: '' })]),
        el('button', { type: 'button', class: 'ws-preview-drop', title: t`去掉这张`, 'aria-label': t`去掉这张`, text: '×', onclick: () => { state.previews.splice(i, 1); changed() } }),
        el('span', { class: 'ws-preview-tools' }, [
          i ? el('button', { type: 'button', class: 'btn small ghost ws-preview-move', text: t`往前挪`, onclick: () => move(i) }) : null,
          el('button', { type: 'button', class: 'btn small ghost ws-preview-crop', text: t`裁切`, onclick: cropAgain(i) }),
        ]),
      ])
      function draw() {
        const thumbReused = Boolean(state.last?.thumb) && state.thumb === state.last.thumb
        const previewsReused = Boolean(state.last?.previews.length) && state.previews.length === state.last.previews.length && state.previews.every((src, i) => src === state.last.previews[i])
        const full = state.previews.length >= MAX_PREVIEWS
        block.replaceChildren(...[
          el('h3', { text: t`图片` }),
          el('div', { class: 'row' }, [
            el('div', { class: 'ws-thumb small' }, state.thumb ? [el('img', { src: state.thumb, alt: '' })] : []),
            el('label', { class: 'btn small' }, [t`换缩略图`, el('input', {
              type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, onchange: guard(async event => {
                const file = event.target.files[0]
                event.target.value = ''
                if (!file) return
                // The player places the 4:3 frame (it starts where the automatic crop is; left there, the same picture).
                const src = URL.createObjectURL(file)
                const chosen = await cropImage(src, { aspect: 4 / 3, title: t`裁切缩略图（4:3）` })
                if (!chosen) return
                state.thumb = await thumbOf(src, chosen.moved ? chosen : null)
                changed()
              }),
            })]),
            thumbReused ? reused() : null,
            // A new version of one with a thumbnail: changed only. Sent without one, the review keeps the last one's
            // (the 投稿单 cannot say 「none」), so taking it away here would say what does not happen.
            state.thumb && !state.last?.thumb ? el('button', { type: 'button', class: 'btn small ghost ws-thumb-drop', text: t`去掉缩略图`, onclick: () => { state.thumb = null; changed() } }) : null,
            full ? el('span', { class: 'muted small', text: t`预览图已经有 ${MAX_PREVIEWS} 张，加满了` }) : el('label', { class: 'btn small ws-preview-add' }, [t`加预览图（${state.previews.length}/${MAX_PREVIEWS}）`, el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', multiple: true, hidden: true, onchange: picked })]),
          ]),
          el('p', { class: 'hint', text: t`预览图显示在详情页的简介下面，点开能看大图；一次可以选好几张，超过 2 MB 的自动压小。` }),
          el('p', { class: 'hint', text: pictureRule() }),
          state.last?.thumb ? el('p', { class: 'hint ws-thumb-kept', text: t`线上会一直有缩略图：要换就选新的` }) : null,
          // 状态栏外观: the program draws the look on a sample bar, a phone's width and a computer's (plans/19 第八节 4.2).
          type === 'look' ? el('button', {
            type: 'button', class: 'btn small', text: t`让程序截两张（手机宽、电脑宽）`, title: t`用一组示例数值把这套外观画在状态栏上截下来，每套外观的预览都这样画，看到的就是装上的样子`,
            onclick: guard(async event => {
              event.target.disabled = true
              try {
                const pair = await captureLookPair(el, await api(`/api/looks/${encodeURIComponent(localId)}/file`))
                state.previews = pair
                state.thumb = await thumbOf(pair[1])
                changed()
              } finally {
                event.target.disabled = false
              }
            }),
          }) : null,
          // 主题: the sample page wearing it, light, dark, the visual novel, a phone (web/theme-maker.js themeShots).
          type === 'theme' ? el('button', {
            type: 'button', class: 'btn small', text: t`让程序截图（界面、视觉小说、手机）`, title: t`用一页示例把这套主题穿上截下来，每套主题的预览都这样画，看到的就是装上的样子`,
            onclick: guard(async event => {
              event.target.disabled = true
              try {
                const { themeShots } = await import('/theme-maker.js')
                const shots = await themeShots(el, await api(`/api/themes/${encodeURIComponent(localId)}/file`))
                state.previews = shots
                state.thumb = await thumbOf(shots[0])
                changed()
              } finally {
                event.target.disabled = false
              }
            }),
          }) : null,
          state.previews.length ? el('div', { class: 'ws-previews ws-previews-edit' }, state.previews.map(previewOne)) : null,
          previewsReused ? el('p', { class: 'hint ws-previews-reused', text: t`预览图沿用上一版` }) : null,
          // All of the last version's taken away: the review keeps those (none sent says nothing).
          state.last?.previews.length && !state.previews.length ? el('p', { class: 'hint ws-previews-kept', text: t`一张都不留的话，线上会继续用上一版的预览图；要换就放新的` }) : null,
        ].filter(Boolean))
      }
      draw()
      return { block, draw }
    }

    // ── 声明 ──
    /** 分级 or 分区 changed: what was ticked was about the other; to tick again. */
    function forgetAdult() {
      state.adultTicked.clear()
      state.pledge.adult = null
    }
    /** The 声明, and for 18+ its own lines, each to tick: → { nodes, ok() }, on its step and on 发布更新 alike. */
    function pledgeBlocks() {
      const adult = state.info.rating === '18'
      const lines = [t`这是我自己的作品，或者我已经得到权利人的同意来发布它。`, t`我同意把它放在 CicaTavern 工坊里供其他人免费下载和使用。`, t`我填的分级是准确的。分级标低了，审核时会被改高或退回。`, t`审核通过后才会上架。违反收录规则的内容会被下架。`, t`我的头像会显示在所有地方，包括全年龄的页面，所以头像不用露骨的图。`]
      const adultLines = [t`作品里的角色都是成年人，外观也是成年人；不含真实存在的人。`, t`禁止上传无码内容，以及任何涉及真人的色情内容。`, t`缩略图和预览图不能有裸露（18+ 作品也一样）。`, t`卡和文件包里的图露出性器官的地方必须已经打码，用不透明的码盖住，不能是半透明或细线。`, t`我知道成人向作品只出现在成人源里，只有主动打开成人内容并确认成年的人看得到。`, ...(state.info.zone === 'abyss' ? [t`深渊区的作品只给额外确认过的人看：打开成人内容之后，还要在「源」里单独再确认一次才看得到，缩略图一律打码。`] : []), t`我所在地区的法律可能限制制作或传播这类内容。发布由我自己决定，责任由我自己承担。`, t`违反以上任何一条，作品会被下架。`]
      const box = el('input', { type: 'checkbox', checked: state.pledge.ownWork, onchange: event => { state.pledge.ownWork = event.target.checked } })
      // Other lines than were ticked: none of them counts.
      if (state.adultLines !== adultLines.join('\n')) forgetAdult()
      state.adultLines = adultLines.join('\n')
      const adultBoxes = adultLines.map(line => el('input', { type: 'checkbox', checked: state.adultTicked.has(line), onchange: event => {
        if (event.target.checked) return state.adultTicked.add(line)
        state.adultTicked.delete(line)
        state.pledge.adult = null
      } }))
      const nodes = [
        el('div', { class: 'ws-block ws-pledge' }, [el('ul', {}, lines.map(line => el('li', { text: line }))), el('label', { class: 'check-row' }, [box, t`我已读过并同意以上几条`])]),
        adult ? el('div', { class: 'ws-block ws-pledge-adult' }, [el('h3', { text: t`成人投稿说明（逐条勾选）` }), ...adultLines.map((line, i) => el('label', { class: 'check-row' }, [adultBoxes[i], line]))]) : null,
      ].filter(Boolean)
      const ok = () => {
        if (!state.pledge.ownWork) return toast(t`先勾选同意`), box.focus(), false
        const left = adult ? adultBoxes.find(input => !input.checked) : null
        if (left) return toast(t`成人投稿说明要逐条勾选`), left.focus(), false
        state.pledge.adult = adult ? ADULT_PLEDGE : null
        return true
      }
      return { nodes, ok }
    }

    function pledgeStep() {
      const { nodes, ok } = pledgeBlocks()
      return [el('h2', { text: t`声明` }), ...nodes, nav({ ok })]
    }

    // ── 提交 ──
    /**
     * What hands it in: the 联系方式 field, the 提交 button, 只导出文件, and where what came of it is said; on the last step
     * and on 发布更新 alike. `ready()`: whether it may go (it says what is missing itself).
     */
    function sendParts({ ready = () => true } = {}) {
      const request = () => ({ type, localId, info: state.info, parts: state.parts, leave: state.leave, thumb: state.thumb, previews: state.previews, pledge: state.pledge, contact: state.contact, ...(state.proposal ? { proposal: { id: state.proposal.id } } : {}), ...(state.queued ? { replaceQueued: state.queued.id } : {}) })
      const contact = el('input', { type: 'text', placeholder: t`QQ、邮箱或 Discord（可以不填）`, value: state.contact, maxlength: 300, oninput: event => { state.contact = event.target.value } })
      // Whether to take the 素材 is asked of both ways to it (发布更新 and the steps), before what each asks itself.
      const allReady = () => ready() && (state.partsChosen || (toast(partsWords()), false))
      const doneNote = () => el('p', { class: 'ws-note ws-done', text: t`已经交上去了：${state.done.item.id} ${state.done.item.version}，在「我的发布」里看审核结果。一般几天内。` })
      const result = el('div', { 'aria-live': 'polite' }, state.done ? [doneNote()] : [])
      const handle = el('input', { type: 'text', placeholder: t`作者短名`, value: state.handle || '', maxlength: 32 })
      const exportButton = el('button', {
        type: 'button', class: 'btn ws-export-file', text: t`导出投稿文件`, onclick: guard(async () => {
          if (!allReady()) return
          const made = await api('/api/workshop/publish/export', { method: 'POST', body: { ...request(), handle: state.handle || handle.value.trim().toLowerCase() } })
          saveUrl(made.path, made.name)
          toast(t`已导出「${made.name}」（${sizeText(made.size)}）`)
        }),
      })
      // How far the upload is, by the button: a bar, how much of it, how fast and how long still, or that the network is
      // what it waits for (the user, 2026-12-23: eleven minutes of 正在上传… alone).
      const uploading = el('div', { class: 'ws-uploading', hidden: true })
      const uploadMeter = () => {
        const fill = el('span')
        const bar = el('div', { class: 'ws-task-bar', role: 'progressbar', 'aria-label': t`正在上传…`, 'aria-valuemin': '0', 'aria-valuemax': '100' }, [fill])
        const line = el('p', { class: 'muted small' })
        uploading.replaceChildren(bar, line)
        // The looks of the last SPAN_MS: the speed is over all of them, one look alone jumps about.
        const SPAN_MS = 12_000
        let looks = []
        return {
          /** What the server says of it now, or null while nothing goes up → the share gone up, 0 to 99. */
          look(progress) {
            uploading.hidden = !progress?.total
            if (!progress?.total) return null
            const { sent, total, retrying } = progress
            const at = Date.now()
            looks = [...looks.filter(one => at - one.at <= SPAN_MS), { at, sent }]
            const seconds = (at - looks[0].at) / 1000
            const rate = seconds >= 2 ? Math.max(0, sent - looks[0].sent) / seconds : 0
            const share = Math.min(99, Math.floor((sent / total) * 100))
            fill.style.width = `${share}%`
            bar.setAttribute('aria-valuenow', String(share))
            line.textContent = [
              `${sizeText(sent)} / ${sizeText(total)}`,
              rate > 0 ? `${sizeText(rate)}/s` : null,
              leftWords(total - sent, rate) || null,
              retrying ? t`网络断了一下，正在重传` : rate === 0 && seconds >= 10 && sent < total ? t`网络没有动静，再等一会儿会自动重传` : null,
            ].filter(Boolean).join(' · ')
            return share
          },
        }
      }
      const idle = () => (state.queued ? t`换成这一版提交` : t`提交审核`)
      // `replaceKey`: the player chose to give the account this device's new key (asked below, once).
      const send = async (button, replaceKey = false) => {
        button.disabled = true
        button.textContent = t`正在上传…`
        const meter = uploadMeter()
        // While it goes: what the server is doing (a big 文件包 is checked for a minute or more once all of it is there).
        let going = true
        const watch = setInterval(() => {
          api('/api/workshop/publish/stage').then(now => {
            if (!going) return
            const share = meter.look(now?.stage === 'uploading' ? now.progress : null)
            button.textContent = now?.stage === 'checking' ? t`服务器正在核对文件…` : now?.stage === 'swapping' ? t`正在换掉旧的那份…` : share === null ? t`正在上传…` : t`正在上传 ${share}%`
          }).catch(() => {})
        }, 1000)
        try {
          const done = await api('/api/workshop/publish/submit', { method: 'POST', body: { ...request(), ...(replaceKey ? { replaceKey: true } : {}) } }).finally(() => { going = false; clearInterval(watch); meter.look(null) })
          // Kept on the page: what it said of the last one (waiting, passed) is past, and 提交 stays done when drawn again.
          state.done = done
          state.queued = null
          state.sent = null
          drawState()
          result.replaceChildren(doneNote())
          button.textContent = t`已提交`
        } catch (error) {
          button.disabled = false
          // The account has a key and this device has another (or none): import the one in use, or take this one.
          if (error.needsConfirm && error.more?.replaceKey) {
            button.textContent = idle()
            result.replaceChildren(el('div', { class: 'ws-note warn ws-key-choice', role: 'alert' }, [
              el('p', { text: error.message }),
              el('div', { class: 'row ws-actions' }, [
                el('button', { type: 'button', class: 'btn primary', text: t`先去导入`, onclick: () => { close(); openAccount() } }),
                el('button', { type: 'button', class: 'btn', text: t`换成新钥匙并提交`, onclick: guard(() => send(button, true)) }),
              ]),
            ]))
            return
          }
          // One of it is waiting, and the page had not heard: the next press puts this one in its place.
          if (error.needsConfirm && error.more?.replaceQueued) {
            state.queued = error.more.replaceQueued
            button.textContent = idle()
            result.replaceChildren(el('p', { class: 'ws-note warn ws-queued-note', role: 'alert', text: queuedText() }))
            return
          }
          // The old one is taken back and the new one is not in: said as it is, and 提交 again does it.
          if (error.withdrawn) {
            state.queued = null
            state.sent = null
            drawState()
            button.textContent = t`重新提交`
            result.replaceChildren(el('p', { class: 'ws-note bad ws-withdrawn', role: 'alert', text: error.message }))
            return
          }
          button.textContent = idle()
          // Too big for the server (413), or the day's 投稿 used up (429: the words say until when): trying again now
          // does not help; the file goes to the site owner instead, one click away. Only what may pass later (the
          // network, the server's own trouble) says to try again.
          if (error.status === 413 || error.status === 429) {
            result.replaceChildren(el('div', { class: 'ws-note bad ws-too-big', role: 'alert' }, [
              el('p', { text: t`没交上去：${error.message}` }),
              el('button', { type: 'button', class: 'btn small', text: t`去导出投稿文件`, onclick: () => { exportButton.closest('details')?.setAttribute('open', ''); exportButton.scrollIntoView({ block: 'center' }); exportButton.focus() } }),
            ]))
            return
          }
          const later = !error.status || error.status >= 500
          result.replaceChildren(el('p', { class: 'ws-note bad', text: later ? t`没交上去：${error.message}。可以过一会儿再试，或者「只导出文件」交给站长。` : t`没交上去：${error.message}` }))
        }
      }
      const submit = el('button', {
        type: 'button', class: 'btn primary ws-submit', text: state.done ? t`已提交` : idle(), disabled: Boolean(state.done) || !(prep.loggedIn && prep.handle), onclick: guard(async event => {
          const button = event.currentTarget
          if (allReady()) await send(button)
        }),
      })
      const where = state.info.rating === '18' ? t`成人源` : t`普通源`
      return {
        submit,
        idle,
        block: el('div', { class: 'ws-block' }, [
          el('p', { class: 'ws-send-where', text: t`投到：${where}。审核通过后才会上架。` }),
          el('label', { class: 'ws-field' }, [el('span', { text: t`联系方式（只有审核的人看得到，审完就删）` }), contact]),
          el('div', { class: 'row ws-actions' }, [submit]),
          uploading,
          prep.loggedIn && prep.handle ? null : el('div', { class: 'row' }, [
            el('p', { class: 'hint', text: t`登录并设好作者短名后才能直接提交。` }),
            el('button', { type: 'button', class: 'btn small', text: prep.loggedIn ? t`去设作者短名` : t`登录`, onclick: signInOr }),
          ]),
          result,
        ]),
        exporting: [
          el('p', { class: 'hint', text: t`连不上工坊，或者还不想登录：存成一个文件，发到交流群或投稿邮箱。文件里有你的作者钥匙签的名，以后用同一把钥匙才能更新它。` }),
          prep.loggedIn && prep.handle ? null : el('label', { class: 'ws-field' }, [el('span', { text: t`作者短名（以后注册时用同一个）` }), handle]),
          exportButton,
        ],
      }
    }

    function sendStep() {
      const { block, exporting } = sendParts()
      return [
        el('h2', { text: t`提交` }),
        state.queued ? el('p', { class: 'ws-note warn ws-queued-note', text: queuedText() }) : null,
        block,
        el('div', { class: 'ws-block' }, [el('h3', { text: t`只导出文件` }), ...exporting]),
        el('div', { class: 'row ws-actions' }, [el('button', { type: 'button', class: 'btn ghost', text: t`上一步`, onclick: () => go(state.step - 1) })]),
      ]
    }

    // ── 发布更新 ──
    const queuedText = () => t`${state.queued.version} 还在审核，提交后会换成这一份：先传好新的，再撤下旧的。`
    // Set by the page showing: what it says of the last one, drawn again alone (what is being typed stays).
    let drawState = () => {}
    /** The one of it waiting for review, asked of the backend by itself (slow, or not reached: 提交 asks then). */
    async function readQueued() {
      if (!prep.before || !prep.loggedIn) return
      const { submissions } = await api('/api/workshop/submissions').catch(() => ({ submissions: null }))
      if (dialog !== box || !box.open || !submissions || state.done) return
      const mine = submissions.filter(one => one.itemId === prep.before.itemId && !String(one.id).startsWith('file-')).sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))
      const queued = mine.find(one => one.status === 'queued')
      state.queued = queued ? { id: queued.id, version: queued.version } : null
      state.sent = mine[0] ?? null
      drawState()
    }

    function showUpdate() {
      if (dialog !== box || !box.open) return
      state.view = 'update'
      const info = state.info
      const { itemId, version: last, online } = prep.before
      const pledge = pledgeBlocks()
      const problem = el('p', { class: 'ws-note bad ws-update-problem', role: 'alert', hidden: true })
      // Not ready: what is missing, in words by the button, and the place itself in view.
      const say = (text, at = null) => {
        problem.textContent = text
        problem.hidden = !text
        if (!text) return false
        toast(text)
        at?.scrollIntoView({ block: 'center' })
        at?.focus?.({ preventScroll: true })
        return false
      }
      const asked = (prep.scripts?.uses ?? []).filter(code => ASKED()[code])
      const ready = () => {
        say('')
        if (prep.errors.length) return say(t`有 ${prep.errors.length} 个错误，修好才能发布`, page.querySelector('.ws-update-errors'))
        if (prep.scripts?.remote) return say(t`有从网上加载代码的脚本：官方的工坊不收。把代码放进卡里，或者投到第三方源。`)
        const missing = missingOf(info)
        if (missing) return say(t`还没填好：${missing}。点「改一改…」补上`, page.querySelector('.ws-update-edit'))
        const wrong = accessProblem()
        if (wrong) return say(wrong, page.querySelector('.ws-access'))
        if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(info.version)) return say(t`版本号要写成 1.0.0 这样`, version)
        if (compareReleases(info.version, last) <= 0) return say(t`版本号要比上一版 ${last} 大`, version)
        const why = asked.find(code => !(info.scriptsWhy[code] ?? '').trim())
        if (why) return say(t`「${ASKED()[why]}」要写一句为什么需要`, [...page.querySelectorAll('.ws-why input')].find(input => !input.value.trim()) ?? null)
        if (!state.partsChosen) return say(partsWords(), page.querySelector('.ws-update-parts input, .ws-parts-retry'))
        if (!info.changes.trim() && !state.changesAsked) {
          state.changesAsked = true
          return say(t`还没写这次改了什么。不写也行，再点一次就照样提交`, changes)
        }
        return pledge.ok()
      }
      const sending = sendParts({ ready })

      // 1. the work, and from which version to which; how the last one stands.
      const toVersion = el('b', { class: 'ws-update-to', text: info.version })
      const stateLine = el('div', { class: 'ws-update-state', 'aria-live': 'polite' })
      drawState = () => {
        const sent = state.sent
        const note = state.queued ? el('p', { class: 'ws-note warn ws-queued-note', text: queuedText() })
          : sent?.status === 'passed' ? el('p', { class: 'ws-note', text: t`${sent.version} 已经通过审核，等着上架。照常可以交新的一版。` })
            : sent?.status === 'returned' ? el('p', { class: 'ws-note warn', text: sent.reason ? t`${sent.version} 被退回：${sent.reason}` : t`${sent.version} 被退回` }) : null
        stateLine.replaceChildren(...(note ? [note] : []))
        if (!sending.submit.disabled) sending.submit.textContent = sending.idle()
      }
      const version = el('input', { type: 'text', class: 'ws-update-version', value: info.version, maxlength: 40, autocomplete: 'off', disabled: Boolean(prep.extension), oninput: event => { info.version = event.target.value.trim(); toVersion.textContent = info.version || '…' } })
      const changes = el('textarea', { class: 'ws-update-changes', rows: 3, maxlength: 600, placeholder: t`比如：修了翻页，加了搜索`, oninput: event => { info.changes = event.target.value } })
      changes.value = info.changes

      // 4. what wants a look, only when there is something.
      const more = prep.more ? moreLines(prep.more) : prep.extension?.more ? uses.moreUses(prep.extension.more) : []
      const unexplained = asked.filter(code => !(before.scriptsWhy?.[code] ?? '').trim())
      const look = prep.errors.length || prep.warnings.length || more.length || unexplained.length || prep.scripts?.remote || prep.capacity?.near
        ? el('div', { class: 'ws-block ws-form ws-update-look' }, [
          el('h3', { text: t`要看一眼的` }),
          prep.errors.length ? el('div', { class: 'ws-update-errors', tabindex: -1 }, [el('p', { class: 'bad', text: t`有 ${prep.errors.length} 个错误，修好才能发布` }), el('ul', {}, prep.errors.map(item => el('li', { text: item.why ? t`${item.title}：${item.why}` : item.title })))]) : null,
          prep.scripts?.remote ? el('p', { class: 'bad', text: t`有从网上加载代码的脚本：官方的工坊不收。把代码放进卡里，或者投到第三方源。` }) : null,
          more.length ? el('div', { class: 'ws-update-more' }, [el('p', { text: prep.extension ? t`和上一版比，多用到这些：` : t`和上一版比，能做的事多了：` }), el('ul', {}, more.map(text => el('li', { text })))]) : null,
          ...(unexplained.length ? [el('p', { text: t`下面这几项要写一句为什么需要，玩家装之前会看到：` }), ...unexplained.map(whyField)] : []),
          prep.warnings.length ? el('details', {}, [el('summary', { text: t`${prep.warnings.length} 条提醒（可以照样发布）` }), el('ul', {}, prep.warnings.map(item => el('li', { text: item.title })))]) : null,
          prep.capacity?.near ? el('pre', { class: 'hint', style: 'white-space:pre-wrap', text: prep.capacity.text }) : null,
        ]) : null

      // 5. what stays as it was, in a line.
      const ratings = { all: t`全年龄`, 15: '15+', 18: '18+' }
      const terms = [info.terms.repost ? t`可以转载` : t`不能转载`, info.terms.remix ? t`可以改编` : t`不能改编`, ...(info.terms.credit ? [t`要署名`] : [])]
      const summary = [ratings[info.rating], ZONE_NAMES()[info.zone], info.tags.length ? t`标签：${info.tags.join(t`、`)}` : '', terms.join(t`、`), info.credits.length ? t`${info.credits.length} 位贡献者` : ''].filter(Boolean).join(' · ')

      // 6. a card's 素材.
      const partsBlock = () => {
        if (type === 'card' && parts.failed) return el('div', { class: 'ws-block ws-form ws-update-parts' }, [el('h3', { text: t`素材` }), partsFailed()])
        if (type !== 'card' || (!parts.parts?.length && !partsGone.length)) return null
        const names = PART_TEXT()
        const gone = partsGone.length ? el('p', { class: 'ws-note warn', text: t`上一版还带了：${partsGone.map(key => names[key]?.[0] ?? key).join(t`、`)}。这张卡现在没有这些了。` }) : null
        if (!parts.parts?.length) return el('div', { class: 'ws-block ws-form ws-update-parts' }, [el('h3', { text: t`素材` }), gone])
        // No record of what went last time: asked, neither way taken for granted.
        if (lastParts === null) {
          return el('div', { class: 'ws-block ws-form ws-update-parts' }, [
            el('h3', { text: t`素材（这次选一下）` }),
            el('p', { class: 'hint', text: t`上一版带没带立绘、场景图这些，没有记录。不带的话，新装的玩家就没有它们。` }),
            ...partsPick(),
          ])
        }
        return el('div', { class: 'ws-block ws-form ws-update-parts' }, [
          el('h3', { text: t`素材` }),
          el('p', { class: 'hint', text: lastParts.length ? t`照上一版带上了勾着的这些。` : t`上一版只发了卡本身。要带就勾上。` }),
          gone,
          ...partRows(),
        ])
      }

      // 图片: right here (the user, 2026-12-19: more previews), not behind 改一改….
      const headThumb = el('div', { class: 'ws-thumb small' })
      const drawHead = () => headThumb.replaceChildren(state.thumb ? el('img', { src: state.thumb, alt: '' }) : el('span', { class: 'ws-thumb-letter', text: info.name.slice(0, 1) }))
      drawHead()

      const page = el('div', { class: 'ws-preview ws-update' }, [
        el('div', { class: 'ws-block ws-update-head' }, [
          headThumb,
          el('div', { class: 'ws-update-names' }, [
            el('strong', { text: info.name }),
            el('p', { class: 'muted small', text: itemId }),
            el('p', { class: 'ws-update-versions' }, [el('span', { text: online ? t`线上 ${online}` : t`上一版 ${last}` }), el('span', { class: 'muted', 'aria-hidden': 'true', text: '→' }), el('span', { text: t`这次` }), toVersion]),
          ]),
        ]),
        stateLine,
        el('div', { class: 'ws-block ws-form' }, [
          el('label', { class: 'ws-field' }, [el('span', { text: t`版本号` }), version, el('span', { class: 'hint', text: prep.extension ? t`就是 manifest.json 里的 release` : t`要比上一版 ${last} 大` })]),
          el('label', { class: 'ws-field' }, [el('span', { text: t`这次改了什么` }), changes]),
        ]),
        look,
        prep.extension ? el('details', { class: 'ws-update-access', open: Object.keys(prep.extension.found).some(code => info.access[code] === undefined) }, [el('summary', { text: t`它会用到什么` }), accessBlock()]) : null,
        partsBlock(),
        picturesBlock({ onChange: drawHead }).block,
        introNote(),
        el('div', { class: 'ws-block ws-update-kept' }, [
          el('div', {}, [el('h3', { text: t`其他照上一版` }), el('p', { class: 'ws-update-summary', text: summary })]),
          el('button', { type: 'button', class: 'btn small ws-update-edit', text: t`改一改…`, title: t`打开完整的步骤：介绍、分级、许可都能改，这里填的不会丢`, onclick: () => go(steps.indexOf(infoStep)) }),
        ]),
        type === 'plugin' ? el('div', { class: 'ws-block row' }, [aiNoteButton()]) : null,
        ...pledge.nodes,
        problem,
        sending.block,
        el('details', { class: 'ws-block ws-update-export' }, [el('summary', { text: t`只导出文件` }), ...sending.exporting]),
      ])
      drawState()
      box.replaceChildren(
        el('header', { class: 'ws-head' }, [
          el('h2', { class: 'ws-title', text: t`发布更新：${prep.label}`, 'data-phone': t`发布更新：${prep.label}` }),
          el('div', { class: 'ws-tools' }, [el('button', { type: 'button', class: 'btn small ghost ws-close', text: '×', title: t`关闭`, 'aria-label': t`关闭`, onclick: close })]),
        ]),
        el('div', { class: 'ws-body' }, [adoptingNote(), page]),
      )
      // The one thing to write each time, ready to be (not on a phone: the keyboard would cover the page).
      if (inputQuery('(hover: hover) and (pointer: fine)').matches) changes.focus({ preventScroll: true })
    }

    checkStep.title = () => t`检查`
    modStep.title = () => t`改动`
    scriptsStep.title = () => t`脚本`
    accessStep.title = () => t`用到什么`
    infoStep.title = () => t`信息`
    pledgeStep.title = () => t`声明`
    sendStep.title = () => t`提交`
    if (canUpdate) showUpdate()
    else go(0)
    readQueued()
  }

  return { open: guard(open), TYPE_NAMES }
}
