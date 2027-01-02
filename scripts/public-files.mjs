// What may leave this repository: the release package, the phone app and the
// public source tree all go through publicFile(). The Claude subscription
// backend (server/subscription/) and its login stay here. Nothing public ships
// a script-host file (.vbs and the like): CicaTavern.exe (launcher/) starts the app.
import path from 'node:path'

const PRIVATE = [
  // The standalone ST extension ships through st-public, outside the app export.
  // Its tests depend on that source and on the local SillyTavern fixtures.
  // st-chat and st-variable-macros test the app's import compatibility.
  /(^|\/)test\/st-(?:e2e\/|(?!(?:chat|variable-macros)\.test\.mjs$)[\w-]+\.test\.mjs$)/,
  // Our test app for Android reply notifications stays out of the public source.
  /(^|\/)android\/reply-test(\/|$)/,
  // The private signing / promotion tooling is never shipped in public snapshots.
  /(^|\/)test\/patch-release\.test\.mjs$/,
  /(^|\/)server\/subscription(\/|$)/,
  // 官方附加包 (server/addons.mjs) are given out on their own, signed; what makes them stays with the key.
  /(^|\/)addons\/[^/]/,
  /(^|\/)scripts\/addon-pack\.mjs$/,
  /(^|\/)bin\/login\.mjs$/,
  /\.(vbs|vbe|wsf|ps1)$/i,
  /(^|\/)Login-AgentTavern\.cmd$/,
  /(^|\/)test\/subscription-[^/]*\.test\.mjs$/,
  /(^|\/)test\/local-paths\.mjs$/,
  /(^|\/)docs\/release-design\.md$/,
  /(^|\/)docs\/signpath-application\.md$/,
  /(^|\/)docs\/brand\/concepts(\/|$)/,
  // 工坊审核和发布: the owner's own tool (plans/19 第十六节). The tool for making a source (workshop-source.mjs) is public.
  /(^|\/)scripts\/workshop-review\.mjs$/,
  /(^|\/)test\/workshop-review\.test\.mjs$/,
  /(^|\/)test\/workshop-review-checks\.test\.mjs$/,
  /(^|\/)test\/workshop-review-paths\.test\.mjs$/,
  /(^|\/)test\/workshop-review-files\.test\.mjs$/,
  // 共同更新 in the review script (it imports it).
  /(^|\/)test\/workshop-proposals-review\.test\.mjs$/,
  // Its page (workshop-review-ui) and the push of the 官方源 to GitHub and the 国内镜像.
  /(^|\/)scripts\/workshop-review-ui\.(mjs|html)$/,
  /(^|\/)scripts\/workshop-official-push\.mjs$/,
  /(^|\/)test\/workshop-review-ui\.test\.mjs$/,
  // The review's whole run and its page for 扩展 (plans/90): they need the review scripts above.
  /(^|\/)test\/workshop-extensions-whole\.test\.mjs$/,
  /(^|\/)test\/workshop-review-extensions-page\.test\.mjs$/,
  // Uploading the 成人源 (plans/19-成人源亚马逊设置): the owner's own too, with its SigV4 client.
  /(^|\/)scripts\/workshop-adult-publish\.mjs$/,
  /(^|\/)scripts\/aws-sigv4\.mjs$/,
  /(^|\/)test\/workshop-adult-publish\.test\.mjs$/,
]

/** cp() filter: false for a private path (absolute or relative, either slash). */
export function publicFile(file) {
  const normal = path.resolve(file).split(path.sep).join('/')
  return !PRIVATE.some(pattern => pattern.test(normal))
}
