// @ts-check
// 插件的「权限…」 (设置 → 更多 → 插件; plans/86): every ability the plugin declared, in one window. The three that cost
// money or speak for the player (发送、调用模型、改写请求) keep their three answers, asked when first used; the rest are
// switches, on as it was installed. One turned off is refused when the plugin asks for it (`not-allowed`), without a
// word on the page. An update leaves all of them as they are and marks what it brought 新.
import { t } from '/i18n.js'
import { abilityWords, CHOSEN, declaredBy, switchable, wordsOf } from '/shared/abilities.js'

/**
 * @param deps - { api, el, guard, permissions (app.js scriptPermissions: the answers kept by its owner), cardName(id),
 *   pickModel(owner) → what opens the choice of its own model or null, onRelayChange(owner), changed() (the pages read
 *   the plugins again) }
 * @returns open(plugin): the window for a plugin as GET /api/plugins lists it, resolved once it is closed.
 */
export function initPluginPermissions({ api, el, guard, permissions, cardName, pickModel, onRelayChange, changed }) {
  const ANSWERS = () => [['', t`用到时再问`], ['allow', t`允许`], ['deny', t`不允许`]]

  /** What is worth knowing of an ability before it is turned off, under its name; '' for one that needs no more. */
  const NOTES = plugin => ({
    send: t`你没有点它、它自己发出去的时候；每发一次按一轮对话计费。点它的按钮发送算你自己发的，不用问。`,
    model: t`每次按一次对话计费，内容不进对话。它在服务器上运行的部分没法当场问你，要先选「允许」。`,
    prepare: t`读取本次输入和最近的可见消息，为本轮补充资料。首次运行会询问条数，额外调用模型另计费。`,
    transport: t`它看得到每次发出的全部内容；回复断掉时它可以续写或重发，多发的照常计费。这一项只管这台酒馆。`,
    background: t`关掉后它的后台任务都不跑，面板和按钮照常。`,
    net: plugin.hosts.length ? (plugin.background ? t`会连接：${plugin.hosts.join(t`、`)}。包括它在后台运行时` : t`会连接：${plugin.hosts.join(t`、`)}`) : t`它没有写要连接的地址，应用一个都不让它连`,
    vars: t`关掉后它改的数值不保存，现在的数值它还是读得到。`,
    messages: t`关掉后它改不了消息，页面上最近的几条它还是读得到。`,
    inject: t`关掉时，它加过的指示一起清掉。`,
    audio: t`管的是经应用播放的声音和朗读。插件自己的页面放的声音，应用管不到。`,
    remote: t`代码加载进来后应用就管不到了，所以没有开关。不放心就关掉整个插件。`,
  })

  return function open(plugin) {
    const owner = `plugin:${plugin.id}`
    const declared = declaredBy(plugin)
    const fresh = plugin.added ?? []
    const all = abilityWords({ t })
    const nameOf = code => wordsOf(code, all).words
    const notes = NOTES({ hosts: plugin.offHosts ?? plugin.hosts ?? [], background: declared.includes('background') })
    let off = plugin.off ?? []
    let transport = plugin.transportGrant ?? null

    // A switch's row is its label: the whole of it is there to press.
    const row = (title, note, control, isNew = false, tag = 'div') => el(tag, { class: tag === 'label' ? 'cp-row cp-switch' : 'cp-row' }, [
      el('div', { class: 'cp-text' }, [
        el('span', { class: 'cp-title' }, [el('span', { text: title }), ...(isNew ? [el('span', { class: 'chip cp-new', title: t`上次更新后才有的`, text: t`新` })] : [])]),
        el('span', { class: 'hint', text: note }),
      ]),
      control,
    ].filter(Boolean))
    const choice = (options, value, label, onPick) => {
      const select = el('select', { 'aria-label': label }, options.map(([key, text]) => el('option', { value: key, text, selected: key === (value ?? '') })))
      select.addEventListener('change', guard(() => onPick(select.value || null)))
      return select
    }

    const answered = {
      send: () => choice(ANSWERS(), permissions.of(owner).send, nameOf('send'), value => permissions.decide(owner, 'send', value)),
      model: () => choice(ANSWERS(), permissions.of(owner).generate, nameOf('model'), value => permissions.decide(owner, 'generate', value)),
      transport: () => choice(ANSWERS(), transport, nameOf('transport'), async value => {
        await api(`/api/plugins/${plugin.id}/transport`, { method: 'PUT', body: { decision: value } })
        transport = value
      }),
    }
    const toggle = code => {
      const box = el('input', { type: 'checkbox', class: 'switch', checked: !off.includes(code), 'aria-label': nameOf(code) })
      box.addEventListener('change', guard(async () => {
        const on = box.checked
        box.disabled = true
        try {
          off = (await api(`/api/plugins/${plugin.id}/abilities`, { method: 'PUT', body: { code, on } })).off ?? []
          await changed()
        } finally {
          box.checked = !off.includes(code)
          box.disabled = false
        }
      }))
      return box
    }

    const kept = permissions.of(owner)
    const model = declared.includes('model') ? pickModel(owner) : null
    const asked = declared.filter(code => CHOSEN.includes(code))
    const others = declared.filter(code => !CHOSEN.includes(code))
    const YES_NO = ANSWERS().slice(1)
    const places = Object.entries(kept.relay)
    const plays = Object.entries(kept.play)

    const dialog = el('dialog', { class: 'dialog card-permissions plugin-permissions', 'aria-labelledby': 'plugin-permissions-title' }, [
      el('form', { method: 'dialog', class: 'cp-form' }, [
        el('h2', { id: 'plugin-permissions-title', text: t`插件「${plugin.name}」的权限` }),
        el('p', { class: 'hint', text: declared.length
          ? t`这些是它写明要做的事。不想让它做的关掉就行：它用到时会被拒绝，应用不再提示，随时能再打开。更新插件不会改动这里。`
          : t`它只读对话、显示提示，不改任何东西，没有要管的权限。` }),
        ...(asked.length ? [
          el('h3', { text: t`花钱，或替你发送` }),
          ...asked.map(code => row(nameOf(code), notes[code], answered[code](), fresh.includes(code))),
          model ? row(t`它自己的模型`, t`这个插件说要用「自己的模型」时用哪个。没选时它只能用对话的模型或辅助模型。`, el('button', { type: 'button', class: 'btn small', text: t`选模型…`, onclick: () => model() })) : null,
        ] : []),
        ...(others.length ? [
          asked.length ? el('h3', { text: t`其他` }) : null,
          ...others.map(code => row(nameOf(code), notes[code] ?? '', switchable(code) ? toggle(code) : null, fresh.includes(code), switchable(code) ? 'label' : 'div')),
        ] : []),
        ...(plays.length ? [
          el('h3', { text: t`替你做撤不回来的事` }),
          el('p', { class: 'hint', text: t`打烊、招人、请人离开、派活、表白这类。只有你在插件里亲手点的才算数。` }),
          ...plays.map(([id, value]) => {
            const name = cardName(id) || t`已经删掉的卡`
            return row(name, '', choice(ANSWERS(), value, name, decision => permissions.decide(owner, 'play', decision, id)))
          }),
        ] : []),
        ...(places.length ? [
          el('h3', { text: t`经 CicaTavern 连接过的地址` }),
          el('p', { class: 'hint', text: t`浏览器直接连不上时，由 CicaTavern 替它连接，它发出的内容会经过 CicaTavern。它写明的地址不再问你，要拦哪个在这里选。` }),
          ...places.map(([origin, value]) => row(origin,
            kept.local[origin] === 'allow' ? t`也允许过它连接这台电脑或局域网里的服务` : kept.local[origin] === 'deny' ? t`不允许它连接这台电脑或局域网里的服务` : '',
            choice(YES_NO, value, origin, async decision => {
              await permissions.decide(owner, 'relay', decision, origin)
              onRelayChange(owner)
            }))),
        ] : []),
        el('div', { class: 'row end' }, [el('button', { class: 'btn primary', value: 'close', text: t`完成` })]),
      ].filter(Boolean)),
    ])
    document.body.append(dialog)
    dialog.showModal()
    return new Promise(resolve => dialog.addEventListener('close', () => {
      dialog.remove()
      resolve()
    }))
  }
}
