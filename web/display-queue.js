// @ts-check
// Every entry is independent, even two renderings of one floor (e.g. a
// workshop regex and its unmodified counterpart). Never combine their texts
// into the single-floor endpoint's shared template session.
export function createDisplayQueue(request, limits) {
  const queues = new Map()
  const single = (id, item) => request(id, { nodeId: item.nodeId, texts: [item.text] })

  async function drain(id, queue, cap) {
    let at = 0
    while (at < queue.length) {
      const start = at++
      let chars = queue[start].text.length
      while (at < queue.length && at - start < cap.count && chars + queue[at].text.length <= cap.total) {
        chars += queue[at++].text.length
      }
      const group = queue.slice(start, at)
      queue.fill(null, start, at) // release completed export pages as the queue drains
      try {
        if (group.length === 1) {
          group[0].resolve(await single(id, group[0]))
        } else {
          const batch = group.map(({ nodeId, text }) => ({ nodeId, text }))
          const { results } = await request(id, { batch })
          if (!Array.isArray(results) || results.length !== group.length) throw Error('Incomplete display batch')
          group.forEach((item, i) => results[i] ? item.resolve(results[i]) : item.reject(Error('Floor unavailable')))
        }
      } catch (error) {
        for (const item of group) item.reject(error)
      }
    }
    queues.delete(id)
  }

  return (chatId, nodeId, text) => {
    const cap = limits()
    if (!cap || text.length > cap.each) return single(chatId, { nodeId, text })
    let queue = queues.get(chatId)
    if (!queue) {
      queue = []
      queues.set(chatId, queue)
      // Synchronous draws enqueue together. Serialize subsequent batches for
      // the same chat rather than reading it into memory concurrently.
      Promise.resolve().then(() => drain(chatId, queue, cap))
    }
    return new Promise((resolve, reject) => queue.push({ nodeId, text, resolve, reject }))
  }
}
