// 发布到工坊 (plans/19 第七节 1): a card (its ⋯) or a content pack (工坊 → 我的发布) handed in for review, in five steps:
//   检查     the program's 检查这张卡 (free, no model): an error stops here
//   脚本     what the card's code can do; each of 自己发送 / 调用模型 / 联网 needs a line of why
//   信息     name, summary, tags, 分级 and 分区 (required, no defaults), source and license, version and what changed, pictures,
//            and for a card what goes along (立绘、场景图… make it a 文件包)
//   声明     the declaration; 18+ adds the 成人投稿说明
//   提交     to the backend (logged in), or 只导出文件 to hand in by other means
// The server builds the 投稿 (server/workshop/publish.mjs): the file, the 投稿单 and the author key's signature.
import { t } from '/i18n.js'
import { PART_TEXT, sizeText } from '/card-pack.js'
import { captureLookPair } from '/look-capture.js'
import { ZONE_NAMES } from '/workshop.js'

const TYPE_NAMES = () => ({ card: t`角色卡`, preset: t`预设`, style: t`文风`, worldbook: t`世界书`, regex: t`正则集`, mod: t`mod`, palette: t`界面配色`, look: t`状态栏外观`, genre: t`题材包`, plugin: t`插件` })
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
const ASKED = () => ({ send: t`自己替你发送消息`, model: t`自己调用模型（每次都计费）`, net: t`连接网络` })
const ADULT_PLEDGE = '2026-12-7'

