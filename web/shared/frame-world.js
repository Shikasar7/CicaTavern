// @ts-check
// Whether a card's frame needs to be one world with the pages it makes (web/frame-world.js), by its code. Shared so the server
// can say it of a card's 卡片界面代码 (@frame-ui), which the page never sees before the frame loads it (server/http.mjs frameUiOf).

// What a page that makes pages has in its code: what goes in one…
// (written there: some only read what other frames were given)
const FILLS = /\.\s*srcdoc\s*=(?!=)|<iframe\b[^>]{0,400}\ssrcdoc\s*=|(?:setAttribute|attr|prop)\(\s*\\?["'`]srcdoc\\?["'`]\s*,|\bsrcdoc\s*:\s*(?!\s*(?:true|false)\b)/i
const MAKES_FRAME = /createElement(?:NS)?\([^)]{0,80}\biframe\b|<iframe\b/i
const PAGE_FILE = /\bnew\s+(?:\w+\.)*Blob\s*\([^;]{0,400}text\/html/
const WRITES_IN = /(?:contentDocument|contentWindow)[^;\n]{0,80}\.\s*(?:write|open)\s*\(|\b(?:doc|idoc|innerDoc|frameDoc|iframeDoc\w*|inner)\.write\s*\(/
// …and one page reaching into the other. A message posted, or a window compared, needs no reaching.
const REACHES = /\.\s*contentDocument\b|\bframeElement\b|\bparent\b|\.\s*contentWindow\b(?!\s*(?:\?\.|\.)\s*postMessage)(?!\s*(?:[=!]==?|\)|&&|\|\||,|;|$))/
// What cannot be stood in for there (compat.js secureStandIns): a frame that uses it stays as it is.
const ONLY_SECURE = /\baudioWorklet\b|\bAudioWorkletNode\b|navigator\??\.gpu\b|\bVideo(?:Encoder|Decoder)\b|\bAudio(?:Encoder|Decoder)\b/

/**
 * Whether a frame's code (its page, or its scripts) needs to be one world with the pages it makes → { world, why }: `why`,
 * for 错误日志, 'reaches' (yes), 'none' (makes no page of its own; one of another site's is none), 'apart' (the two do
 * not reach each other), 'secure' (it uses what is had only as before). Code loaded from the web is not seen: as before.
 */
export function worldNeed(code) {
  const text = String(code ?? '')
  if (!FILLS.test(text) && !(MAKES_FRAME.test(text) && (PAGE_FILE.test(text) || WRITES_IN.test(text)))) return { world: false, why: 'none' }
  if (!REACHES.test(text)) return { world: false, why: 'apart' }
  return ONLY_SECURE.test(text) ? { world: false, why: 'secure' } : { world: true, why: 'reaches' }
}
