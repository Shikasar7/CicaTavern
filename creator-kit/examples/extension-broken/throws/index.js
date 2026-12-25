// 故意写坏：启动时出错。
export function activate(ctx) {
  // 出错前登记的东西，应用会一起收走。
  ctx.ui.menu({ label: '不该留下的一项', run() {} })
  ctx.ui.style('body { outline: 6px solid red }')
  throw new Error('忘了写的部分')
}