/** A picture made small for the grid: 480×360, cropped to fill, as webp (png where the browser makes no webp). */
async function thumbOf(src) {
  const image = new Image()
  image.src = src
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = 480
  canvas.height = 360
  const scale = Math.max(480 / image.naturalWidth, 360 / image.naturalHeight)
  const w = image.naturalWidth * scale
  const h = image.naturalHeight * scale
  canvas.getContext('2d').drawImage(image, (480 - w) / 2, (360 - h) / 2, w, h)
  const webp = canvas.toDataURL('image/webp', 0.86)
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png')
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
 */
export function initPublish({ api, el, toast, guard, openAccount, saveUrl, login = () => openAccount() }) {
  let dialog = null

  function close() {
    dialog?.close()
    dialog?.remove()
    dialog = null
  }

  async function open({ type, localId, avatar = null }) {
    close()
    dialog = el('dialog', { class: 'dialog forge-dialog workshop-dialog ws-publish' })
    dialog.addEventListener('close', () => dialog?.remove())
    document.body.append(dialog)
    dialog.showModal()
    dialog.append(el('p', { class: 'ws-empty', text: t`正在检查…` }))
    let prep
    try {
      prep = await api('/api/workshop/publish/prepare', { method: 'POST', body: { type, localId } })
    } catch (error) {
      dialog.replaceChildren(el('div', { class: 'ws-body' }, [el('p', { class: 'ws-note bad', text: error.message }), el('button', { type: 'button', class: 'btn', text: t`关闭`, onclick: close })]))
      return
    }
    const parts = type === 'card' || type === 'mod' ? await api(`/api/cards/${localId}/pack`).catch(() => ({ parts: [] })) : { parts: [] }
    // A mod brings pictures and rules, not the card's other settings.
    if (type === 'mod') parts.parts = (parts.parts ?? []).filter(part => MOD_PARTS.includes(part.key))
    const before = prep.before?.info ?? {}
    const state = {
      step: 0,
      info: {
        slug: prep.before ? prep.before.itemId.split('.').slice(1).join('.') : '',
        // A mod is named by its author: the card's own name would read as the card.
        name: before.name ?? (type === 'mod' ? '' : prep.label ?? ''),
        summary: before.summary ?? '',
        description: before.description ?? '',
        version: prep.nextVersion,
        rating: '',
        zone: '',
        ratingWhy: before.ratingWhy ?? [],
        tags: before.tags ?? [],
        language: before.language ?? 'zh',
        terms: before.terms ?? { repost: null, remix: null, credit: null, source: '', basedOn: '' },
        scriptsWhy: before.scriptsWhy ?? {},
        changes: '',
        requiresItems: before.requiresItems ?? [],
        conflicts: before.conflicts ?? [],
        // A card: others may make mods for it. A mod: the versions of its card it is for.
        mods: before.mods ?? true,
        forVersion: before.forVersion ?? (prep.mod ? `>=${prep.mod.for.version}` : ''),
      },
      parts: [],
      leave: [],
      thumb: null,
      previews: [],
      pledge: { ownWork: false, adult: null },
      contact: '',
      handle: prep.handle,
    }
    if (avatar) state.thumb = await thumbOf(avatar).catch(() => null)
    // Not logged in: the login over this window; once in, the step is drawn again as logged in (用户 2026-12-06).
    const signIn = () => login(async () => {
      const fresh = await api('/api/workshop/publish/prepare', { method: 'POST', body: { type, localId } })
      prep.loggedIn = fresh.loggedIn
      prep.handle = fresh.handle
      go(state.step)
    })
    const signInOr = () => (prep.loggedIn ? (close(), openAccount()) : signIn())
    const steps = [type === 'mod' ? modStep : checkStep, scriptsStep, infoStep, pledgeStep, sendStep].filter(step => step !== scriptsStep || prep.scripts)

    const head = () => el('header', { class: 'ws-head' }, [
      el('h2', { class: 'ws-title', text: type === 'mod' ? t`做成 mod：${prep.label}` : t`发布到工坊：${prep.label}` }),
      el('nav', { class: 'ws-tabs' }, steps.map((step, i) => el('span', { class: `ws-step${i === state.step ? ' active' : ''}${i < state.step ? ' done' : ''}`, text: step.title() }))),
      el('div', { class: 'ws-tools' }, [el('button', { type: 'button', class: 'btn small ghost ws-close', text: '×', title: t`关闭`, 'aria-label': t`关闭`, onclick: close })]),
    ])
    const nav = ({ next = true, nextText = t`下一步`, ok = () => true } = {}) => el('div', { class: 'row ws-actions' }, [
      state.step > 0 ? el('button', { type: 'button', class: 'btn ghost', text: t`上一步`, onclick: () => go(state.step - 1) }) : null,
      next ? el('button', { type: 'button', class: 'btn primary', text: nextText, onclick: () => { if (ok()) go(state.step + 1) } }) : null,
    ])
    function go(step) {
      state.step = step
      dialog.replaceChildren(head(), el('div', { class: 'ws-body' }, [el('div', { class: 'ws-preview' }, steps[step]())]))
    }

    // ── 检查 ──
    function checkStep() {
      return [
        el('h2', { text: t`检查` }),
        prep.errors.length
          ? el('div', { class: 'ws-block' }, [el('h3', { class: 'bad', text: t`有 ${prep.errors.length} 个错误，修好才能发布` }), el('ul', { class: 'ws-blocks' }, prep.errors.map(item => el('li', { text: item.why ? t`${item.title}：${item.why}` : item.title })))])
          : el('p', { class: 'ws-note', text: type === 'card' ? t`「检查这张卡」没有发现错误。` : t`内容包不用检查。` }),
        prep.warnings.length ? el('div', { class: 'ws-block' }, [el('h3', { text: t`提醒（可以继续）` }), el('ul', {}, prep.warnings.map(item => el('li', { text: item.title })))]) : null,
        el('div', { class: 'ws-block' }, [
          el('h3', { text: t`作者` }),
          prep.loggedIn
            ? el('p', { text: prep.handle ? t`以「${prep.handle}」的身份发布。条目编号会是「${prep.handle}.条目名」，定了不改。` : t`还没有设作者短名：先到「我的发布」里设好。` })
            : el('p', { text: t`还没有登录。可以先登录再发布，也可以只导出文件、交给作者。` }),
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
          : el('p', { text: t`还没有登录。可以先登录再发布，也可以只导出文件、交给作者。` }),
        prep.loggedIn && prep.handle ? null : el('button', { type: 'button', class: 'btn small', text: prep.loggedIn ? t`去设作者短名` : t`去登录`, onclick: signInOr }),
      ])
    }

    function modStep() {
      const changes = prep.mod.changes
      const kept = () => changes.filter(change => !state.leave.includes(change.key)).length + state.parts.length
      return [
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
          el('p', { class: 'hint', text: t`勾了的会整类带上；和原卡同名的，玩家那里以 mod 的为准。mod 文件最大 100 MB。` }),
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
    function scriptsStep() {
      const asked = (prep.scripts.uses ?? []).filter(code => ASKED()[code])
      return [
        el('h2', { text: t`脚本` }),
        el('p', { text: t`程序在卡里读到 ${prep.scripts.count} 段会运行的代码。` }),
        prep.scripts.remote ? el('p', { class: 'ws-note bad', text: t`有从网上加载代码的脚本：官方的工坊不收。把代码放进卡里，或者投到第三方源。` }) : null,
        prep.scripts.hosts.length ? el('p', { class: 'muted', text: t`会连接：${prep.scripts.hosts.join(t`、`)}。装上以后联网请求只能发到这些地址。` }) : null,
        asked.length ? el('p', { text: t`下面这几项要写一句为什么需要，玩家装之前会看到：` }) : el('p', { class: 'muted', text: t`没有要写理由的能力。` }),
        ...asked.map(code => el('label', {}, [ASKED()[code], el('input', { type: 'text', value: state.info.scriptsWhy[code] ?? '', maxlength: 300, oninput: event => { state.info.scriptsWhy[code] = event.target.value } })])),
        nav({ next: !prep.scripts.remote, ok: () => asked.every(code => (state.info.scriptsWhy[code] ?? '').trim()) || (toast(t`每一项都写一句理由`), false) }),
      ]
    }

    // ── 信息 ──
    function infoStep() {
      const info = state.info
      const field = (label, input, hint) => el('label', { class: 'ws-field' }, [el('span', { text: label }), input, hint ? el('span', { class: 'hint', text: hint }) : null])
      const text = (key, attrs = {}) => el('input', { type: 'text', value: info[key] ?? '', ...attrs, oninput: event => { info[key] = event.target.value } })
      const area = (key, attrs = {}) => el('textarea', { rows: 4, ...attrs, oninput: event => { info[key] = event.target.value } }, [])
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
        : radio('zone', zone, zoneNames[zone], info.zone === zone, () => { info.zone = zone })))
      const zones = el('div', { class: 'row', role: 'group', 'aria-label': t`分区（必选）` }, zoneRadios())
      // The pictures' rule under the pictures follows the rating (用户 2026-12-07: 18+ ones show no nudity either).
      const pictureRule = () => (info.rating === '18' ? t`缩略图和预览图不能有裸露，18+ 也一样；不合格的会退回。` : t`缩略图和预览图按全年龄的标准：15+ 的作品也一样。`)
      const pictureHint = el('p', { class: 'hint', text: pictureRule() })
      const setRating = rating => {
        info.rating = rating
        if (!zonesFor(rating).includes(info.zone)) info.zone = ''
        zones.replaceChildren(...zoneRadios())
        pictureHint.textContent = pictureRule()
      }
      const yesNo = (key, label) => el('div', { class: 'ws-row' }, [
        el('span', { class: 'ws-row-label', text: label }),
        radio(`terms-${key}`, 'yes', t`可以`, info.terms[key] === true, () => { info.terms[key] = true }),
        radio(`terms-${key}`, 'no', t`不可以`, info.terms[key] === false, () => { info.terms[key] = false }),
      ])
      const thumbBox = el('div', { class: 'ws-thumb small' }, state.thumb ? [el('img', { src: state.thumb, alt: '' })] : [])
      return [
        el('h2', { text: t`填信息` }),
        el('div', { class: 'ws-block ws-form' }, [
          field(t`条目名`, text('slug', { placeholder: 'yanhuiguan', disabled: Boolean(prep.before), maxlength: 48 }), prep.before ? t`发布过的不能改` : t`小写字母、数字和连字符；编号会是「${state.handle || t`作者短名`}.条目名」，定了不改`),
          field(t`名字`, text('name', { maxlength: 80 })),
          field(t`一句话简介`, text('summary', { maxlength: 200 })),
          field(t`详细介绍`, description),
          field(t`标签`, el('input', { type: 'text', value: info.tags.join(' '), oninput: event => { info.tags = event.target.value.split(/[\s,，、]+/).filter(Boolean).slice(0, 8) } }), t`用空格隔开，最多 8 个`),
          field(t`版本`, text('version', { maxlength: 40 })),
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
          el('h3', { text: t`图片` }),
          el('div', { class: 'row' }, [
            thumbBox,
            el('label', { class: 'btn small' }, [t`换缩略图`, el('input', {
              type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, onchange: guard(async event => {
                const file = event.target.files[0]
                if (!file) return
                state.thumb = await thumbOf(URL.createObjectURL(file))
                thumbBox.replaceChildren(el('img', { src: state.thumb, alt: '' }))
              }),
            })]),
            el('label', { class: 'btn small ghost' }, [t`加预览图（${state.previews.length}/6）`, el('input', {
              type: 'file', accept: 'image/png,image/jpeg,image/webp', multiple: true, hidden: true, onchange: guard(async event => {
                for (const file of [...event.target.files].slice(0, 6 - state.previews.length)) {
                  if (file.size > 2 * 1024 * 1024) toast(t`「${file.name}」超过 2 MB，没有加`)
                  else state.previews.push(await fileAsDataUrl(file))
                }
                go(state.step)
              }),
            })]),
          ]),
          pictureHint,
          // 状态栏外观: the program draws the look on a sample bar, a phone's width and a computer's (plans/19 第八节 4.2).
          type === 'look' ? el('button', {
            type: 'button', class: 'btn small', text: t`让程序截两张（手机宽、电脑宽）`, title: t`用一组示例数值把这套外观画在状态栏上截下来，每套外观的预览都这样画，看到的就是装上的样子`,
            onclick: guard(async event => {
              event.target.disabled = true
              try {
                const pair = await captureLookPair(el, await api(`/api/looks/${encodeURIComponent(localId)}/file`))
                state.previews = pair
                state.thumb = await thumbOf(pair[1])
                go(state.step)
              } finally {
                event.target.disabled = false
              }
            }),
          }) : null,
          state.previews.length ? el('div', { class: 'ws-previews' }, state.previews.map(src => el('img', { src, alt: '' }))) : null,
        ]),
        type === 'card' && parts.parts?.length ? el('div', { class: 'ws-block ws-form' }, [
          el('h3', { text: t`带上素材（可以不带）` }),
          el('p', { class: 'hint', text: t`勾了就打成「文件包」，玩家装上时一起装好；不勾就只发卡本身（PNG）。文件包最大 100 MB。` }),
          ...parts.parts.map(part => el('label', { class: 'check-row' }, [
            el('input', { type: 'checkbox', checked: state.parts.includes(part.key), onchange: event => { state.parts = event.target.checked ? [...state.parts, part.key] : state.parts.filter(key => key !== part.key) } }),
            t`${PART_TEXT()[part.key]?.[0] ?? part.key}（${part.count}，${sizeText(part.bytes)}）`,
          ])),
        ]) : null,
        nav({
          ok: () => {
            const missing = !info.name.trim() ? t`名字` : !info.summary.trim() ? t`一句话简介` : !/^[a-z0-9][a-z0-9-]{0,47}$/.test(info.slug) ? t`条目名` : !info.rating ? t`分级` : !info.zone ? t`分区` : !info.terms.source?.trim() ? t`来源` : ['repost', 'remix', 'credit'].some(key => typeof info.terms[key] !== 'boolean') ? t`许可` : null
            if (missing) toast(t`还没填好：${missing}`)
            return !missing
          },
        }),
      ]
    }

    // ── 声明 ──
    function pledgeStep() {
      const adult = state.info.rating === '18'
      const lines = [t`这是我自己的作品，或者我已经得到权利人的同意来发布它。`, t`我同意把它放在 CicaTavern 工坊里供其他人免费下载和使用。`, t`我填的分级是准确的。分级标低了，审核时会被改高或退回。`, t`审核通过后才会上架。违反收录规则的内容会被下架。`, t`我的头像会显示在所有地方，包括全年龄的页面，所以头像不用露骨的图。`]
      const adultLines = [t`作品里的角色都是成年人，外观也是成年人；不含真实存在的人。`, t`禁止上传无码内容，以及任何涉及真人的色情内容。`, t`缩略图和预览图不能有裸露（18+ 作品也一样）。`, t`卡和文件包里的图露出性器官的地方必须已经打码，用不透明的码盖住，不能是半透明或细线。`, t`我知道成人向作品只出现在成人源里，只有主动打开成人内容并确认成年的人看得到。`, ...(state.info.zone === 'abyss' ? [t`深渊区的作品只给额外确认过的人看：打开成人内容之后，还要在「源」里单独再确认一次才看得到，缩略图一律打码。`] : []), t`我所在地区的法律可能限制制作或传播这类内容。发布由我自己决定，责任由我自己承担。`, t`违反以上任何一条，作品会被下架。`]
      const box = el('input', { type: 'checkbox', checked: state.pledge.ownWork, onchange: event => { state.pledge.ownWork = event.target.checked } })
      const adultBoxes = adultLines.map(() => el('input', { type: 'checkbox', checked: state.pledge.adult === ADULT_PLEDGE }))
      return [
        el('h2', { text: t`声明` }),
        el('div', { class: 'ws-block' }, [el('ul', {}, lines.map(line => el('li', { text: line }))), el('label', { class: 'check-row' }, [box, t`我已读过并同意以上几条`])]),
        adult ? el('div', { class: 'ws-block' }, [el('h3', { text: t`成人投稿说明（逐条勾选）` }), ...adultLines.map((line, i) => el('label', { class: 'check-row' }, [adultBoxes[i], line]))]) : null,
        nav({
          ok: () => {
            if (!state.pledge.ownWork) return toast(t`先勾选同意`), false
            if (adult && !adultBoxes.every(input => input.checked)) return toast(t`成人投稿说明要逐条勾选`), false
            state.pledge.adult = adult ? ADULT_PLEDGE : null
            return true
          },
        }),
      ]
    }

    // ── 提交 ──
    function sendStep() {
      const request = () => ({ type, localId, info: state.info, parts: state.parts, leave: state.leave, thumb: state.thumb, previews: state.previews, pledge: state.pledge, contact: state.contact })
      const where = state.info.rating === '18' ? t`成人源` : t`普通源`
      const contact = el('input', { type: 'text', placeholder: t`QQ、邮箱或 Discord（可以不填）`, value: state.contact, maxlength: 300, oninput: event => { state.contact = event.target.value } })
      const result = el('div')
      const submit = el('button', {
        type: 'button', class: 'btn primary', text: t`提交审核`, disabled: !(prep.loggedIn && prep.handle), onclick: guard(async event => {
          event.target.disabled = true
          event.target.textContent = t`正在上传…`
          try {
            const done = await api('/api/workshop/publish/submit', { method: 'POST', body: request() })
            result.replaceChildren(el('p', { class: 'ws-note', text: t`已经交上去了：${done.item.id} ${done.item.version}，在「我的发布」里看审核结果。一般几天内。` }))
            event.target.textContent = t`已提交`
          } catch (error) {
            event.target.disabled = false
            event.target.textContent = t`提交审核`
            result.replaceChildren(el('p', { class: 'ws-note bad', text: t`没交上去：${error.message}。可以过一会儿再试，或者「只导出文件」交给作者。` }))
          }
        }),
      })
      const handle = el('input', { type: 'text', placeholder: t`作者短名`, value: state.handle || '', maxlength: 32 })
      return [
        el('h2', { text: t`提交` }),
        el('div', { class: 'ws-block' }, [
          el('p', { text: t`投到：${where}。审核通过后才会上架。` }),
          el('label', { class: 'ws-field' }, [el('span', { text: t`联系方式（只有审核的人看得到，审完就删）` }), contact]),
          el('div', { class: 'row ws-actions' }, [submit]),
          prep.loggedIn && prep.handle ? null : el('div', { class: 'row' }, [
            el('p', { class: 'hint', text: t`登录并设好作者短名后才能直接提交。` }),
            el('button', { type: 'button', class: 'btn small', text: prep.loggedIn ? t`去设作者短名` : t`登录`, onclick: signInOr }),
          ]),
          result,
        ]),
        el('div', { class: 'ws-block' }, [
          el('h3', { text: t`只导出文件` }),
          el('p', { class: 'hint', text: t`连不上工坊，或者还不想登录：存成一个文件，发到交流群或投稿邮箱。文件里有你的作者钥匙签的名，以后用同一把钥匙才能更新它。` }),
          prep.loggedIn && prep.handle ? null : el('label', { class: 'ws-field' }, [el('span', { text: t`作者短名（以后注册时用同一个）` }), handle]),
          el('button', {
            type: 'button', class: 'btn', text: t`导出投稿文件`, onclick: guard(async () => {
              const made = await api('/api/workshop/publish/export', { method: 'POST', body: { ...request(), handle: state.handle || handle.value.trim().toLowerCase() } })
              saveUrl(made.path, made.name)
              toast(t`已导出「${made.name}」（${sizeText(made.size)}）`)
            }),
          }),
        ]),
        el('div', { class: 'row ws-actions' }, [el('button', { type: 'button', class: 'btn ghost', text: t`上一步`, onclick: () => go(state.step - 1) })]),
      ]
    }

    checkStep.title = () => t`检查`
    modStep.title = () => t`改动`
    scriptsStep.title = () => t`脚本`
    infoStep.title = () => t`信息`
    pledgeStep.title = () => t`声明`
    sendStep.title = () => t`提交`
    go(0)
  }

  return { open: guard(open), TYPE_NAMES }
}
