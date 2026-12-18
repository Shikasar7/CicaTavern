// The creator kit's stand-in for server/i18n.mjs (scripts/creator-kit.mjs build): the tool speaks Chinese only, so the
// app's dictionaries (hundreds of KB) and its per-request language stay out of the bundle.
import { createTag } from '../../web/shared/i18n.js'

export const msg = createTag(null)
export const pageMsg = msg
export const localize = text => text
export const currentLanguage = () => 'zh'
export const withLanguage = (_lang, fn) => fn()
export const requestLanguage = () => 'zh'
