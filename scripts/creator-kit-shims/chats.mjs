// The creator kit's stand-in for server/chats.mjs (scripts/creator-kit.mjs build): the card checks reach it only through
// 创作角色卡's references (a chat's path), which a check never asks for; the real module reads the app's web files as it
// loads. What the bundled modules import from it is here, and throws if it is ever called.
const notInTheKit = name => () => {
  throw new Error(`${name}: not in the creator kit`)
}
export const activePath = notInTheKit('activePath')
export const latestState = notInTheKit('latestState')
