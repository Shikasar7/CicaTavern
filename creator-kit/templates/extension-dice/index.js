// 桌上的骰子：一个斜杠命令、一个菜单项和一页设置。
const DICE = /^\s*(\d{1,2})?\s*[dD]\s*(\d{1,4})\s*([+-]\s*\d{1,4})?\s*$/

/** '2d6+1' → { text: '2d6+1：4、5 +1 = 10', total: 10 }；看不懂就是 null。 */
export function roll(formula, random = Math.random) {
  const found = DICE.exec(formula)
  if (!found) return null
  const count = Number(found[1] ?? 1)
  const sides = Number(found[2])
  const more = Number((found[3] ?? '0').replace(/\s/g, ''))
  if (!count || !sides) return null
  const each = Array.from({ length: count }, () => 1 + Math.floor(random() * sides))
  const total = each.reduce((sum, n) => sum + n, more)
  return { total, text: `${formula.trim()}：${each.join('、')}${more ? ` ${more > 0 ? '+' : ''}${more}` : ''} = ${total}` }
}

export async function activate(ctx) {
  let usual = await ctx.storage.get('dice', '1d20')

  /** 写进输入框，光标放到最后，由玩家自己发。 */
  function toInput(formula) {
    const result = roll(formula)
    if (!result) return ctx.ui.toast(`看不懂「${formula}」，要写成 2d6+1 这样`)
    const input = document.querySelector('#input')
    input.value = `${input.value}${input.value && !input.value.endsWith('\n') ? '\n' : ''}（${result.text}）`
    // 让应用知道输入框变了（高度、草稿都跟着它）。
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.focus()
    return result
  }

  ctx.command({ name: '掷', aliases: ['dice'], help: '掷骰子，比如 /掷 2d6+1', run: ({ text }) => toInput(text || usual)?.text ?? '' })
  ctx.ui.menu({ label: '掷骰子', run: () => void toInput(usual) })

  // 给一个空元素，往里放什么都行（标签、输入框、按钮已经有应用的样子）；返回的函数在关掉设置页时调。
  ctx.ui.settingsPage(page => {
    const label = document.createElement('label')
    const field = Object.assign(document.createElement('input'), { type: 'text', value: usual })
    const example = document.createElement('p')
    const show = () => { example.textContent = roll(field.value)?.text ?? '要写成 2d6+1 这样' }
    label.append('不写骰子时掷什么', field)
    field.addEventListener('input', show)
    show()
    page.append(label, example)
    return async () => {
      if (!roll(field.value)) return
      usual = field.value.trim()
      await ctx.storage.set('dice', usual)
    }
  })
}
