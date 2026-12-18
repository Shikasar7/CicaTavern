// 请求钩子：只在 CicaTavern 服务器上这个插件自己的沙盒里跑。玩家在每台设备上第一次发送前同意「改写请求和回复」才会调用。
// 每个钩子每次最多 1.5 秒；出错、超时、返回的格式不对，这一次就跳过它，回合照常。
// 写法见工具包 tutorial/05-插件.md「改写请求和回复」；这项能力 3.2.0 起才有，plugin.json 里写了 requires.app。
CicaTavern.transport.register({
  // 发给模型之前：在最后一条玩家的话后面加一句要求。只改这一次发出去的那一份，重新生成时会再跑一遍。
  beforeRequest(ctx) {
    // 设置页（如果你加了）可以用 localStorage.setItem('要求', '…') 存，这里读到的是当前的快照。
    const ask = ctx.getStorage('要求') || '回复不超过三段。'
    const messages = ctx.messages.slice()
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i]
      if (message.role !== 'user' || typeof message.content !== 'string') continue
      messages[i] = { ...message, content: `${message.content}\n\n（${ask}）` }
      return { messages }
    }
    return null
  },
  // 存进对话之前：去掉 <草稿>…</草稿>。没变就返回 null，保持原样。
  afterResponse(ctx) {
    const tidied = ctx.text.replace(/<草稿>[\s\S]*?<\/草稿>\s*/g, '')
    return tidied === ctx.text ? null : tidied
  },
})
