// @ts-check
// `input` counts uncached prompt tokens only, as in the SDK usage. `thinking`: the part of `output` the model
// spent thinking (not sent back next turn, so not context): given by OpenAI-style APIs, worked out for Anthropic.

export function openaiUsage(usage) {
  if (!usage) return null
  const prompt = usage.prompt_tokens ?? usage.input_tokens ?? 0
  const cached = usage.prompt_tokens_details?.cached_tokens ?? usage.input_tokens_details?.cached_tokens ?? usage.prompt_cache_hit_tokens ?? 0
  const thinking = (usage.completion_tokens_details ?? usage.output_tokens_details)?.reasoning_tokens ?? 0
  return { input: Math.max(0, prompt - cached), cacheRead: cached, cacheWrite: 0, output: usage.completion_tokens ?? usage.output_tokens ?? 0, ...(thinking > 0 ? { thinking } : {}) }
}

// `reasoned`: the model thought before answering (its thinking is not part of `text`). `reasoning`: that thinking
// as the API gave it (GLM / DeepSeek reasoning_content, OpenRouter reasoning, Anthropic's thinking, a Responses
// summary), '' when it gave none; streamed to `request.onReasoning` as it comes.
export const thoughtTokens = usage => (usage?.completion_tokens_details ?? usage?.output_tokens_details)?.reasoning_tokens > 0
