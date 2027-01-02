// @ts-check
// The public chat view is identical on the two sides of the stream. A stored
// fragment (including a user stop) or thinking alone can also yield "done".
export function completeReply(chat, nodeId, cut) {
  const last = chat?.path?.at(-1)
  return !cut && !!nodeId && last?.id === nodeId && last.role === 'assistant' &&
    !last.truncated && !last.thoughtOnly && !!(last.raw || last.text)?.trim()
}
