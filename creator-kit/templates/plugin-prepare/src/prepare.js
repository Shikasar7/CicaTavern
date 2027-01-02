if (window.CicaTavern?.has?.('sendPipeline.register')) {
  const off = CicaTavern.sendPipeline.register({
    id: 'scene-notes', priority: 10, timeoutMs: 30000, historyLimit: 12,
    async prepare({ input, messages, signal, reportProgress }) {
      const available = await CicaTavern.model.list()
      const model = ['own', 'helper', 'chat'].find(id =>
        available.some(item => item.id === id && item.ready))
      if (!model || signal.aborted) return null
      const budget = await CicaTavern.model.budget({ model, maxTokens: 1000 })
      if (!budget.maxTokens || signal.aborted) return null
      const quota = await CicaTavern.model.quota?.()
      if (!quota?.queueSupported || quota.resetInMs >= 30000 && !quota.remaining) return null
      reportProgress(0, 1)
      const result = await CicaTavern.model.generate({
        model, signal, queue: true, context: 'none', maxTokens: 1000,
        system: '仅整理与当前输入有关的场景线索；不确定的注明，不续写。',
        prompt: JSON.stringify({ history: messages.slice(-12), input })
      })
      reportProgress({ current: 1, total: 1 })
      if (signal.aborted || result.cut || !result.text.trim()) return null
      return { context: result.text }
    }
  })
  // 在自己的停用逻辑中调用 off() 注销，不要在这里立即调用。
}
