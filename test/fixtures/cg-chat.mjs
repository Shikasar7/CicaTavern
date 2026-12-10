// A card and a chat to look at CGs in (test/cg-zoom.test.mjs, and a test instance seeded by hand): three rounds, the
// last reply with three pictures (wide, tall, as the screen), and the card's CG group 「雨夜」 of two, marked in round 2.
import { writeCardPng } from '../../server/cards.mjs'
import { dataUrl, testPicture } from './test-pictures.mjs'

/** `call(pathname, { method, body })`: the app's API. → { card, chat, last } */
export async function seedCgChat(call) {
  const avatar = testPicture(64, 64)
  const card = await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(avatar, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '沈念念', description: 'x', first_mes: '雪下了一整夜。', extensions: {} } }).toString('base64') } })
  const row = (mes, user) => ({ name: user ? '小舟' : '沈念念', is_user: user, is_system: false, send_date: 'August 4, 2026 4:35am', mes, extra: {} })
  const rows = [{ user_name: '小舟', character_name: '沈念念', create_date: '2026-08-04@04h35m41s', chat_metadata: {} }, row('雪下了一整夜。', false)]
  rows.push(row('出门看看。', true), row('门外一片白。', false))
  rows.push(row('去河边。', true), row('河面结了冰。\n【CG|雨夜】\n她站在桥上。', false))
  rows.push(row('回去吧。', true), row('灯还亮着。她回头看了你一眼。', false))
  let chat = await call('/api/chats/import-sillytavern', { method: 'POST', body: { cardId: card.id, filename: '雪夜.jsonl', text: rows.map(one => JSON.stringify(one)).join('\n') } })
  const last = chat.path.filter(node => node.role === 'assistant').at(-1)
  for (const [w, h, tint] of [[1600, 640, 0], [640, 1500, 60], [1216, 832, 120]]) {
    chat = (await call(`/api/chats/${chat.id}/nodes/${last.id}/image/put`, { method: 'POST', body: { image: dataUrl(testPicture(w, h, tint)) } })).chat
  }
  const group = await call(`/api/cards/${card.id}/cgs`, { method: 'POST', body: { name: '雨夜' } })
  const groupId = group.id ?? group.group?.id ?? group.groups?.at(-1)?.id
  for (const [w, h] of [[1400, 900], [900, 1400]]) await call(`/api/cards/${card.id}/cgs/${groupId}/pictures`, { method: 'POST', body: { image: dataUrl(testPicture(w, h, 200)) } })
  return { card, chat, last }
}
