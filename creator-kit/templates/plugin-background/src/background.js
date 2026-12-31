// 后台任务：在 CicaTavern 服务器上这个插件自己的沙盒里跑。回复存好以后才开始，页面关着、手机切走也跑（应用要开着）。
// 每次运行都是新的沙盒，变量不留到下一次：要留的写进插件存储。写法见工具包 tutorial/05-插件.md「后台任务」。
// 4.0.1 起才有，plugin.json 里写了 requires.app。按钮、面板写在别处，不要和这段放在一起。
CicaTavern.background?.register({
  id: 'digest',
  title: '记一笔',
  everyTurns: 5,
  async run(ctx) {
    // 最近 20 轮。记过的每一笔都以「记到哪一楼」为键：从最后一个还在这条分支上的接着，
    // 玩家退回去换了走法，也不会漏掉或记错。
    const { messages } = await CicaTavern.chat.messages({ from: -40 })
    const noted = new Set()
    // 一次最多读回 100 条，next 不是 null 就接着读。
    for (let after = ''; after !== null;) {
      const page = await CicaTavern.plugin.storage.read({ prefix: 'note:', after })
      for (const [key] of page.entries) noted.add(key.slice('note:'.length))
      after = page.next
    }
    let start = messages.length - 1
    while (start >= 0 && !noted.has(messages[start].nodeId)) start -= 1
    const fresh = messages.slice(start + 1).filter(one => !one.hidden && one.text.trim())
    if (!fresh.length) return

    // 有辅助模型就用它，没有就用这段对话的。玩家没允许调用模型时这里会抛错，这次就到此为止。
    const models = await CicaTavern.model.list()
    const model = models.some(one => one.id === 'helper' && one.ready) ? 'helper' : 'chat'
    const { text, cut } = await CicaTavern.model.generate({
      model,
      context: 'none',
      maxTokens: 1000,
      system: '你替一段故事做笔记。用一两句话写下发生了什么，只写事实，不评论，不续写。',
      prompt: fresh.map(one => `${one.role === 'user' ? '玩家' : '故事'}：${one.text}`).join('\n\n'),
    })
    if (cut) throw new Error('这一笔没写完')

    await CicaTavern.plugin.storage.write([[`note:${messages[messages.length - 1].nodeId}`, JSON.stringify({ turn: ctx.turn, text: text.trim() })]])
    // 告诉开着的面板重新读一遍。没有页面开着就没人收到，面板下次打开时自己会读。
    await CicaTavern.plugin.post({ type: 'noted' })
  },
})
