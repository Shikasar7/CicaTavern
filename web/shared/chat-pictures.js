// @ts-check
// 聊天发图 (plans/73 第二版): which of the pictures in a chat the model gets. The server puts a request together by it,
// and the page marks by it the pictures the model no longer sees, so both say the same.

/** At most this many in a message, and in a request. */
export const MAX_PICTURES = 4
const FILE = /^[\w-]{1,64}\.(png|jpg|jpeg|webp)$/

/** How large a picture is made to be sent, never larger than it is: as much as models look at (plans/73 §4). → { w, h } */
export function pictureSize(width, height) {
  const scale = Math.min(1, 2576 / Math.max(width, height), Math.sqrt(1_850_000 / (width * height)))
  return { w: Math.max(1, Math.floor(width * scale)), h: Math.max(1, Math.floor(height * scale)) }
}

/** The pictures on a message; what is not one (a damaged save, someone else's package) is left out. */
export const picturesOn = node => (Array.isArray(node?.pictures) ? node.pictures.filter(picture => FILE.test(picture?.file ?? '')) : [])

/** Those of a message the player has not switched off (以后不发给模型). */
export const activePictures = node => picturesOn(node).filter(picture => !picture.off)

/**
 * The pictures that go: the newest first, till there are MAX_PICTURES. Worked out from the branch each time and kept
 * nowhere, so the same branch always gives the same ones.
 * @param nodes - the messages the model reads word for word, oldest first: those after the last compaction, without the
 *   hidden and deleted ones (hide-floors.js withoutHidden)
 * @param taken - how many go already with the message being sent
 * @returns Map of message id → its files that go, in the message's order
 */
export function sentPictures(nodes, taken = 0) {
  const sent = new Map()
  let left = MAX_PICTURES - taken
  for (const node of [...nodes].reverse()) {
    if (left <= 0) break
    if (node.role !== 'user') continue
    const files = activePictures(node).slice(-left).map(picture => picture.file)
    if (!files.length) continue
    sent.set(node.id, files)
    left -= files.length
  }
  return sent
}
