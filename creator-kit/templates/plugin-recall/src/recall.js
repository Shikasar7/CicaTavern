// 挑记忆：只在 CicaTavern 服务器上这个插件自己的沙盒里跑，每一轮新的话发出去之前跑一次。
// 最多 1.5 秒；出错、超时、返回的格式不对，就用应用自己挑的，回合照常。
// 写法见工具包 tutorial/05-插件.md「决定每轮想起哪些记忆」；4.0.1 起才有，plugin.json 里写了 requires.app。
CicaTavern.memory.provideRecall(ctx => {
  // 这一轮的话里提到了它：标题，或者哪个关键词。
  const named = one => [one.title, ...(one.keys || [])].some(word => word && ctx.input.includes(word))
  // 还没兑现（剧情标注里状态是「待办」）；原文还在上下文里的不用再带。
  const open = ctx.getEntries().filter(one => one.story && one.story.state === 'open' && !one.inContext && named(one))
  if (!open.length) return null
  // 前面的优先；重复的编号应用只带一次。
  return [...open.map(one => one.id), ...ctx.picked]
})
