// 发送前整理：玩家点了发送、消息还没发出去的时候改它的文字。
// ctx.beforeSend 的函数返回新文字就换成新的，返回 false 就不发（文字留在输入框里），什么都不返回就照原样发。
// 只对普通消息生效，斜杠命令不经过这里。
import { tidy } from './tidy.js'

export async function activate(ctx) {
  // 存在应用的数据目录里，换浏览器也在。
  let on = await ctx.storage.get('on', true)

  ctx.beforeSend(text => (on ? tidy(text) : text))

  ctx.ui.menu({
    label: '发送前整理：开 / 关',
    async run() {
      on = !on
      await ctx.storage.set('on', on)
      ctx.ui.toast(on ? '发送前会整理引号和空行' : '这次起照原样发送')
    },
  })
}
