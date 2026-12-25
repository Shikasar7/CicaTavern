// 包里可以有别的文件，照普通的 ES 模块互相引用。
export function tidy(text) {
  return text
    .replace(/"([^"\n]*)"/g, '“$1”')
    .replace(/\n{3,}/g, '\n\n')
}
