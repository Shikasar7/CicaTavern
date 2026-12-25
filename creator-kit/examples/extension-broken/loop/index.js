// 故意写坏：死循环，页面卡住，什么都点不动。
export function activate() {
  for (;;) {}
}
