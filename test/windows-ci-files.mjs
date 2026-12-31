// A reporter of node --test for test/windows-ci.mjs: a JSON line for each top-level test (or file that would not run):
// { file, seconds, ok }.
export default async function* (source) {
  for await (const { type, data } of source) {
    if (type !== 'test:pass' && type !== 'test:fail') continue
    if (data.nesting !== 0) continue
    yield `${JSON.stringify({ file: data.file ?? data.name, seconds: (data.details?.duration_ms ?? 0) / 1000, ok: type === 'test:pass' || data.todo !== undefined })}\n`
  }
}
