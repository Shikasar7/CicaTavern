// @ts-check
// 读小说: the books read (novel-vn.mjs), and a novel's text for 创作.


export function novelRoutes({ forge, novelVn }) {
  return [
    // 从小说抽取世界书 (web/books.js): a long text read a stretch at a time into worldbook entries; sent only by /run.
    ['GET', /^\/api\/novel$/, () => forge.novelGet()],
    ['POST', /^\/api\/novel$/, (_, body) => forge.novelStart(body ?? {})],
    ['PUT', /^\/api\/novel$/, (_, body) => forge.novelUpdate(body ?? {})],
    ['POST', /^\/api\/novel\/run$/, (_, body) => forge.novelRun(body ?? {})],
    ['POST', /^\/api\/novel\/digest$/, () => forge.novelDigest()],
    ['POST', /^\/api\/novel\/stop$/, () => forge.novelStop()],
    ['POST', /^\/api\/novel\/save$/, (_, body) => forge.novelSave(body ?? {})],
    ['DELETE', /^\/api\/novel$/, () => forge.novelDrop()],
    // 读小说 (web/novel-vn.js): a novel as a card and a chat read in the visual novel mode, its chapters marked as they open.
    ['POST', /^\/api\/novel-vn\/inspect$/, (_, body) => novelVn.inspect(body ?? {})],
    ['POST', /^\/api\/novel-vn$/, (_, body) => novelVn.create(body ?? {})],
    ['GET', /^\/api\/novel-vn\/([\w-]+)$/, ([id]) => novelVn.view(id)],
    ['PUT', /^\/api\/novel-vn\/([\w-]+)$/, ([id], body) => novelVn.update(id, body ?? {})],
    ['POST', /^\/api\/novel-vn\/([\w-]+)\/open$/, ([id], body) => novelVn.open(id, body?.chapter, { mark: body?.reading !== true })],
    // 普通阅读 (web/novel-reader.js): its bar, the paragraph it is at, 搜正文, and what 朗读 in each speaker's voice would take.
    ['GET', /^\/api\/novel-vn\/([\w-]+)\/reading$/, ([id]) => novelVn.reading(id)],
    ['PUT', /^\/api\/novel-vn\/([\w-]+)\/spot$/, ([id], body) => novelVn.keepPlace(id, body ?? {})],
    ['GET', /^\/api\/novel-vn\/([\w-]+)\/search$/, ([id], _, url) => novelVn.search(id, url.searchParams.get('q'))],
    ['GET', /^\/api\/novel-vn\/([\w-]+)\/aloud\/(\d+)$/, ([id, n]) => novelVn.aloud(id, n)],
    ['POST', /^\/api\/novel-vn\/([\w-]+)\/mark$/, ([id], body) => novelVn.mark(id, body ?? {})],
    ['POST', /^\/api\/novel-vn\/([\w-]+)\/stop$/, ([id]) => novelVn.stop(id)],
    ['GET', /^\/api\/novel-vn\/([\w-]+)\/cg\/(\d+)$/, ([id, n]) => novelVn.cg(id, n)],
    // 提前画 / 自动画: what a chapter needs drawn; a chapter put in the chat ahead (off its path) for its CG.
    ['GET', /^\/api\/novel-vn\/([\w-]+)\/needs\/(\d+)$/, ([id, n]) => novelVn.needs(id, n)],
    ['POST', /^\/api\/novel-vn\/([\w-]+)\/place$/, ([id], body) => novelVn.place(id, body?.chapter)],
  ]
}
