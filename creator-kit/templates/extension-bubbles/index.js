// 便签气泡：样子全在 style.css，这里只给每条消息加一行小字。
// ctx.onRender 在每条消息画好后调一次；消息改了、重画了，会带着新的元素再调。
export function activate(ctx) {
  ctx.onRender(({ element, message }) => {
    const tag = document.createElement('span')
    tag.className = 'note-bubbles-tag'
    tag.textContent = `#${message.messageId} · ${message.text.length} 字`
    element.append(tag)
  })
  // 停用时不用收拾：样式和 onRender 由应用收走，消息会重画一遍。
}
