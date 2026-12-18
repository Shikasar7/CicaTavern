// 回合计数：每收到一条回复，就给这段对话记一回合。
// 回合数存在对话变量「回合计数.回合」里，每段对话各记各的。
// 记完以后用 CicaTavern.plugin.post 告诉右栏的面板重画。接口见工具包 api/cicatavern.md、api/tavern-helper.md。
const KEY = '回合计数'

function rounds() {
  const saved = getVariables({ type: 'chat' })[KEY]
  return Number(saved && saved.回合) || 0
}

eventOn(tavern_events.MESSAGE_RECEIVED, () => {
  const next = rounds() + 1
  insertOrAssignVariables({ [KEY]: { 回合: next } }, { type: 'chat' })
  CicaTavern.plugin.post({ type: 'rounds', value: next })
})

// 面板上点了「清零」会发消息过来。
CicaTavern.plugin.onMessage(message => {
  if (message && message.type === 'reset') {
    insertOrAssignVariables({ [KEY]: { 回合: 0 } }, { type: 'chat' })
    CicaTavern.plugin.post({ type: 'rounds', value: 0 })
  }
})
