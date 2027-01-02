# 报错

[← 全部功能](README.md) · [更新公告](updates.md) · [GitHub 仓库](https://github.com/Shikasar7/CicaTavern)

CicaTavern 会弹出的报错：原文（中文和英文界面各一行）、什么时候出现、为什么、怎么办。按 启动与安装、模型与供应商、网络与代理、角色卡/世界书/预设导入、对话与生成、配图与声音、手机访问、更新、其他 排列。

<a id="err-launch-node-missing"></a>

## 打开时提示找不到 runtime\node.exe 或 Node.js

- 平台：Windows
- 原文：找不到 runtime\node.exe。
- 原文：可能被杀毒软件隔离了：从隔离区恢复它，或者把安装包重新解压一遍。
- 原文：找不到 Node.js：安装 Node 24 以上，或者用发布包里的 CicaTavern.exe。
- 原文：找不到 bin\launch.mjs：安装文件夹不完整，把安装包重新解压一遍。
- 出现在：双击 CicaTavern.exe 之后弹出的窗口
- 原因：CicaTavern.exe 只是个启动器，真正运行的是旁边 runtime 文件夹里自带的 node.exe 和 bin 文件夹里的程序。它们被杀毒软件隔离、没解压完整，或者直接在压缩包里双击了 exe（只解出了 exe 本身），就会这样。
- 解决：把整个压缩包解压到一个普通文件夹再运行；被隔离的话从杀毒软件的隔离区恢复，并把这个文件夹加进信任。

1. 不要在压缩软件的窗口里直接双击 CicaTavern.exe，先「全部解压」。
2. 解压出来的文件夹里应该有 runtime、bin、server、web 等文件夹，缺了就重新解压一遍。
3. 杀毒软件（包括 Windows 安全中心）报了 node.exe 的，从隔离区恢复。runtime\node.exe 是 Node.js 官方签名的原版。

<a id="err-launch-failed"></a>

## 双击没反应或提示没能启动

- 也叫：打不开、闪退、启动失败、点了没反应
- 平台：Windows
- 原文：CicaTavern没能启动。日志：{0}
- 原文：CicaTavern 没能启动（退出代码 {0}）。
- 原文：运行不了 {0}（错误 {1}）。
- 原文：没能启动：建立管道失败。
- 出现在：双击 CicaTavern.exe 之后
- 原因：后台服务没起来。弹窗里「日志」后面的几行就是服务自己说的原因，常见的是端口被占用、数据文件夹没有写入权限、文件被杀毒软件拦了。
- 解决：先看弹窗最后几行写了什么；看不懂就运行文件夹里的「排查问题（带控制台）.cmd」，在黑色窗口里看报错。

1. 弹窗里提到「端口 … 已被占用」的，见「端口 8790 被占用」一节。
2. 第一次打开时 Windows 弹「Windows 已保护你的电脑」的，见对应一节。
3. 服务的日志在 `%USERPROFILE%\.cicatavern\logs\server.log`。把日志或截图发到群里时，确认里面没有 API Key，并且把手机链接里 `#k=` 后面那串遮住：开着手机访问时日志里会有，那是口令。
4. 应用窗口用 Edge 或 Chrome 打开（没有地址栏）。两个都没装时会用默认浏览器打开 http://127.0.0.1:8790/ 。

<a id="err-port-in-use"></a>

## 端口 8790 被占用

- 也叫：端口占用、EADDRINUSE、另一个版本的酒馆
- 平台：Windows
- 原文：[CicaTavern] 端口 {0} 已被占用：可能已经在运行，直接打开 http://127.0.0.1:{0}/
- 原文：端口 {0} 上开着另一个版本的酒馆。关掉它，或者用 --port 换一个端口。
- 出现在：双击 CicaTavern.exe、运行「排查问题（带控制台）.cmd」时
- 原因：8790 端口已经有程序在用。多数时候是 CicaTavern 已经在后台开着（关掉窗口后服务还会再等一分钟才退出）；也可能是另一个版本的 CicaTavern，或者别的软件占了这个端口。
- 解决：先在浏览器里打开 http://127.0.0.1:8790/ 看看是不是已经能用。提示「另一个版本」时，在那个版本的「设置 → 更多 → 退出应用并停止后台服务」（旧版本叫「停止后台服务」）里停掉它，或者关掉所有窗口等一分钟再打开。

<a id="err-smartscreen"></a>

## Windows 已保护你的电脑

- 也叫：SmartScreen、蓝色弹窗、无法识别的应用、报毒
- 平台：Windows
- 原文：Windows 已保护你的电脑
- 英文：Windows protected your PC
- 出现在：第一次双击 CicaTavern.exe 时
- 原因：CicaTavern.exe 目前没有数字签名，Windows 对没见过的程序都会这样提示，不是病毒。
- 解决：点「更多信息」→「仍要运行」，之后不会再问。应用内更新下载的新版本也不会再问。

<a id="err-shortcut-failed"></a>

## 桌面快捷方式没建成

- 平台：Windows
- 原文：快捷方式没建成：{0}
- 原文：找不到要放快捷方式的文件夹。
- 原文：建不了快捷方式（IShellLink 不可用）。
- 原文：快捷方式保存不了：{0}
- 英文：Couldn't create the shortcut: {0}
- 出现在：设置 → 更多 → 桌面快捷方式、开始菜单快捷方式
- 原因：桌面文件夹找不到或没有写入权限（比如桌面被同步盘、公司策略接管），或者 Windows 的快捷方式组件不可用。
- 解决：可以手动建：在程序文件夹里右键 CicaTavern.exe（Windows 11 先点「显示更多选项」）→「发送到」→「桌面快捷方式」。

<a id="err-provider-key-rejected"></a>

## 供应商拒绝了请求：API Key 无效或没有权限

- 也叫：401、403、Unauthorized、Forbidden、invalid api key、密钥不对、key 失效
- 原文：{0} 拒绝了请求：API Key 无效或没有权限。（{1}）
- 英文：{0} rejected the request: the API key is invalid or lacks permission. ({1})
- 出现在：发出一轮对话、「从接口获取模型列表」、配图、朗读时
- 原因：供应商返回了 401 或 403：密钥填错、复制少了几位、已经删除或过期、这个密钥没有开通这个模型，或者密钥和 Base URL 不是同一家（比如国内站的密钥填了国际站地址）。括号里是供应商自己的原话。
- 解决：到供应商网站重新复制一份密钥，在「管理模型供应商…」里粘贴后点「从接口获取模型列表」检查。不要把 API Key 发到群里，截图前也遮住。

1. 打开顶栏模型选择最下面的「管理模型供应商…」（或 设置 → 模型 → 模型供应商），选这个供应商。
2. 粘贴新的 API Key（只要密钥本身，不要带前后的空格或「Bearer」）。
3. 点「从接口获取模型列表」：能列出模型就说明密钥和地址都对了。
4. 中转站的密钥只能配它自己的地址；Kimi、智谱等国内站和国际站的密钥不通用。

<a id="err-provider-key-moved"></a>

## 换了供应商的地址，要重新填 API Key

- 也叫：改了 Base URL 之后 401、换地址后缺密钥、密钥不见了、换中转站、换域名、换端口
- 原文：{0} 拒绝了请求：地址换了，原来保存的 API Key 没有带过去，要重新填。（{1}）
- 原文：地址换了：原来保存的密钥（{0}）不会带到新地址，要重新填。不填就保存，原来的会删掉；改回原来的地址就照旧用它。
- 原文：已保存。「{0}」换了地址，原来的 API Key 没有留下，要重新填
- 英文：{0} rejected the request: the address changed, so the saved API key was not sent. Enter the key again. ({1})
- 英文：The address changed: the saved key ({0}) won't go to the new one, so enter a key again. Saving without one deletes the saved key; put the old address back to keep using it.
- 英文：Saved. "{0}" moved to another address: its saved API key was not kept, so enter it again
- 出现在：在「模型供应商」里改了 Base URL，没有重新填 API Key，就点「从接口获取模型列表」或「保存」时
- 原因：保存的密钥只发给它原来的地址。Base URL 的开头（http 还是 https）、域名或端口换了，就算换了地址，旧密钥不会发过去，免得密钥落到别人手里。只改域名后面的路径（比如加上 /v1）不算。
- 解决：在「API Key」里粘贴新地址用的密钥再保存。还没保存的，把 Base URL 改回原来的，旧密钥就照旧能用；已经保存了的，旧密钥没有留底，要从供应商网站重新复制。不用密钥的本机服务不用管这条。

<a id="err-provider-404"></a>

## 供应商返回 404

- 也叫：404 Not Found、model not found、模型不存在
- 原文：{0} 返回 404：检查 Base URL 和接口类型，或者模型 ID 是否写对。（{1}）
- 英文：{0} returned 404: check the Base URL and API type, and that the model ID is spelled correctly. ({1})
- 出现在：发出一轮对话、「从接口获取模型列表」时
- 原因：请求的地址不存在。多半是 Base URL 少了或多了一段（比如 /v1），接口类型选错（Anthropic 接口和 OpenAI 兼容接口地址不一样），或者模型 ID 拼错、这个供应商没有这个模型。
- 解决：照供应商文档核对 Base URL；从模板新建一个供应商最省事。模型 ID 用「从接口获取模型列表」列出来的，不要手打。

<a id="err-provider-web-page"></a>

## 供应商返回的是网页，或者 405

- 也叫：405、405 Not Allowed、Method Not Allowed、nginx、返回 html、<html>、中转站返回网页、少了 /v1
- 原文：{0} 返回的是网页，不是接口的回答（{1}）：请求打到了它的网站上，没进 API。多半是 Base URL 末尾少了 /v1，OpenAI 兼容的地址一般写成 https://域名/v1；也可能填成了网站地址（有的中转站 API 是另一个域名），照它的文档核对。（{2}）
- 原文：{0} 返回的是网页，不是接口的回答（{1}）：请求打到了它的网站上，没进 API。多半是 Base URL 填成了网站地址（有的中转站 API 是另一个域名），或者接口类型选错了，照它的文档核对。（{2}）
- 原文：{0} 返回 405（这个地址不接受这种请求）：检查 Base URL 和接口类型。（{1}）
- 英文：{0} answered with a web page, not the API's reply ({1}): the request reached its web site, not the API. Most likely the Base URL is missing /v1 at the end: an OpenAI-compatible address is usually written https://domain/v1. Or it's the site's address (some relays have the API on another domain): check it against their docs. ({2})
- 英文：{0} answered with a web page, not the API's reply ({1}): the request reached its web site, not the API. Most likely the Base URL is the site's address (some relays have the API on another domain), or the API type is wrong: check it against their docs. ({2})
- 英文：{0} returned 405 (this address doesn't take this kind of request): check the Base URL and API type. ({1})
- 出现在：发出一轮对话时
- 原因：请求没进供应商的 API，打到了它的网站上：网站不接受这种请求，nginx 就回一个 405 的网页（偶尔是 404 的网页）。最常见的是「OpenAI 兼容」的 Base URL 末尾少了 /v1：酒馆在 Base URL 后面直接接 /chat/completions，不会自己补 /v1。也可能填的是中转站的网站地址，而它的 API 在另一个域名；或者接口类型选错了（比如这个站只转发 Chat Completions，选成了 Responses）。
- 解决：照中转站文档核对 Base URL，OpenAI 兼容的一般写成 https://域名/v1，Anthropic 接口不用写 /v1。改好后点「从接口获取模型列表」检查；还不行就把接口类型改成「OpenAI 兼容（Chat Completions）」再试。

<a id="err-provider-rate-limit"></a>

## 限流或额度用完了

- 也叫：429、Too Many Requests、rate limit、quota、insufficient_quota、RESOURCE_EXHAUSTED、额度不足、每天的额度、免费层、Free Tier、太挤了
- 原文：{0} 这个 Key 今天的额度用完了（429），约 {1}后恢复。换一个 Key，或者给它开通付费。（{2}）
- 原文：{0} 这个 Key 今天的额度用完了（429）。换一个 Key，或者给它开通付费。（{1}）
- 原文：{0} 一分钟内用得太多，被限流了（429），约 {1}后可以再发。别连着重试；每轮发得太长（上下文很大）也容易撞上，可以先压缩上下文。（{2}）
- 原文：{0} 一分钟内用得太多，被限流了（429），稍等一下再发。别连着重试；每轮发得太长（上下文很大）也容易撞上，可以先压缩上下文。（{1}）
- 原文：{0} 的额度或余额用完了（429）。去供应商那里充值，或者换一个 Key。（{1}）
- 原文：{0} 现在请求太频繁，被限流了（429）。稍后再试，或者先换个模型。（{1}）
- 原文：（已经自动重试了 {0} 次：这个模型这会儿比较挤，过一会再试，或者先换个模型。）
- 英文：{0}: this key's quota for today has run out (429); it comes back in about {1}. Use another key, or turn on billing for it. ({2})
- 英文：{0}: this key's quota for today has run out (429). Use another key, or turn on billing for it. ({1})
- 英文：{0} is limiting requests: too much in one minute (429). You can send again in about {1}. Don't retry over and over; very long turns (a large context) hit this limit too, so compacting the context helps. ({2})
- 英文：{0}: the quota or balance has run out (429). Top up with the provider, or use another key. ({1})
- 英文：{0} is limiting requests: too many right now (429). Try again later, or switch to another model for now. ({1})
- 英文：(Already retried {0} times automatically: this model is busy right now. Try again in a while, or switch to another model for now.)
- 出现在：发出一轮对话、配图时
- 原因：供应商返回了 429，不是你的网络问题。2.3.2 起按供应商的原话分开说：「今天的额度用完了」是这个 Key 当天能用的次数到了上限（Gemini 免费层每个模型每天只有很少几十次），会写多久后恢复；「一分钟内用得太多」是每分钟的请求次数或输入 token 到了上限，上下文很大时（几万 token 一轮）连着重试两三次就会撞上；「额度或余额用完了」是账户没钱或额度用尽；「请求太频繁」是供应商没说是哪种。
- 解决：今天的额度用完了就换一个 Key 或等它恢复，常用的话给 Key 所在的项目开通付费；一分钟的限流就等括号前写的时间再发，别连着点重试，上下文很大时先「压缩」；余额用完就去供应商网站充值。

<a id="err-tools-folder"></a>

## 文件工具：这个文件夹加不了

- 也叫：加不了文件夹、文件夹不能用、不能加整个盘、系统文件夹、手机上加文件夹
- 原文：CicaTavern 自己的文件夹不能用（里面有供应商的密钥）
- 英文：CicaTavern's own folders can't be used (your provider keys are there)
- 原文：系统的文件夹不能用
- 英文：System folders can't be used
- 原文：存密钥和登录信息的文件夹不能用
- 英文：Folders of keys and sign-ins can't be used
- 原文：不能加整个盘：选里面的一个文件夹
- 英文：A whole drive can't be added: pick a folder in it
- 原文：不能加整个用户文件夹：选里面的一个文件夹
- 英文：A whole user folder can't be added: pick a folder in it
- 原文：不能加网络上的文件夹（\\开头的）
- 英文：Network folders (starting with \\) can't be added
- 原文：没有这个文件夹
- 英文：There is no such folder
- 原文：打不开这个文件夹
- 英文：This folder can't be opened
- 原文：只能在运行 CicaTavern 的这台电脑上加文件夹
- 英文：Folders can only be added from the computer CicaTavern runs on
- 原文：只能在运行 CicaTavern 的这台电脑上打开
- 英文：It can only be turned on from the computer CicaTavern runs on
- 出现在：直连对话 → 文件工具 → 加文件夹、打开文件工具时
- 原因：为了不让助手碰到密钥、系统和别的账号的东西，有些地方永远加不了；整个盘和整个用户文件夹范围太大，也加不了。新文件夹和总开关只能在运行 CicaTavern 的电脑上操作，手机连过来不行。
- 解决：选具体的子文件夹，比如「文档」里放稿子的那一个。网络上的文件夹先拷到本机。手机上要用的，先在电脑上加一次。

<a id="err-tools-undo"></a>

## 文件工具：改动撤不回去

- 也叫：撤销失败、文件没改回去、旧版没了
- 原文：有的没能改回去（文件被占用、移走了，或者原来的位置变了）：{0}
- 英文：Some couldn't be put back (in use, moved, or their place has changed): {0}
- 原文：这一轮改动的旧版已经不在了（只留 30 天）
- 英文：The old versions of this turn's changes are gone (they are kept for 30 days)
- 出现在：直连对话 → 回复下面「撤销这一轮的文件改动」
- 原因：文件正被别的程序打开、被移走了，或者原来的文件夹换成了指到别处的链接；或者超过 30 天（旧版合计超过 500 MB 时，旧的先清掉）。
- 解决：关掉占用文件的程序再撤一次。移走了的，把文件放回原处再撤。旧版已经清掉的没有办法。

<a id="err-changes-undo"></a>

## 改动或删除撤不回来

- 也叫：撤销失败、还原失败、删不掉、文件被占用
- 原文：这条改动记录已经清掉了，撤不回来了
- 英文：This change record has been cleared, so it can't be undone
- 原文：这一条已经撤销过了
- 英文：This one has already been undone
- 原文：有文件正被别的程序占用，没有动它。关掉占用的程序再试一次（{0}）
- 英文：A file is in use by another program, so nothing was changed. Close that program and try again ({0})
- 原文：这是最后一个，不能删
- 英文：This is the last one, so it can't be deleted
- 原文：玩家后来改过的，插件不能盖掉：conflicts 只能是 'ask' 或 'mine'
- 英文：A plugin can't overwrite what the player changed since: conflicts must be 'ask' or 'mine'
- 原文：「{0}」已经删掉了。它在回收站里的话，先还原，再撤销这次改动
- 英文：“{0}” has been deleted. If it is in the recycle bin, restore it first, then undo this change
- 出现在：设置 → 更多 → 改动和回收站，提示里的「撤销」，删除角色卡、预设、世界书时，插件撤销自己的改动时
- 原因：第一、二条：记录只留 30 天，或者在别的窗口、别的设备上已经撤过、清掉了。第三条：有程序正开着这个文件（看图软件、压缩软件、杀毒软件），Windows 不让动它。第四条：至少要留一个你的角色和一个文风。第五条是给写插件的人看的。第六条：那次改的东西后来整个删掉了，没有地方可以改回去。
- 解决：被占用的，关掉那个程序再点一次，删除和还原都不会做到一半，东西还在原处。最后一个不想要的话，直接改它的名字和内容。改过又删掉的，在「回收站」里还原以后，那条改动还能撤。见[改动和回收站](data.md#changes-bin)。

<a id="err-provider-server-error"></a>

## 供应商服务出错或太忙

- 也叫：500、502、503、504、529、Internal Server Error、Bad Gateway、overloaded、high demand、UNAVAILABLE、模型繁忙
- 原文：{0} 那边的模型现在太忙了（{1}，是对方返回的，不是你的网络问题）。过几分钟再试；一直这样就换个模型，中转站没有这个模型时也可能这样报。（{2}）
- 原文：{0} 的服务器出错了（{1}，是对方的问题，不是你的设置）。稍后重试，或者先换个模型。（{2}）
- 英文：{0}'s model is too busy right now ({1}: that's their answer, not your network). Try again in a few minutes; if it keeps happening, switch models: a relay that doesn't have the model may answer this way too. ({2})
- 英文：{0} had a server error ({1}: a problem on their side, not your settings). Try again in a moment, or switch to another model for now. ({2})
- 出现在：发出一轮对话、配图、朗读时
- 原因：供应商那边出了问题（返回 5xx）。「太忙了」是 503、529 或原话里写着 high demand、overloaded：这个模型这会儿用的人太多，Gemini 免费层高峰时经常这样。其余是服务出错、维护，或者中转站自己的上游出错。都不是你的网络或设置问题。
- 解决：过几分钟重试，或者先换一个模型、换一家供应商。中转站经常这样的，可以问问中转站的群。

<a id="err-provider-no-channel"></a>

## 中转站没有能跑这个模型的渠道

- 也叫：无可用渠道、no available channel、model_not_found、distributor、分组没有这个模型、503、聊天正常写剧本报 503、创作报 503
- 原文：{0} 没有能跑这个模型的渠道（{1}）：多半是中转站的这个分组里没有它，或者渠道停了。换一个模型，或者到中转站看看这个 Key 的分组能用哪些模型。（{2}）
- 英文：{0} has no channel that runs this model ({1}): most likely the relay's group for your key doesn't include it, or the channel is down. Switch to another model, or check on the relay which models your key's group can use. ({2})
- 出现在：发出一轮对话、创作角色卡、写剧本、配图写提示词时
- 原因：中转站说这个 Key 所在的分组里没有渠道能跑这个模型。等一会儿没有用。聊天正常、别处才报，多半是那里用的是另一个模型：聊天页顶栏的模型只管那一段对话，创作角色卡用创作页右上角的，配图写提示词等小活用辅助模型，没选过的用默认模型。
- 解决：看看报错的地方用的是哪个模型，换成能用的：创作页右上角、「设置 → 模型 → 默认模型」，或「设置 → 配图与声音」里的辅助模型。

<a id="err-provider-responses"></a>

## 中转站和 Responses 接口对不上

- 也叫：param_override_invalid、operation append failed、operation not supported for type、参数覆盖、new_api_error、酒馆能用这里不能用、gemini 一直报错、中转站没有返回正文
- 原文：{0} 的中转站设置和 Responses 接口对不上：在「模型供应商」里把接口类型改成「OpenAI 兼容（Chat Completions）」再试。（{1}）
- 原文：{0} 的回复读不出来：这个中转站可能不支持 Responses 接口。在「模型供应商」里把接口类型改成「OpenAI 兼容（Chat Completions）」再试。
- 英文：{0}'s relay setup doesn't fit the Responses API: in Model providers, change its API type to "OpenAI-compatible (Chat Completions)" and try again. ({1})
- 英文：Couldn't read {0}'s reply: this relay may not support the Responses API. In Model providers, change its API type to "OpenAI-compatible (Chat Completions)" and try again.
- 出现在：发出一轮对话、配图写提示词、画场景时
- 原因：这个供应商的接口类型是「OpenAI Responses」，请求发到 …/responses，但中转站不是按这个接口配的。常见的有两种：中转站的渠道配了「参数覆盖」，要改的字段在这种请求里没有；或者中转站回的不是 Responses 的格式，读不出内容。用「OpenAI」模板建供应商再换成中转站地址时，接口类型就是 Responses。
- 解决：设置 → 模型 → 模型供应商，打开这个供应商，把「接口类型」改成「OpenAI 兼容（Chat Completions）」，Base URL 不用动，保存后再发一条。还是报 param_override_invalid 的话，是中转站渠道本身的设置问题，把报错里的 request id 发给站长。

<a id="err-provider-other"></a>

## 供应商返回了别的错误（余额不足、参数不对）

- 也叫：402、余额不足、Insufficient Balance、400、Bad Request、invalid parameter
- 原文：{0}：{1}
- 原文：生成失败
- 英文：{0}: {1}
- 英文：Generation failed
- 出现在：发出一轮对话、配图、朗读时
- 原因：供应商返回了上面几节以外的错误，冒号后面是它的原话。常见的：402 或「Insufficient Balance」「余额不足」是账户没钱了；400 多是请求参数这个模型不接受（温度、top-p、惩罚、额外请求参数、思考设置）；「生成失败」是供应商中途报错但没说原因。
- 解决：余额不足去供应商网站充值；400 的话检查这个供应商「高级」里填的温度、top-p、惩罚、额外请求参数、额外请求头，清空再试；还不行换个模型。看不懂原话可以截图问群（遮住 API Key）。

<a id="err-provider-no-key"></a>

## 供应商还没有填 API Key

- 原文：供应商「{0}」还没有填 API Key
- 英文：Provider "{0}" has no API key yet
- 出现在：发出一轮对话时
- 原因：选的模型属于一个没填 API Key 的供应商，或者改了它的 Base URL、没有重新填 Key（见[换了供应商的地址，要重新填 API Key](#err-provider-key-moved)）。本机或局域网里的模型服务（LM Studio、Ollama）不用密钥，别的都要。
- 解决：在「管理模型供应商…」里给它粘贴 API Key。手机应用和电脑版各存各的 Key，手机上要再填一次（多端同步默认也不带 Key）。

<a id="err-provider-form"></a>

## 保存供应商时提示填写不对

- 原文：API Key 里不能有空格或换行
- 原文：Base URL 不是有效的地址
- 原文：Base URL 只能是 http 或 https
- 原文：Base URL 里不要带账号密码，密钥填在 API Key 里
- 原文：至少填一个模型 ID
- 原文：把 Base URL 里的 PROJECT_ID 换成你的 Google Cloud 项目 ID（控制台顶部项目选择器里的「ID」）
- 英文：The API key can't contain spaces or line breaks
- 英文：The Base URL isn't a valid address
- 英文：The Base URL must be http or https
- 英文：Don't put a username or password in the Base URL. The key goes in the API Key field
- 英文：Add at least one model ID
- 英文：Replace PROJECT_ID in the Base URL with your Google Cloud project ID (the ID in the project picker at the top of the console)
- 出现在：管理模型供应商 → 保存
- 原因：填的内容格式不对。最常见的是复制密钥时带上了空格、换行，或者把整句「Authorization: Bearer …」都粘了进来。
- 解决：只粘贴密钥本身；Base URL 写成 https://… 开头的完整地址；模型至少留一个（可以点「从接口获取模型列表」填）。Gemini Agent Platform 的地址里要把 PROJECT_ID 换成自己的项目 ID。

<a id="err-provider-api-type"></a>

## 不支持的接口类型

- 原文：不支持的接口类型
- 原文：不支持的接口类型：{0}
- 英文：Unsupported API type
- 英文：Unsupported API type: {0}
- 出现在：导入别人分享的供应商文件、发出一轮对话时
- 原因：供应商的「接口类型」是这个版本不认识的，多半是文件来自更新的版本，或者文件被手动改过。
- 解决：把 CicaTavern 更新到最新版再导入；或者从模板新建这个供应商，重新粘贴密钥。

<a id="err-model-unavailable"></a>

## 模型后面显示「（不可用）」

- 也叫：模型不见了、模型没了、不可用
- 原文：{0}（不可用）
- 原文：供应商「{0}」已经删除，换一个模型再试
- 原文：这个对话选的是电脑上登录的 ChatGPT 会员，这里不能用，换一个模型再试
- 英文：{0} (unavailable)
- 英文：Provider "{0}" has been deleted. Pick another model and try again
- 英文：This chat uses the ChatGPT plan signed in on your computer, which can't be used here. Pick another model and try again
- 出现在：顶栏模型选择、创作角色卡和对话修改的模型选择
- 原因：这个对话（或这个窗口）记着的模型已经找不到了：供应商被删了，或者供应商的模型列表里删掉了这个模型。选的是「ChatGPT 会员」的模型时，是这台设备上没有登录：退出了登录，或者对话是同步到手机应用里的（手机应用不能登录）。
- 解决：在顶栏的模型选择里换一个现在有的模型，或者选「默认」。

<a id="err-google-token"></a>

## Google 没有发令牌

- 也叫：Vertex AI、Agent Platform、JSON 凭据、gcloud、invalid_grant
- 原文：Google 没有发令牌（{0} {1}）：gcloud 的登录可能过期了，重新运行 gcloud auth application-default login，再把新生成的文件选进来
- 原文：Google 没有给服务账号发令牌（{0} {1}）：密钥可能被删了或停用了，重新下载一份 JSON 密钥再试
- 英文：Google didn't give a token ({0} {1}): gcloud's login may have expired; run gcloud auth application-default login again and pick the new file
- 英文：Google didn't give the service account a token ({0} {1}): the key may have been deleted or disabled; download a new JSON key and try again
- 出现在：用「Gemini Agent Platform」供应商的 JSON 凭据发出对话、获取模型列表时
- 原因：用 JSON 凭据时，CicaTavern 先拿它向 Google 换一个临时令牌。gcloud 登录生成的凭据会过期；服务账号的密钥可能在 Google Cloud 控制台里被删掉或停用了。
- 解决：gcloud 凭据：重新运行 `gcloud auth application-default login`，在供应商里点「选择 JSON 凭据文件」选新生成的文件。服务账号：在控制台重新下载一份 JSON 密钥再选进来。JSON 凭据和密钥一样，不要发给别人。

<a id="err-google-project"></a>

## Google 不认地址里的项目

- 原文：{0} 不认地址里的项目：Base URL 里要填 Google Cloud 项目 ID（控制台顶部项目选择器里的「ID」，不是项目名称），并且 API Key 属于这个项目。（{1}）
- 英文：{0} does not accept the project in the address: the Base URL needs the Google Cloud project ID (the "ID" in the project picker at the top of the console, not the project name), and the API key must belong to that project. ({1})
- 出现在：用「Gemini Agent Platform」供应商时
- 原因：Base URL 里写的是项目名称而不是项目 ID，或者 API Key 属于另一个项目。
- 解决：在 Google Cloud 控制台顶部的项目选择器里复制「ID」那一列，替换 Base URL 里的项目部分；确认 API Key 是在这个项目里建的。

<a id="err-provider-unreachable"></a>

## 连不上模型供应商

- 也叫：连接超时、timeout、ETIMEDOUT、ECONNRESET、ECONNREFUSED、ENOTFOUND、socket hang up、aborted、海外接口连不上
- 平台：Windows、Mac、安卓
- 原文：连不上 {0}：检查 Base URL、网络和代理设置。（{1}）
- 原文：{0} 连上了，但一直没开始回答（请求超时）：多半是对方太忙、在排队，或者模型思考得太久。稍后再试、调低「努力程度」，或者先换个模型；本机模型或慢的中转，可以在供应商的「高级」里把「超时」调长。
- 原文：请求超时
- 英文：{0} can't be reached: check the Base URL, your network and the proxy settings. ({1})
- 英文：{0} was reached but never started answering (request timed out): most likely it is too busy or queueing, or the model is thinking for too long. Try again later, lower the effort, or switch to another model for now; for a model on this machine or a slow relay, raise the Timeout under the provider's Advanced.
- 英文：Request timed out
- 出现在：发出一轮对话、「从接口获取模型列表」、配图时
- 原因：请求没到达供应商，或者等了很久没回应。括号里是具体情况：「请求超时」是一直没回应，ECONNREFUSED 是地址那头没有服务，ENOTFOUND 是域名查不到（地址写错或网络不通），ECONNRESET、socket hang up 多是被网络或代理掐断。OpenAI、Anthropic、Gemini、OpenRouter 等海外服务在国内通常要走代理。
- 解决：先确认 Base URL 没写错，再看网络和代理。写着「连上了，但一直没开始回答」的不是网络问题（2.3.2 起分开说）：请求已经到了供应商，它太久（对话 10 分钟、获取模型列表 20 秒）没有开始回答，多半是太忙、在排队，或者思考设得太深，稍后再试、调低「努力程度」或者换个模型。

1. 电脑版：设置 → 连接 → 网络代理，选「跟随系统代理」或「指定代理地址」，并确认代理软件开着。下面会显示「现在走 …」，看是不是你的代理。
2. 供应商「网络」一栏设成「直连」的不走代理：国内服务（DeepSeek、Kimi、智谱等）用直连，海外服务要选「跟随酒馆的代理设置」。
3. 安卓版没有代理设置：海外服务要开手机上的加速器（全局模式，或者把 CicaTavern 加进分流）。
4. 本机的模型服务（Ollama、LM Studio）报 ECONNREFUSED：先把它开起来。

<a id="err-reply-cut-upstream"></a>

## 回复写到中途断开了

- 也叫：流式中断、输出到一半断了、文字消失、回复没了、上游中断、aborted、ECONNRESET、没写完
- 平台：Windows、Mac、安卓
- 原文：{0} 的回复写到中途，连接被上游（对方服务器，或中间的代理、网络）断开了。这不是 Base URL 或 Key 的问题，再试一次；总是这样就换个代理节点或模型。
- 原文：{0} 写到中途报错了，这是上游返回的错误：{1}
- 原文：这一轮没写完，写好的部分留下了。{0}
- 原文：⚠ 上游中断，没写完
- 原文：回复写到中途被上游断开了（连接被对方服务器、代理或网络切断，或者对方返回了错误），写好的部分留下了。可以重新生成。具体原因在 设置 → 更多 → 错误日志。
- 英文：{0}'s reply was cut off partway: the connection was closed upstream (by its server, or a proxy or the network in between). This isn't a Base URL or key problem. Try again, and if it keeps happening, switch proxy node or model.
- 英文：{0} failed partway through its reply. The error came from upstream: {1}
- 英文：This turn didn't finish. What was written has been kept. {0}
- 英文：⚠ Cut off upstream, not finished
- 英文：The reply was cut off upstream partway: its server, a proxy or the network closed the connection, or the provider returned an error. What was written has been kept. You can regenerate. The cause is in Settings → More → Error log.
- 出现在：回复已经开始输出之后
- 原因：问题出在上游，不是你点了停止，也不是 Base URL 或 Key 配错了：请求已经成功，回复写到一半，连接被对方服务器或中间的代理、网络切断，或者对方在中途返回了错误。
- 解决：已经写出的文字会留下来，回复下方标「⚠ 上游中断，没写完」，可以重新生成。这一轮写到一半的变量更新块、选项不算数，已经写完整的变量更新照常生效；这条回复不会自动配图、朗读或补写变量，也没有用量数字。总是断就换个代理节点或换个模型。

还没写出文字就断开的，这一轮不保存，你写的话放回输入框，提示写的是同一句「连接被上游断开」。

<a id="err-reply-app-closed"></a>

## 应用中途关掉了，回复没写完

- 也叫：闪退、被系统杀掉、后台被清掉、断电、死机、写到一半退出了、回复没了、turns
- 平台：Windows、Mac、安卓
- 版本：4.0.1 起
- 原文：⚠ 应用中途关掉了，没写完
- 原文：这条回复写到一半，应用被关掉了（在后台被系统停掉、退出了，或者设备断电），写好的部分留下了。可以点「继续生成」接着写，也可以重新生成。
- 英文：⚠ The app was closed, not finished
- 英文：CicaTavern was closed while this reply was being written (stopped by the system in the background, quit, or the device lost power). What was written has been kept. Use "Continue" to write on from it, or regenerate.
- 原文：应用上次关掉时，「{0}」有一条回复写到一半，没能放回对话里。写好的部分存在这个文件里，可以自己打开来看：{1}
- 英文：When the app last closed, a reply in “{0}” was half written and could not be put back into the chat. What was written is in this file, which you can open yourself: {1}
- 原文：应用上次关掉时，「{0}」有一条回复写到一半，写好的部分已经放回对话里
- 英文：When the app last closed, a reply in “{0}” was half written. What was written has been put back into the chat
- 出现在：再次打开应用后，那条回复的下方；设置 → 更多 → 错误日志
- 原因：回复写到一半，应用自己没了：手机在后台把它停掉、从最近任务里划掉、电脑上直接退出或者断电。
- 解决：写好的部分已经放回对话里，最多少最后一秒左右的字。变量、骰子和经营按写好的部分算过一次，不会重来。想要后面的，点「继续生成」；不满意就「重新生成」。已经发给供应商的照常计费，这一条没有用量数字。

- 还没写出文字应用就没了的，这一轮不保存。你打的话还在输入框里（见「[错误日志](data.md#error-log)」里说的草稿）。
- 错误日志里写着「没能放回对话里」的，是放回去的时候应用又被关掉了一次，或者那段对话已经不在原来的位置（在别处接着玩过、退回过）。写好的部分在日志说的那个文件里，用记事本（Mac 上用「文本编辑」）就能打开，复制要用的就行；路径开头的 ~ 是你的用户文件夹，在 Windows 上换成 %USERPROFILE% 就能粘贴到资源管理器里打开，Mac 上在访达里按 ⌘⇧G，原样粘贴就行。手机上这个文件在应用自己的目录里，自己打不开。文件一直留着，不要了可以自己删；删掉那段对话时一起删。
- 直连对话里用着文件工具的那一轮不会这样留下。
- 总是在后台被停掉，见「[手机切到后台时回复被掐断](devices.md#phone-background)」。

<a id="err-chatgpt-sign-in"></a>

## ChatGPT 登录没成功

- 也叫：ChatGPT 登录失败、登录不上、浏览器没反应、一直等待登录、access_denied、other_account、client_changed、换账号登录不了
- 平台：Windows、Mac
- 原文：你没有同意，所以没有登录。
- 原文：等了太久没有登录，已经停下了。要登录就再点一次。
- 原文：这次登录的是另一个 ChatGPT 账号，还没有换过去。要换成它，请再登录一次。
- 原文：这次登录没有允许使用会员额度，原来的登录没有动。
- 原文：连不上 OpenAI（{0}）。检查网络，以及「设置 → 连接 → 网络代理」里的代理是否在运行。
- 原文：OpenAI 没有答应这次请求（{0}），过一会儿再试。
- 原文：ChatGPT 没有完成登录（{0}），请再登录一次。
- 原文：OpenAI 发来的登录信息核对不上（{0}），没有登录。请再试一次；还是这样的话，看看这台电脑的时间准不准。
- 原文：登录成功了，但没能存到这台电脑上（{0}），请再登录一次。
- 原文：登录没能开始（{0}），请再试一次。
- 原文：这次登录已经停下了。
- 原文：这次登录对不上，请回到 CicaTavern 重新登录。
- 原文：没有登录。可以关掉这个页面，回到 CicaTavern。
- 英文：You didn't agree, so you weren't signed in.
- 英文：The sign-in took too long and was stopped. Click the button again to sign in.
- 英文：You signed in with a different ChatGPT account. It hasn't been switched yet: sign in once more to switch to it.
- 英文：This sign-in didn't allow CicaTavern to use your plan. Your earlier sign-in is unchanged.
- 英文：Can't reach OpenAI ({0}). Check your network, and whether the proxy in "Settings → Connection → Network proxy" is running.
- 英文：OpenAI didn't accept this request ({0}). Try again in a while.
- 英文：ChatGPT didn't finish the sign-in ({0}). Sign in again.
- 英文：The sign-in details OpenAI sent didn't check out ({0}), so you weren't signed in. Try again. If it keeps happening, check that this computer's clock is right.
- 英文：The sign-in worked but couldn't be saved on this computer ({0}). Sign in again.
- 英文：The sign-in couldn't start ({0}). Try again.
- 英文：This sign-in was stopped.
- 英文：This doesn't match the sign-in in progress. Go back to CicaTavern and sign in again.
- 英文：You weren't signed in. You can close this page and go back to CicaTavern.
- 出现在：点「Continue with ChatGPT」登录时，「模型供应商」的「ChatGPT 会员」那一页，或者登录完浏览器回到的页面
- 原因：在浏览器里没点同意、超过十分钟没登录、登录的是另一个账号，或者电脑连不上 OpenAI。括号里是出错的代码。以前登录过的，这次没成功也不影响，原来的登录还能用。
- 解决：多数情况再登录一次就行。换账号时头一次会停下来问一声，再登录一次才换过去。

1. 连不上 OpenAI：浏览器打得开不代表 CicaTavern 也走了代理。看「设置 → 连接 → 网络代理」，下面那行「现在走 …」才是它实际走的路。
2. 登录信息核对不上：看看电脑的日期、时间和时区准不准，改好再登录。
3. 没能存到这台电脑上：看看磁盘满没满，数据文件夹能不能写入。
4. 浏览器说「这次登录对不上」：多半是打开了上一次的登录页。关掉它，回到 CicaTavern 重新点登录。
5. 登录要在运行 CicaTavern 的那台电脑的浏览器里完成，把登录地址发到手机上打开没有用。
6. 点了登录，OpenAI 的页面一打开就报错：回到 CicaTavern 点「取消」，再登录一次，会重新登记。

<a id="err-chatgpt-signed-out"></a>

## ChatGPT 没登录、登录失效或没有额度权限

- 也叫：ChatGPT 要重新登录、登录过期、没有额度权限、没有允许使用会员额度、没有取到模型、模型没有拿到
- 平台：Windows、Mac、手机浏览器
- 原文：还没登录 ChatGPT：到「模型供应商」的「ChatGPT 会员」里登录，或者换一个模型
- 原文：还没登录 ChatGPT：到「模型供应商」的「ChatGPT 会员」里登录。
- 原文：ChatGPT 的登录失效了：到「模型供应商」的「ChatGPT 会员」里重新登录，或者换一个模型
- 原文：ChatGPT 的登录失效了：到「模型供应商」的「ChatGPT 会员」里重新登录。
- 原文：登录失效了，要重新登录才能接着用。
- 原文：OpenAI 没有接受这次登录：到「模型供应商」的「ChatGPT 会员」里重新登录。（{0}）
- 原文：ChatGPT 登录了，但没有允许使用会员额度：到「模型供应商」的「ChatGPT 会员」里重新登录并同意，或者换一个模型
- 原文：ChatGPT 登录了，但没有允许使用会员额度：到「模型供应商」的「ChatGPT 会员」里重新登录，并同意使用会员额度。
- 原文：你登录了，但没有允许使用会员额度，所以还不能聊天。重新授权时把这一项勾上，或者改用 API Key。
- 原文：还没有取到 ChatGPT 会员的模型：到「模型供应商」的「ChatGPT 会员」里点「重新获取」，或者换一个模型
- 原文：OpenAI 没有列出这个账号能用的模型，过一会儿再试。
- 英文：You're not signed in to ChatGPT: sign in under "ChatGPT plan" in "Model providers", or pick another model
- 英文：You're not signed in to ChatGPT: sign in under "ChatGPT plan" in "Model providers".
- 英文：Your ChatGPT sign-in has expired: sign in again under "ChatGPT plan" in "Model providers", or pick another model
- 英文：Your ChatGPT sign-in has expired: sign in again under "ChatGPT plan" in "Model providers".
- 英文：Your sign-in has expired. Sign in again to keep using it.
- 英文：OpenAI didn't accept your sign-in: sign in again under "ChatGPT plan" in "Model providers". ({0})
- 英文：You're signed in to ChatGPT, but didn't allow CicaTavern to use your plan: sign in again under "ChatGPT plan" in "Model providers" and allow it, or pick another model
- 英文：You're signed in to ChatGPT, but didn't allow CicaTavern to use your plan: sign in again under "ChatGPT plan" in "Model providers" and allow it.
- 英文：You're signed in, but you didn't allow CicaTavern to use your plan, so you can't chat yet. Allow it when you authorize again, or use an API key instead.
- 英文：The ChatGPT plan's models haven't been fetched yet: open "ChatGPT plan" in "Model providers" and click "Fetch again", or pick another model
- 英文：OpenAI listed no models this account can use. Try again in a while.
- 出现在：对话用着「ChatGPT 会员」的模型发出一轮时，或者打开「模型供应商」的「ChatGPT 会员」时
- 原因：退出过登录、很久没用登录过期了、在 ChatGPT 那边断开了 CicaTavern，或者登录时没有同意使用会员额度。后两句是登录好了，但模型列表没有取到。
- 解决：在运行 CicaTavern 的电脑上打开「设置 → 模型 → 模型供应商」，点「ChatGPT 会员」重新登录，并同意使用会员额度。模型没取到就点「重新获取」。不想用了，在对话顶栏换一个模型，写好的剧情不受影响。

<a id="err-chatgpt-usage"></a>

## ChatGPT 用量到上限或被限流

- 也叫：会员额度用完了、5 小时额度、每周上限、用量上限、subscription_sharing_usage_limit_exceeded、429
- 平台：Windows、Mac、手机浏览器
- 原文：ChatGPT 的用量到上限了，可能是会员额度，也可能是你给 CicaTavern 设的用量上限。到 {0} 查看和管理，或者先换个模型。
- 原文：ChatGPT 现在请求太频繁，被限流了（429）。稍后再试，或者先换个模型。（{0}）
- 英文：ChatGPT has reached a usage limit. It may be your plan's own limit, or one you set for CicaTavern. Check and manage it at {0}, or switch to another model for now.
- 英文：ChatGPT is limiting requests: too many right now (429). Try again later, or switch to another model for now. ({0})
- 出现在：用「ChatGPT 会员」的模型发出一轮对话、写卡或调用辅助模型时
- 原因：会员额度用完了，或者用到了你在 ChatGPT 里给 CicaTavern 设的上限，CicaTavern 分不清是哪一种。「请求太频繁」是短时间里发得太多。
- 解决：点「ChatGPT 会员」那一页的「管理用量 ↗」，看是哪一个上限、什么时候恢复。急着玩就在顶栏换一个别的供应商的模型。CicaTavern 不会自己改用别的供应商，免得你不知情花了别处的钱。

<a id="err-chatgpt-refused"></a>

## ChatGPT 账号、地区或内容不支持

- 也叫：工作区不能用、企业账号、团队账号、地区限制、subscription_sharing_user_not_eligible、subscription_sharing_unsupported_capability、403
- 平台：Windows、Mac、手机浏览器
- 原文：这个 ChatGPT 账号或工作区不能在其他应用里使用会员额度。换一个账号登录，或者换个模型。
- 原文：OpenAI 拒绝了请求，可能是你所在的地区不能用。（{0}）
- 原文：这个请求里有 ChatGPT 会员额度不支持的内容。（{0}）
- 英文：This ChatGPT account or workspace can't use its plan in other apps. Sign in with another account, or switch to another model.
- 英文：OpenAI refused the request. It may not be available in your region. ({0})
- 英文：This request has something in it that can't be used with a ChatGPT plan. ({0})
- 出现在：用「ChatGPT 会员」的模型时
- 原因：能不能在别的应用里用会员额度，由 OpenAI 按账号、工作区和地区定。「不支持的内容」指请求里带了会员额度不收的项目，括号里写着是哪一项。
- 解决：账号或工作区不能用：换一个 ChatGPT 账号登录，或者用别的供应商。地区不能用：看代理走的是哪里。「不支持的内容」不用反复重试，换一个模型，再把「设置 → 更多 → 错误日志」发给开发者。

<a id="err-chatgpt-not-allowed"></a>

## 现在不能用 ChatGPT 会员额度

- 也叫：chatgpt_not_allowed、手机上用不了会员额度、插件用不了 ChatGPT、自动补写被跳过、辅助模型用不了会员额度
- 平台：Windows、Mac、手机浏览器
- 原文：ChatGPT 会员额度现在只能在运行 CicaTavern 的电脑上用。要在这台设备上用，先在那台电脑上打开「模型供应商」的「ChatGPT 会员」，勾上「从我的其他设备打开时也能用」；或者换个模型。
- 原文：自动做的小活现在不用 ChatGPT 会员额度。要用的话，在「模型供应商」的「ChatGPT 会员」里勾上「自动做的小活也用会员额度」；或者给辅助模型换个模型。
- 原文：卡片、脚本和插件自己调用模型时，现在不能用 ChatGPT 会员额度。要用的话，在「模型供应商」的「ChatGPT 会员」里勾上「卡片、脚本和插件也能用」；或者换个模型。
- 原文：只能在运行 CicaTavern 的电脑上操作
- 英文：Your ChatGPT plan can only be used on the computer CicaTavern runs on for now. To use it on this device, open "ChatGPT plan" in "Model providers" on that computer and turn on "Use the plan from my other devices too". Or switch to another model.
- 英文：Small automatic jobs don't use your ChatGPT plan right now. To let them, turn on "Use the plan for small automatic jobs too" under "ChatGPT plan" in "Model providers", or pick another helper model.
- 英文：Cards, scripts and plugins can't use your ChatGPT plan for their own model calls right now. To let them, turn on "Let cards, scripts and plugins use the plan too" under "ChatGPT plan" in "Model providers", or switch to another model.
- 英文：This can only be done on the computer CicaTavern runs on
- 出现在：手机打开电脑上的酒馆时、应用自动做事时，或者卡片、脚本、插件调用模型时
- 原因：会员额度默认只用在你自己在电脑上发起的事上。这三种情况各有一个开关，都关着。登录、退出和改开关，只能在运行 CicaTavern 的电脑上做。
- 解决：到那台电脑上打开「设置 → 模型 → 模型供应商 → ChatGPT 会员」，勾上对应的开关，见「ChatGPT 会员额度的三个开关」。不想用会员额度，就给对话或辅助模型换一个别的供应商的模型。

<a id="err-chatgpt-connection"></a>

## 连不上 ChatGPT，或者写到一半断了

- 也叫：ChatGPT 超时、ChatGPT 断线、ChatGPT 太忙、5xx、503、一直不回答、连接断开
- 平台：Windows、Mac、手机浏览器
- 原文：连不上 ChatGPT：检查网络，以及「设置 → 连接 → 网络代理」里的代理是否在运行。（{0}）
- 原文：连上 ChatGPT 了，但等了 {0} 分钟一直没开始回答。稍后再试，或者调低「努力程度」。
- 原文：ChatGPT 的回复写到中途，连接断开了。再试一次；总是这样就换个代理节点。
- 原文：ChatGPT 写到中途，连着 {0} 分钟没有发来任何内容，应用断开了连接。可以再试一次。
- 原文：ChatGPT 那边现在太忙或者出错了（{0}，是对方返回的，不是你的网络问题）。过几分钟再试，或者先换个模型。（{1}）
- 原文：ChatGPT 写到中途报错了：{0}
- 原文：ChatGPT 报错了：{0}
- 原文：CicaTavern 正在关闭
- 英文：Can't reach ChatGPT: check your network, and whether the proxy in "Settings → Connection → Network proxy" is running. ({0})
- 英文：ChatGPT was reached but hadn't started answering after {0} minutes. Try again later, or lower the "Effort".
- 英文：The connection closed partway through ChatGPT's reply. Try again, and if it keeps happening, switch proxy node.
- 英文：ChatGPT stopped partway through its reply and sent nothing for {0} minutes, so the app closed the connection. You can try again.
- 英文：ChatGPT is too busy or had an error ({0}: that's their answer, not your network). Try again in a few minutes, or switch to another model for now. ({1})
- 英文：ChatGPT failed partway through its reply: {0}
- 英文：ChatGPT returned an error: {0}
- 英文：CicaTavern is closing
- 出现在：用「ChatGPT 会员」的模型发出一轮，或者点「重新获取」时
- 原因：「连不上」是网络或代理的问题；「太忙或者出错」是 OpenAI 那边的问题；写到中途断开，多半是代理或网络不稳。还没出字就断开的，会自动换一条连接再试一次；对方太忙时会自动再试两次，都不行才报错。
- 解决：先看「设置 → 连接 → 网络代理」里「现在走 …」那一行对不对，再试一次。总是写到一半断，就换一个代理节点。对方太忙就过几分钟再试，或者先换个模型。

写到中途断开的，写好的部分会留下，可以重新生成。断开以后重新连上的第一轮没有缓存，会慢一点、多用一些额度，见「ChatGPT 会员额度不能做什么」。

<a id="err-codex"></a>

## Codex 画不了

- 也叫：Codex 没登录、没装 Codex、Codex 画图失败、Codex 用量上限、codex login
- 平台：Windows、Mac
- 原文：没装 Codex
- 原文：Codex 没登录
- 原文：还不能用
- 原文：没找到 Codex：先装好 Codex CLI（npm i -g @openai/codex），再在终端运行 codex login 登录。
- 原文：Codex 没登录或登录过期了：在终端运行 codex login 再试。
- 原文：Codex 的用量到上限了，等额度恢复再画。
- 原文：Codex 十分钟还没画完，停下了。
- 英文：Codex not installed
- 英文：Codex not signed in
- 英文：Not ready yet
- 英文：Codex not found: install the Codex CLI (npm i -g @openai/codex), then run codex login in a terminal.
- 英文：Codex isn't signed in, or the sign-in has expired: run codex login in a terminal and try again.
- 英文：Codex has reached its usage limit. Draw again once it resets.
- 英文：Codex hadn't finished after ten minutes, so it was stopped.
- 出现在：画图方式选了「Codex（本机）」时，设置里和画图时
- 原因：这台电脑上没装 Codex CLI、没登录或登录过期了，或者 ChatGPT 账号的用量到了上限。
- 解决：按「设置 → 配图与声音 → 配图 → 画图方式」里 Codex 下面的「使用说明」装好、登录，再点「重新检查」。用量到上限就等额度恢复，或者先换别的画图方式。见「用 Codex 画图」。

<a id="err-phone-drawing"></a>

## 手机上本地画图连不上、画不出来

- 也叫：本机生图用不了、Metheus 连不上、Nightmare 连不上、Kroma 连不上、令牌不对、8081 端口被占、画到一半断开
- 平台：安卓
- 原文：没连上画图的应用：先打开 Metheus 或 Nightmare Mobile，在它的设置里打开 API，再画。
- 原文：没连上 Metheus：打开它，在它的设置里打开「本地图片 API」，留在后台别划掉，再画。
- 原文：没连上 Nightmare Mobile：打开它，在它的设置里打开 API，再画。
- 原文：{0} 没有回应：它在后台被系统冻住了。要是一退到后台就这样，在手机的「设置 → 应用」里找到它，在耗电管理里允许它在后台运行；要是画了几张才这样，多半是手机太热，放凉一会再画。
- 原文：{0} 端口上是别的应用（比如 Local Dream），不是 Metheus：在 Metheus 的 API 设置里换一个端口，再把「Metheus 端口」改成一样的。
- 原文：Nightmare 的令牌没填或者不对：在它设置里的 API 那一栏点「复制令牌」，粘贴到「配图与声音 → 画图方式」里。
- 原文：Metheus 没有交出图：可能被它自己的内容过滤拦下了（成年人可以在它的设置里打开「显示成人内容」），也可能画的时候出了错，打开它的界面能看到原因。
- 原文：{0} 画到一半断开了：多半是内存不够，被系统关掉了。重新打开它，关掉别的大应用，或者换个小一点的模型再试。
- 原文：{0} 一直在画别的图，等了几分钟还没轮到：等它画完再试。
- 英文：No drawing app connected: open Metheus or Nightmare Mobile, turn on the API in its settings, then draw again.
- 英文：Can't reach Metheus: open it, turn on Local picture API in its settings, leave it in the background (don't swipe it away), then draw again.
- 英文：Can't reach Nightmare Mobile: open it, turn on the API in its settings, then draw again.
- 英文：{0} isn't answering: the system has frozen it in the background. If that happens as soon as it leaves the screen, find it under Apps in the phone's settings and allow it to run in the background in its battery settings. If it happens after a few pictures, the phone is most likely too hot: let it cool down, then draw again.
- 英文：Port {0} belongs to another app (Local Dream, for example), not Metheus: pick another port in Metheus's API settings, then set Metheus port to the same number.
- 英文：The Nightmare token is missing or wrong: tap Copy token under API in its settings, and paste it in Pictures & sound → Image backend.
- 英文：Metheus handed over no picture: its own content filter may have stopped it (adults can turn on Adult content in its settings), or something went wrong while drawing. Open it to see why.
- 英文：{0} disconnected partway: most likely the system closed it for lack of memory. Open it again, close other large apps, or try a smaller model.
- 英文：{0} has been drawing something else for minutes: try again once it finishes.
- 出现在：画图方式选了「本机生图（手机上的应用）」时，设置里和画图时
- 原因：那个画图应用没打开、被系统关掉了、没打开它的 API，令牌或端口对不上，或者它自己没画成。
- 解决：先打开那个应用，在它里面画一张，看它自己能不能出图；再确认它的 API 开着，回到「画图方式」点「重新检查」。一切到 CicaTavern 就连不上的，是系统把它冻住了：在手机的「设置 → 应用」里找到它，在耗电管理里允许它在后台运行。已经允许了、连着画几张才卡住的，是手机太热：温度降下来它会自己接着画，应用最多等两分钟；拔掉充电线、隔一会画一张会好很多。用应用分身或工作资料装的，要和 CicaTavern 装在同一个空间里。见「在手机上本地画图」。

<a id="err-proxy-address"></a>

## 代理地址格式不对

- 在哪：设置 → 连接 → 网络代理
- 平台：Windows、Mac
- 原文：代理地址要写成 http://127.0.0.1:7890 这样（只支持 HTTP 代理）
- 英文：Write the proxy address like http://127.0.0.1:7890 (HTTP proxies only)
- 出现在：「指定代理地址」保存时
- 原因：只支持 HTTP 代理，地址要写全 http://、IP 和端口。socks5:// 开头的不行。
- 解决：填代理软件里显示的 HTTP 端口或混合端口，比如 Clash 常见的 http://127.0.0.1:7890 （以你软件里显示的为准）。也可以直接选「跟随系统代理」。安卓版没有这个设置。

<a id="err-failed-to-fetch"></a>

## 页面提示 Failed to fetch

- 也叫：Load failed、NetworkError、页面没反应、点什么都报错
- 原文：Failed to fetch
- 原文：Load failed
- 出现在：页面上点任何按钮时
- 原因：页面连不上后台服务。最常见的是所有窗口关掉约一分钟后服务自动退出了，或者在「退出应用并停止后台服务」之后还开着旧页面；手机访问时，电脑上的酒馆关了或者电脑睡眠了。
- 解决：从桌面图标（或 CicaTavern.exe）重新打开，页面会重新连上。手机访问的话，先确认电脑上的 CicaTavern 开着。

<a id="err-request-failed"></a>

## 请求失败（数字）

- 也叫：请求失败（500）、请求失败（502）、请求失败（404）
- 原文：请求失败（{0}）
- 英文：Request failed ({0})
- 出现在：页面上的各种操作
- 原因：后台服务回了一个错误，但没说原因。500 多半是程序自己出错；404 常见于刚更新、页面和后台不是同一个版本；502、504 常见于中间隔着代理或网关。
- 解决：先刷新页面再试一次。还出现的话，打开 设置 → 更多 → 错误日志，复制后连同操作步骤发给开发者。

<a id="err-card-asset-pack"></a>

## 角色卡的素材包下载失败

- 原文：素材下载失败，请检查网络后重试。
- 原文：素材包清单无效，请检查版本、文件名、HTTPS 地址、格式、大小和 SHA-256。
- 原文：素材内容与清单不符，已停止下载。请联系作者检查文件。
- 英文：Could not download the asset. Check your connection and try again.
- 英文：Invalid asset manifest. Check the version, file names, HTTPS URLs, formats, sizes and SHA-256 hashes.
- 英文：Download stopped. The asset does not match the manifest. Ask the author to check the files.
- 出现在：导入角色卡，或在角色卡菜单选「下载或更新素材包…」时。
- 原因：素材站不允许直连、地址会跳转，或者作者改了文件但没有同步修改卡里的清单。
- 解决：检查能否直接连接素材站，再点一次下载。它不会重下已通过校验的文件。清单或文件不符时，请作者确认文件格式、字节数和摘要，更新角色卡。应用不接受内网地址或重定向。

<a id="err-card-relay"></a>

## 卡片界面替连接没连上

- 也叫：卡片自带 API、状态栏联网、经 CicaTavern 连接
- 原文：替卡片界面连接 {0} 没有连上：{1}
- 原文：{0} 是这台电脑或局域网里的地址，要先允许这张卡连接它
- 原文：查不到 {0} 实际指向哪里（网络代理或 TUN 模式接管了域名解析），要先允许这张卡连接它
- 原文：没有允许这张卡经 CicaTavern 连接 {0}
- 原文：不能转发到 CicaTavern 自己
- 原文：不支持的请求方法：{0}
- 原文：要转发的内容太大
- 英文：Couldn't reach {0} for the card's UI: {1}
- 英文：{0} is on this computer or your local network: allow this card to connect to it first
- 英文：Can't tell where {0} really leads (a network proxy or TUN mode handles name lookups): allow this card to connect to it first
- 英文：This card isn't allowed to connect to {0} through CicaTavern
- 英文：Can't relay to CicaTavern itself
- 英文：Unsupported request method: {0}
- 英文：Too much to relay
- 出现在：角色卡自带的网页界面（状态栏、面板）自己去连某个网址时
- 原因：有的卡的界面带自己的 API 设置，浏览器直连不上时会改由 CicaTavern 代为连接。地址连不上、你没允许，或者它要连的是 CicaTavern 自己的地址、发的内容超过 10 MB，都会这样。
- 解决：在角色卡菜单「⋯ → 卡片界面权限…」里允许这个地址；海外地址要开好代理。卡要连 CicaTavern 自己的，这张卡的界面在这里用不了，不影响正常对话。

<a id="err-import-too-large"></a>

## 导入的文件太大

- 原文：文件太大
- 原文：图片太大
- 英文：File is too large
- 英文：Image is too large
- 出现在：导入角色卡、世界书、预设，导入存档时
- 原因：角色卡、世界书、预设文件超过约 110 MB（以前是约 30 MB），存档超过 40 MB，或者 PNG 角色卡里藏的数据解压后太大。
- 解决：确认选的是角色卡本身，不是整个文件夹打成的包。特别大的卡可以先在 SillyTavern 里导出成 JSON 再导入。

<a id="err-sim-settings"></a>

## 经营设置没有加载

- 原文：经营设置读取失败，尚未加载这张卡的配置
- 英文：Could not load this card’s management settings.
- 出现在：角色卡 → 模拟经营设置
- 原因：网络中断或后台没能读出这张卡的经营设置。为避免覆盖原配置，这时不会打开可保存的表单。
- 解决：检查连接和后台服务，点「重试」。提示消失后，也可以重新打开经营设置。

<a id="err-card-sort-size"></a>

## 角色卡按大小排序时读不到大小

- 也叫：按大小排序失败、大小未知、大小读取失败
- 原文：当前后台不支持按大小排序，请更新并重启后台服务。
- 原文：读取角色卡大小失败，保留原来的顺序。
- 原文：大小读取失败
- 原文：部分角色卡的大小暂时读不到，已放在各组末尾。
- 英文：Update and restart the server to sort cards by size.
- 英文：Couldn't read card sizes. Kept the previous order.
- 英文：Size unavailable
- 英文：Some card sizes are unavailable. These cards appear last in each group.
- 出现在：左栏 → 角色卡 → 按大小
- 原因：后台还在运行旧版本，或者统计时文件正在变化、暂时读不到。这不表示卡片内容丢失了。
- 解决：如果提示后台不支持，先保存正在编辑的内容，退出应用并停止后台服务，更新后重新启动。其他情况先点「重试」；仍读不到时先用「手动排序」，检查数据目录能否读取。

<a id="err-import-card"></a>

## 角色卡导入失败

- 也叫：导入不了、读不出角色卡、不是角色卡
- 原文：无法解析角色卡 JSON
- 原文：角色卡缺少 name 字段
- 原文：这张 PNG 里没有角色卡数据
- 原文：「{0}」是{1}，不是角色卡
- 原文：「{0}」里没有角色卡的内容，没有导入
- 原文：认不出「{0}」是什么文件，没有导入
- 英文：Couldn't parse the character card JSON
- 英文：The character card has no name field
- 英文：This PNG has no character card data
- 英文：“{0}” is not a character card but: {1}
- 英文：“{0}” holds nothing of a character card, so it was not imported
- 英文：Cannot tell what “{0}” is, so it was not imported
- 出现在：导入角色卡时
- 原因：文件不是 SillyTavern 格式的角色卡：PNG 是普通图片（被网站、聊天软件压缩或转存过之后，藏在图里的卡数据会丢），JSON 损坏或者不是角色卡，或者卡里没有名字。文件是应用认识的另一种东西（插件、作者钥匙、供应商文件……）时，会说它是什么。
- 解决：去原作者发布的地方重新下载原图（不要用 QQ、微信里转发后的图，那会被压缩）；JSON 文件可以先用记事本打开看看是不是完整的。

<a id="err-import-worldbook"></a>

## 世界书导入失败

- 原文：无法解析世界书 JSON
- 原文：世界书格式无效
- 英文：Couldn't parse the lorebook JSON
- 英文：Invalid lorebook format
- 出现在：导入世界书时
- 原因：文件不是 JSON，或者 JSON 里没有世界书的内容。常见的是选错了文件（选成了角色卡、预设或正则）。
- 解决：确认是 SillyTavern 导出的世界书 .json；角色卡自带的世界书不用单独导入，导入卡时会一起进来。

<a id="err-import-preset"></a>

## 预设导入失败

- 原文：无法解析预设 JSON
- 英文：Couldn't parse the preset JSON
- 出现在：导入预设时
- 原因：文件不是有效的 JSON，比如下载不完整、被改坏了，或者其实是别的格式。
- 解决：重新下载预设文件再导入。

<a id="err-import-global-script"></a>

## 导入酒馆助手脚本失败

- 原文：无法解析脚本 JSON
- 原文：这不是酒馆助手导出的脚本文件。预设和角色卡里带的脚本，跟着预设、角色卡导入就行
- 原文：最多 {0} 个全局脚本，先删掉几个用不着的
- 原文：全局脚本加起来太大了，先删掉几个用不着的
- 英文：Couldn't parse the script JSON
- 英文：This isn't a script file exported from Tavern Helper. Scripts that come in a preset or a character card are imported with that preset or card.
- 英文：At most {0} global scripts: delete a few you don't use first
- 英文：The global scripts are too big all together: delete a few you don't use first
- 出现在：设置 → 写作 → 酒馆助手脚本 → 「导入脚本文件…」
- 原因：文件不是 JSON（下载不完整、被改坏了），或者不是酒馆助手导出的脚本文件，常见的是选成了预设或角色卡；或者全局脚本已经太多、太大（最多 40 个，加起来 800 万字）。
- 解决：在酒馆助手的脚本库里对着那个脚本（或文件夹）点「导出」，导入导出的 .json。预设和角色卡里带的脚本不用单独导入，导入预设、角色卡时一起进来。太多、太大时，先删掉用不着的再导入。

<a id="err-card-script-failed"></a>

## 卡的脚本启动时出错

- 原文：脚本「{0}」出错了：{1}
- 英文：The script "{0}" failed: {1}
- 出现在：打开对话后十秒内，卡、预设或全局的酒馆助手脚本在页面上启动时
- 原因：这个脚本一启动就报错了，{1} 是它自己报的错。常见的是它要用的东西这里没有（SillyTavern 自己的页面、扩展、改预设的函数），或者从网上加载的部分没下载下来。写法错了也会这样，例如 `$(async function () {…})();` 末尾多了一对括号：它要做的事照常会做，只是报一次错，在 SillyTavern 里也一样。同一张卡的其他脚本不受影响，照常运行。一个窗口只提示一次，提示里的报错太长会截短（iPhone 上报错里常带着整段代码）；每条完整的报错连同行号都记在「设置 → 更多 → 错误日志」里，点提示上的「错误日志」也能打开。
- 解决：多数时候不影响玩，可以不管。要发给卡的作者或开发者，从错误日志里复制。想知道它在这里缺什么，打开「检查这张卡」，最上面的「酒馆助手脚本」逐个写着；从网上加载的脚本，确认「设置 → 更多 → 隐私与网络」里开着「加载酒馆助手脚本库」、网络能连上。不想要它时，可以在「检查这张卡」里看它是做什么的，再决定换一张卡或用「用对话重做」。

<a id="err-script-st-save"></a>

## 脚本按 SillyTavern 的格式存预设或世界书，没有存

- 也叫：savePreset 出错、saveWorldInfo 出错、预设的内容不对、世界书的内容不对
- 原文：预设的内容不对：要有 prompts（条目列表）和 prompt_order（顺序和开关）
- 原文：预设里有条目没有 identifier（编号），存进去就找不到它了
- 原文：世界书的内容不对：要有 entries
- 英文：Not a valid preset: it needs prompts (the list of entries) and prompt_order (their order and which are on)
- 英文：An entry in the preset has no identifier, so it could not be found again once saved
- 英文：Not a valid lorebook: it needs entries
- 出现在：为 SillyTavern 写的卡、预设或全局脚本和插件，用 SillyTavern 自己的接口存预设、世界书时（提示、错误日志，或者脚本自己的界面里）
- 原因：脚本交过来的内容缺东西。什么都没有改，原来的预设和世界书还在。
- 解决：照提示改脚本，或者告诉写脚本的人。写法见创作者工具包的 knowledge/st-compat.md。

<a id="err-script-macro"></a>

## 脚本注册的宏没有保存

- 原文：宏的写法不对：要 { name, text } 或 { name, replace: '变量路径' }，名字不超过 40 个字
- 原文：只有正在页面上运行的脚本能注册宏
- 原文：这个对话注册的宏太多了（最多 {0} 个）
- 英文：The macro is not written right: it needs { name, text } or { name, replace: 'variable path' }, with a name of at most 40 characters
- 英文：Only a script running on the page can register a macro
- 英文：This chat has too many registered macros (at most {0})
- 出现在：卡、预设或全局的酒馆助手脚本在页面上用 registerMacroLike 注册宏时（记在错误日志或浏览器控制台里）
- 原因：宏的名字为空、带 `{`、`}`、`:` 或超过 40 个字，或者既没有 text 也没有 replace；注册它的脚本已经关掉；一个对话最多记 50 个脚本宏。
- 解决：照提示改脚本的写法；宏太多时让脚本先用 unregisterMacroLike 撤掉不用的。不影响别的内容。

<a id="err-import-story-archive"></a>

## 导入剧情存档失败

- 原文：存档里缺少最后一轮叙述
- 原文：这不是酒馆的剧情存档
- 原文：存档里没有剧情摘要
- 英文：The archive is missing the last reply
- 英文：This isn't a CicaTavern story archive
- 英文：The archive has no story summary
- 出现在：角色卡下「导入存档」时
- 原因：选的文件不是 CicaTavern 导出的剧情存档，或者存档被改过、缺了内容（最后一轮要是模型的叙述）。
- 解决：在原来的设备上重新导出一次；整段对话要搬到另一台设备的，用对话的「打包」导出再导入。

<a id="err-reference-cut-short"></a>

## 附的文件太长，只读了开头

- 也叫：小说只读了一部分、参考文本只读 6 万字、只读了前 6 万字、附的小说没读完、向导不知道后面的剧情
- 原文：「{0}」太长，只读了前 {1} 字（共 {2} 字），后面的向导看不到。整本小说不要附：做新卡用创作角色卡开始页的「从小说开始」，只要世界书用「世界书 → 从小说抽取」。
- 原文：文件太长，只读了前 {0} 字（共 {1} 字）。整本小说不要附：做新卡用创作角色卡开始页的「从小说开始」，只要世界书用「世界书 → 从小说抽取」。点开看向导读到的内容
- 英文：“{0}” is long: only the first {1} of {2} characters are read, and the assistant cannot see the rest. Don't attach a whole novel: for a new card use “Start from a novel” on the first page of Create a card, and for a lorebook alone use Lorebook → From a novel.
- 英文：The file is long: only the first {0} of {1} characters are read. Don't attach a whole novel: for a new card use “Start from a novel” on the first page of Create a card, and for a lorebook alone use Lorebook → From a novel. Open it to see what the assistant reads
- 出现在：创作角色卡里点「附文件」附上一份超过 6 万字的文本时（弹出提示）；鼠标停在文件名上时
- 原因：附的资料每一轮都会发给模型，所以一份最多读 6 万字，超出的部分不读。这不是出错，文件已经附上了，只是向导只看得到开头。
- 解决：见下

1. 设定、人物小传这类不长的资料：拆成几份，或者删掉用不上的部分，再附一次。一共最多 6 份、加起来 10 万字。
2. 整本小说，想照它做一张卡：把附上的这份去掉，回到创作角色卡的开始页，点「从小说开始」（最多 1000 万字），见[从小说开始做卡](create.md#forge-novel)。
3. 整本小说，只想要一本世界书：打开世界书窗口（左栏「世界书」），点左上角「从小说抽取」，见[从小说抽取世界书](books.md#book-novel)。

<a id="err-forge-text-long"></a>

## 一次写的话太长

- 也叫：设定太长发不出去、超过 3 万字、聊天框字数限制、对话修改字数限制
- 原文：这段话有 {0} 字，一次最多 {1} 字。分几次发，或者存成 txt 用「附文件」附上
- 英文：This is {0} characters long, and one message can have {1} at most. Send it in parts, or save it as a txt and add it with Attach file
- 出现在：创作角色卡的聊想法、定方案、按意见重写；各处的「对话修改」
- 原因：一次最多写 3 万字。超过时不会发送，也不会截掉一部分，写的字还在输入框里。
- 解决：分几次发，或者存成 txt，用「附文件」附上（一份最多 6 万字）。没有「附文件」的地方只能分几次发。

<a id="err-reference"></a>

## 附不上资料

- 也叫：附文件失败、读对话失败、参考文件传不上
- 原文：资料太多了：已经有 {0} 字，这份 {1} 字，加起来不能超过 {2} 字。先去掉一份，或者少读几轮
- 原文：「{0}」太大了，附的文件不能超过 16 MB
- 原文：「{0}」读不了。能读 txt、md、json 这类文本文件和带角色卡的 PNG，Word 和 PDF 先另存成 txt
- 原文：这个文件是空的
- 原文：最多附 {0} 份资料，先去掉一份
- 原文：这张 PNG 里的角色卡数据损坏了，读不出来。换一份完好的文件再附
- 原文：「{0}」看起来是角色卡，但文件损坏了，读不出来。创作角色卡时不会把它当普通文本读，修好或换一份完好的文件再附
- 英文：Too much to read: {0} characters already, {1} in this one, and they can be {2} at most together. Remove one, or read fewer turns
- 英文：“{0}” is too large: an attached file can be 16 MB at most
- 英文：“{0}” cannot be read. Text files like txt, md and json can, and a PNG with a card in it; save a Word file or PDF as txt first
- 英文：This file is empty
- 英文：At most {0} references can be attached: remove one first
- 英文：The card data in this PNG is damaged and cannot be read. Attach an intact copy instead
- 英文：“{0}” looks like a character card, but the file is damaged and cannot be read. Creating a card won't read it as plain text: fix it or attach an intact copy
- 出现在：修改角色卡 → 对话修改的「附文件」「读对话」；创作角色卡的「附文件」；直连对话的「附文件」
- 原因：资料每次发送都要带上，所以有上限：最多 6 份，加起来 10 万字，文件不超过 16 MB。能读文本文件、带角色卡的 PNG，其他图片和 Word、PDF 读不了。创作角色卡时默认只学结构，所以看起来是角色卡、却读不出来的文件不会当普通文本读，不然向导就读到了原文。
- 解决：点资料旁的 × 去掉一份，或者读对话时选少一点的轮数、只看提到某几个名字的轮次。Word、PDF 先另存成 txt。卡文件坏了就修好它，或者换一份完好的。如果这个文件其实是讲怎么写卡的笔记，删掉里面的卡字段示例（比如 first_mes、character_book）再附。自己写的 JSON 设定文件开头只有 name、description、personality、scenario 这几个字段时，也会被当成角色卡，把内容存成普通文字再附。

<a id="err-name-empty"></a>

## 名字不能空着

- 原文：名字不能空着
- 英文：The name can't be empty
- 出现在：修改角色卡、世界书、正则集时保存
- 原因：名字一栏是空的。
- 解决：填一个名字再保存。

<a id="err-regex-too-long"></a>

## 正则或屏蔽词太长、太多

- 原文：「{0}」太长了
- 原文：正则太多（最多 {0} 条）
- 原文：屏蔽词太多（最多 {0} 个）
- 英文："{0}" is too long
- 英文：Too many regex scripts ({0} at most)
- 英文：Too many blocked words ({0} at most)
- 出现在：保存或导入正则、屏蔽词时
- 原因：一组正则最多 200 条、每条的查找和替换各最多 600 万字；屏蔽词最多 500 个，每个词、替换词和例外最多 200 字。「」里是超出的那一条。
- 解决：把这一条拆短，或者删掉用不上的。

<a id="err-regex-invalid"></a>

## 正则表达式写得不对

- 原文：这个表达式写得不对，浏览器读不出来
- 原文：这个表达式写得不对，读不出来，不能采用。
- 原文：试跑超时：这个表达式在最新回复上卡住了，不建议采用。
- 原文：没能试跑。
- 英文：This pattern isn't valid; the browser can't read it
- 英文：This pattern isn't valid and can't be read, so it can't be applied.
- 英文：The trial timed out: this pattern gets stuck on the latest reply. Better not to apply it.
- 英文：Couldn't try it.
- 出现在：编辑正则、「对话修改」提出的正则修改
- 原因：查找表达式的语法有错（括号没配对、写法是别的语言的），或者写法会让匹配卡死。
- 解决：照提示改表达式；可以写成 /表达式/标志 的形式。对话修改给的表达式不能采用时，不要勾它，换个说法再让它改一次。

<a id="err-talk-undo"></a>

## 对话修改采用之后撤销不了

- 原文：采用之后又在别处改过，不能撤销了
- 英文：It was changed elsewhere after the change went in, so it can't be undone
- 出现在：修改角色卡、世界书、预设、正则、主题的「对话修改」里点撤销
- 原因：采用修改之后，你又在别处手动改过同一个东西，撤销会把那些改动也冲掉，所以不让撤。
- 解决：照原来的样子手动改回去，或者在「对话修改」里说一句让它改回来。

<a id="err-status-skin"></a>

## 定制外观画出来有地方不对

- 原文：画出来有这些地方不对：
- 英文：Drawn, these are wrong:
- 原文：让模型改过一次，画出来还有这些地方不对：
- 英文：The model fixed it once, and drawn again these are still wrong:
- 原文：模型写了不能用的东西，已经去掉：{0}。
- 英文：The model wrote things that cannot be used, and they were taken out: {0}.
- 原文：{0} 没有写出能用的样式，再试一次，或者换个模型
- 英文：{0} wrote no styles that can be used. Try again, or use another model
- 原文：{0} 直接压在图上，字会看不清：图上面先压一层不透明度至少 0.75 的渐变或底色
- 英文：{0} sits right on a picture and will be hard to read: lay a gradient or a fill at least 0.75 opaque over the picture first
- 原文：外观里用了 {0}，这张卡没有这张图：只能用 <pictures> 里列出的名字
- 英文：The look uses {0}, a picture this card doesn't have: only the names listed in <pictures> can be used
- 出现在：修改角色卡 → 状态栏 → 调整样式 → 定制外观，或创作角色卡的状态栏 → 定制外观，模型写完一套外观之后
- 原因：模型写的样式画出来有问题：有东西伸出了状态栏、被藏起来、字太小，字和底色太接近，或者几块叠在了一起、小手机里的标题条左右没有对齐；或者写了不允许的东西（要从网上加载的图片和字体、固定在屏幕上的层），这些已经自动去掉；或者字直接压在卡自己的图上、用了这张卡没有的图（见[定制外观里的图](edit.md#status-bar-skin-pictures)）；或者回答里没有能用的样式。
- 解决：见下。

1. 列出问题时，预览还是照样显示。问题不大可以直接点「用这套外观」；想改好就点「让模型修这几处」，每点一次发一次请求。
2. 改过还是不对，在输入框里写清楚想要的样子，点「另设计一套」，或者在「检查这张卡」里换一个更强的模型再试。
3. 写着「没有写出能用的样式」时什么都没有保存，上一版草稿还在，再点一次或换个模型。
4. 去掉的东西不用管：状态栏的定制外观不能加载网上的图片和字体，想要图案可以让模型用渐变和符号来画，或者用这张卡自己的图和画的装饰图。

<a id="err-creation-picture"></a>

## 建角页的图存不上

- 原文：建角页上没有这个选项，或者图不对（要小于 64 KB 的 PNG、JPG 或 WebP）
- 英文：The character page has no such option, or the picture is wrong (a PNG, JPG or WebP under 64 KB)
- 原文：这张卡没有建角页
- 英文：This card has no character page
- 原文：「{0}」的图没存上：{1}
- 英文：The picture for {0} wasn't kept: {1}
- 出现在：创作角色卡 → 状态栏与门面 → 备齐门面图，画建角页的图时
- 原因：图画好后要缩小再存进建角页。画的过程中建角页被改了（选项换了名字、建角页被去掉），或者浏览器没能把图缩小，就存不上。
- 解决：确认建角页还在、选项名字没变，再点一次「备齐门面图…」，只勾「建角页」；已经存上的不会重画。

<a id="err-look-picture"></a>

## 外观的图存不进去

- 原文：外观的图太大了（2 MB 以内）
- 英文：That look picture is too large (2 MB at most)
- 原文：外观的图要是 PNG、JPG 或 WebP
- 英文：A look picture must be a PNG, JPG or WebP
- 出现在：定制外观 → 装饰图，画好一张装饰图之后；或者外观第一次用到卡里的场景、立绘时
- 原因：存进外观的图由页面先缩小再存，正常不会超过 2 MB。超出或格式不对，多半是画图接口返回的不是图片，或者浏览器没能把它缩小。
- 解决：再画一次；还是这样，换一种画图方式（「配图与声音」里设）再试。场景和立绘本身不受影响，外观在没有这张图时显示它写好的后备样子。

<a id="err-check-undo"></a>

## 检查这张卡采用之后撤销不了

- 原文：采用之后「{0}」又改过，不能撤销了
- 英文："{0}" has changed since, so this can't be undone
- 出现在：检查这张卡的「已采用」里点撤销
- 原因：采用之后，这一段又被改过（手动改的，或者又采用了别的建议）。撤销会把后来的改动也冲掉，所以不让撤。
- 解决：先撤销后面采用的那几条，再撤销这一条；或者到修改角色卡里手动改回去。

<a id="err-trial-fix-gone"></a>

## 试玩报告里没有这些问题了

- 原文：试玩报告里没有这些问题了，刷新一下再看
- 英文：The trial report no longer has these problems. Refresh and look again
- 出现在：检查这张卡的「试玩发现」里点「让模型出改法」
- 原因：窗口打开以后又试玩了一次，报告换掉了，或者这条问题已经被采用的改法解决了。没有发送给模型。
- 解决：关掉「检查这张卡」再打开，按现在的报告重新选。

<a id="err-persona-default"></a>

## 默认的不能删

- 在哪：设置 → 写作 → 你的角色；设置 → 写作 → 文风
- 原文：默认的不能删：先把另一个设为默认
- 英文：The default can't be deleted: make another one the default first
- 出现在：删除你的角色或文风时
- 原因：默认的那个是新对话没指定时用的，必须有一个。
- 解决：先把另一个设为默认，再删这个。

<a id="err-forge-unreadable"></a>

## 创作角色卡时读不出内容

- 原文：这次回复的格式不完整，问题或草图没能读出来。可以点「换一组问题」重来。
- 原文：找不到要改的那一段，或者它还是空的
- 英文：This reply came back incomplete, so the questions or the sketch couldn't be read. Click "New questions" to try again.
- 英文：Couldn't find the part to change, or it's still empty
- 出现在：创作角色卡的「聊想法」「打磨」
- 原因：模型这次的回复格式不对（常见于小模型、被截断的回复），或者要重写的那一段还没写出来。
- 解决：点「换一组问题」重来；还不行换个更强的模型。空着的段落先写上内容再让它改。

聊想法、出方案、写卡、按意见改报错停下时，报错下面可以「换个模型…」选另一个模型，看过估出的花费再点「换这个模型重写」，只这一次用它，草稿的模型不变，见[创作用哪个模型、花多少](create.md#forge-model)。

<a id="err-forge-book-reading"></a>

## 照世界书做卡时放不下或没整理出来

- 原文：世界书全文需要 72000 字，目前能放 60000 字。请改选智能阅读或减少附件。
- 原文：智能阅读至少需要留出 16000 字，请先减少附件。
- 原文：世界书整理结果为空，请重试。
- 原文：世界书笔记太长，请减少附件后重试。
- 英文：The lorebook needs 72000 characters but only 60000 fit. Use smart reading or remove attachments.
- 英文：Smart reading needs room for 16000 characters. Remove some attachments first.
- 英文：The model returned no lorebook notes. Try again.
- 英文：Lorebook notes are too long. Remove some attachments and try again.
- 出现在：创作角色卡 → 用已有的世界书
- 原因：带给向导的资料有上限，一份最多 6 万字，连同附件一共最多 10 万字。书太长或附件太多就放不下。整理结果为空，是模型那次没有写出东西。
- 解决：把阅读方式换成「智能阅读」，或者去掉几份附件。读到一半停下的，点「重试」会接着读，读过的不再读。

<a id="err-reply-alerts"></a>

## 写完提醒没有弹出来

- 原文：浏览器没能显示通知，仍会在标签页标题提醒。请检查浏览器和电脑的通知设置。
- 原文：当前地址不能发系统通知，只在标签页标题提醒。请用本机地址或 HTTPS 打开。
- 原文：这个浏览器不支持桌面通知，只在标签页标题提醒。
- 原文：浏览器不能保存选择，写完提醒只对本页生效。
- 原文：浏览器已阻止通知。请在地址栏旁的网站设置里允许通知，或只看标签页标题。
- 原文：系统已关闭应用通知。请在系统通知设置里允许通知。
- 原文：系统已关闭「写完提醒」这个通知类别，请在系统通知设置里打开。
- 原文：未能发送测试通知，请检查系统通知设置。
- 原文：通知服务未连接，请重新启动应用。
- 出现在：设置 → 更多 → 写完提醒
- 原因：电脑浏览器受网址、网站权限和本地存储设置限制。手机上，应用通知、写完提醒和实时活动可以分开关。
- 解决：先点「发送测试通知」。电脑上从本机打开酒馆，允许网站通知和本地存储，检查系统是否允许浏览器发通知。安卓上点「系统通知设置」，检查应用和写完提醒类别。只有进度没显示时，检查「在后台显示生成进度」和手机的实时活动设置。如果提示通知服务未连接，等当前回复写好，彻底退出应用再打开。

<a id="err-reading-place-storage"></a>

## 阅读位置或草稿可能没存上

- 原文：本机读写失败，可能无法恢复阅读位置或草稿。
- 英文：Device storage unavailable. Your reading position or draft may not be restored.
- 出现在：打开对话、输入文字、切到后台时
- 原因：应用没能在这台设备上读写阅读位置和没发出去的草稿，常见的是存储空间快满了。对话本身另外保存，不受影响。
- 解决：清出一些空间后重新打开应用；没发出去的长段文字先复制出来。

<a id="err-chat-refresh-confirm"></a>

## 对话没能刷新，是否应该重发

- 原文：对话内容没能刷新，请重新打开对话确认结果，不要重复发送。
- 原文：Reopen the chat to check the result. Do not send again.
- 原文：这一轮已保存，但页面没能刷新。请重新打开对话，不要重复发送。
- 原文：This turn was saved, but the page could not refresh. Reopen the chat. Do not send again.
- 出现在：发送、修改或打开对话后，页面无法显示最新内容。
- 原因：页面收到的对话数据不能完整还原。看到“这一轮已保存”时，后台已经确认保存，只是页面没读到最新内容。其他刷新错误不一定能确认保存结果，直接重发可能会生成两次。
- 解决：若提示已保存，点“重新打开对话”或从列表重新进入，不要再次发送。刷新之前不能从旧楼层继续发送。若结果还不确定，先保留草稿，重新打开同一段对话，核对最后一层和所在分支。若还在生成就等它结束。

<a id="err-chat-restore-pending"></a>

## 恢复对话时文件不一致或还在写入

- 原文：这段对话正在生成，请等生成结束再恢复。
- 原文：Wait for the reply to finish before restoring this chat.
- 原文：另一进程可能仍在恢复对话，请关闭它后再打开。
- 原文：Another process may still be restoring a chat. Close it before reopening the app.
- 原文：对话在恢复期间有变动，请保留原文件并重新确认。
- 原文：The chat changed during restore. Keep the original files and review the changes.
- 原文：备份里的剧情向导记录与对话不符，未替换。
- 原文：The guide in the backup does not match this chat. Nothing was replaced.
- 原文：剧情向导记录不完整，请保留原文件后检查。
- 原文：The guide record is incomplete. Keep the original file for review.
- 出现在：打开或同步剧情向导、备份与换设备，或导入中途强制关闭后重新打开应用时。
- 原因：对话仍在生成，备份中的剧情向导出错，或中断后本地文件已经变化，无法判断应该保留哪份图片和向导。
- 解决：先等生成或其他窗口的恢复操作完成。若仍提示文件有变动，退出应用，先复制整个数据文件夹，再核对 chats、media、guides 和 backup-restore 中对应的文件。不要删除恢复记录，也不要在原件上反复覆盖。遇到向导不匹配，请保留两端原件，先在原设备用新版核对相应对话的剧情向导，再重新导出完整备份。旧版同步时另存的副本可能还记着原对话的编号；新版按所在文件识别副本，不会在打开时批量改写。

<a id="err-chat-backup-export"></a>

## 无法导出完整的对话备份

- 原文：对话「{0}」展开后超过备份导入上限 64 MiB，超出 {1} 字节。请保留原文件，未导出备份。
- 英文：Chat “{0}” exceeds the 64 MiB backup import limit by {1} bytes when expanded. Keep the original file. No backup was exported.
- 原文：这几段没放进备份：{0}。原文件还在这台设备上，没有改动。
- 英文：Not in the backup: {0}. The originals are still on this device, unchanged.
- 原文：这个备份里少了这几段，导出时没放进去：{0}。请先保留原设备上的数据。
- 英文：Left out of this backup when it was exported: {0}. Keep the data on the original device for now.
- 原文：备份里缺少剧情向导记录，这 {0} 段对话、配图和向导都保留了本机的版本
- 英文：The backup was missing plot guide records. Kept {0} local chats with their pictures and guides.
- 原文：备份没有导出：{0}
- 英文：The backup was not exported: {0}
- 原文：对话在备份时有变动，请重新导出。
- 英文：A chat changed during backup. Export again.
- 原文：配图或剧情向导在备份时有变动，请重新导出。
- 英文：An image or guide changed during backup. Export again.
- 出现在：导出备份时；从备份导入时（少了哪几段）；下载中断后查看诊断记录时。
- 原因：有一段对话展开后超过导入上限 64 MiB，或对话、剧情向导记录读不全。导出过程中对话、配图或向导有变动也会停止导出。
- 解决：从 4.0.1 起，太大或读不出来的那段对话（连同它的配图）不放进备份，其余照常导出，开始下载时会列出是哪几段，在新设备上导入时也会再列一次；原文件留在原来的设备上，没有改动，换机时先别清掉那台。读不出来的那段先别删，可以到「设置 → 更多 → 错误日志」里看看，或者来群里问。导出途中有变动时，等生成和编辑结束再导出一次。以前的版本遇到这种对话会整份导不出来，只能取消勾选「对话和配图」先备份别的。备份跳过了某段对话的向导，而本机有这份向导时，会保留本机的整段对话和配图。要换成原设备上的版本，请先在原设备确认这段对话的剧情向导能打开，再重新导出。

<a id="err-chat-notice-edited"></a>

## 旧版改动了存档里的更新提示

- 原文：旧版改动过提示页，原对话只读。请先保留原文件再恢复。
- 原文：An older version edited the notice. This chat is read-only. Keep the original file before recovery.
- 出现在：用较老版本打开新存档并改动了提示页，再用支持新格式的版本打开时。
- 原因：真正的对话保存在文件中的另一处，提示页上添加的内容不属于原来的分支。
- 解决：停止两边的写入，保留原文件和媒体目录，再将原对话恢复为独立副本。不要直接用旧备份覆盖当前进度。

<a id="err-context-full"></a>

## 对话太长，超出模型的上下文

- 也叫：上下文超长、context length exceeded、prompt is too long、maximum context、token 超了
- 原文：（这段对话太长，超出了模型一次能读的上下文。点顶栏「压缩上下文」把前面的剧情压成存档，再接着写。）
- 原文：这段对话太长，超出了模型一次能读的上下文。点顶栏「压缩上下文」把前面的剧情压成存档，再接着写。（{0}）
- 英文：(This chat is longer than the model can read at once. Click "Compact context" in the top bar to compact the story so far into an archive, then continue.)
- 英文：This chat is longer than the model can read at once. Click "Compact context" in the top bar to compact the story so far into an archive, then continue. ({0})
- 出现在：发出一轮对话时，跟在供应商的报错后面
- 原因：角色卡、世界书、预设和聊天记录加起来超过了这个模型一次能读的长度。
- 解决：点报错旁的「压缩后重试」，或者顶栏的「压缩上下文」，把前面的剧情压成一份存档再接着写；也可以换一个上下文更长的模型。设置 → 模型 → 上下文压缩 里可以打开自动压缩。

<a id="err-compaction-too-long"></a>

## 压缩上下文时故事太长读不下

- 原文：故事太长，{0} · {1} 分段也读不下：换一个上下文更大的模型来压缩，或者只保留最近两轮
- 英文：The story is too long for {0} · {1} even in parts: compact with a model that has a longer context, or keep only the last two turns
- 出现在：压缩上下文时
- 原因：写存档的模型连分段读都读不下（多半是角色卡和世界书的常驻部分本身就很长）。
- 解决：在弹出的「压缩没有成功」窗口里选一个上下文更大的模型，点「用它压缩」；实在压不了就点「只保留最近两轮」（不调用模型），之后在存档的「查看 / 修改」里补几句要记住的剧情。

<a id="err-compaction-plugin"></a>

## 插件写的剧情存档没有写入

- 也叫：插件压缩失败、存档太短、存档太长、剧情变了
- 原文：插件写存档时剧情变了，这次没有写入
- 原文：插件写的剧情存档太短：只有 {0} 字，至少要 {1} 字
- 原文：插件写的剧情存档太长：有 {0} 字，最多 {1} 字
- 原文：插件「{0}」这次没写成剧情存档，改由应用写：{1}
- 原文：等了 {0} 秒还没写完
- 英文：The story changed while the plugin wrote the archive, so it wasn't saved
- 英文：The story archive the plugin wrote is too short: {0} characters, at least {1} are needed
- 英文：The story archive the plugin wrote is too long: {0} characters, at most {1} are allowed
- 英文：The plugin “{0}” couldn't write the story archive this time, so the app writes it: {1}
- 英文：it wasn't done after {0} seconds
- 出现在：由插件写剧情存档时（4.0.1 起）
- 原因：插件写的时候，剧情在另一个窗口或设备上被改过、又写了新的一轮，写出来的已经不对应现在的剧情；或者插件的模型没有写成（常见的是只回了一句拒绝的话），或者写得过长。对话没有动，原来的存档也还在。
- 解决：再点一次「压缩上下文」；还不行就在「写存档的模型」里换一个模型，让应用自己来写，并把这个提示告诉插件作者。提示写着「改由应用写」的是自动压缩：应用已经接着写了，这一轮照常发出，不用再做什么；老是这样，就在「设置 → 模型 → 上下文压缩」的「谁来写剧情存档」里选「应用自己」。

<a id="err-compaction-edit"></a>

## 剧情存档改不了

- 原文：后面又压缩过，模型现在读的是最后那份存档，改这份不起作用
- 原文：压缩之后已经接着写了，不能再撤销这次压缩
- 原文：摘要不能为空
- 英文：The story was compacted again later and the model now reads that last archive, so changing this one does nothing
- 英文：The story has continued since this compaction, so it can't be undone anymore
- 英文：The summary can't be empty
- 出现在：剧情存档窗口里点「保存修改」或「撤销压缩」时
- 原因：压缩过好几次时，模型只读最后那份存档，前面的改了也没用；接着写过以后，后面的回合都从存档开始，不能撤销压缩；或者把存档内容清空了。
- 解决：到最后一次压缩的那条回复下面点「查看 / 修改」，改那一份。存档不能是空的。3.1.0 和更早的版本里，接着写过的存档不能改（提示「摘要不能再改」）：更新到新版，或者再点一次「压缩上下文」，在接着写之前改新的那份。

<a id="err-delete-message"></a>

## 这条消息不能删除

- 也叫：删不了、删除失败、不能删除
- 原文：开场不能删除
- 原文：压缩点所在的这一条不能删除：之后接着写的都从这里开始
- 原文：这条消息在上次压缩之前，模型现在只读剧情存档，删除它不起作用；要去掉内容，可以修改存档
- 原文：这条消息的内容已经清掉了，不能恢复：删除之后又写了新的一轮
- 原文：这条消息已经删除，不能从它重新生成
- 英文：The opening can't be deleted
- 英文：The message at the compaction point can't be deleted: everything written since starts from it
- 英文：This message is from before the last compaction: the model only reads the story archive now, so deleting it does nothing. To remove something, edit the archive
- 英文：This message's words are gone and it can't come back: a new turn was written after it was deleted
- 英文：This message was deleted, so nothing can be written from it again
- 出现在：聊天页 → 消息下方 → ⋯ → 删除这一条
- 原因：开场是对话的起点。压缩过的部分，模型现在只读剧情存档，删掉原文也改不了模型知道的内容。删除之后写了新的一轮，这条消息的文字就真的清掉了，撤销不回来，也不能从它重新生成。
- 解决：要去掉压缩前的内容，在压缩点点「查看 / 修改」改存档；想整段重来，用「回滚到这里」。

<a id="err-hide-round"></a>

## 这一轮不能隐藏

- 也叫：隐藏不了、隐藏失败、不能隐藏
- 原文：这一轮在上次压缩之前，模型现在只读剧情存档，隐藏它不起作用；要去掉内容，可以修改存档
- 原文：压缩点所在的这一轮不能隐藏：之后接着写的都从这里开始
- 原文：开场不能隐藏，只能隐藏之后的回合
- 原文：这一轮不在当前对话里
- 原文：最后一轮已隐藏：先取消隐藏，或接着写一轮再压缩
- 英文：This round is from before the last compaction: the model only reads the story archive now, so hiding it does nothing. To take something out, edit the archive
- 英文：The round the context was compacted at can't be hidden: everything after it continues from there
- 英文：The opening can't be hidden, only the rounds after it
- 英文：That round isn't in this chat
- 英文：The last round is hidden: unhide it, or write one more turn, then compact
- 出现在：点「隐藏这一轮」时；最后一轮隐藏着时压缩上下文
- 原因：压缩之前的回合模型已经只读剧情存档，压缩点和开场白是后面的剧情接着写的起点；最后一轮隐藏着时，压缩会把它算进来。
- 解决：压缩之前的内容在存档里改（「查看 / 修改」）；压缩前先取消最后一轮的隐藏，或者接着写一轮。

<a id="err-memory-write"></a>

## 记忆簿保存或撤销失败

- 原文：记忆簿已满，请先删除不需要的条目再保存
- 原文：记忆过长，请精简后保存（标题 40 字、正文 600 字、整条 4 KiB）
- 原文：请先恢复后面的回合，或接着写一轮再改记忆
- 原文：记忆或剧情已变动，请复制草稿后重新打开记忆簿核对
- 原文：改动太大，无法撤销
- 英文：Memory book full. Remove unwanted entries before saving.
- 英文：Shorten the memory before saving (title: 40 characters, body: 600, total: 4 KiB).
- 英文：Restore the folded turns or write a new turn before editing memories.
- 英文：Memories or story changed. Copy your draft and reopen the book to compare.
- 英文：Change too large to undo
- 出现在：聊天页 → 记忆 → 保存、最近修改与撤销
- 原因：超过容量、回退的位置还有别的分支，或另一处已经改过这条记忆或剧情。单次改动太大时只保留修改记录，不保留可撤销的正文。
- 解决：保存没成功时先复制草稿。满 1000 条要先腾出位置（可以点「合并条目」）；有冲突时重新打开记忆簿，核对最新内容。显示「无法撤销」不等于保存失败，想恢复时请对照原文手动修改。

<a id="err-memory-merge"></a>

## 记忆簿超过导入或同步上限

- 原文：存档中的记忆超过 1000 条，请先精简再导入
- 原文：合并后记忆簿会超出 {0} 条。两边都没改，精简记忆后再同步，或把两份对话都留下。
- 原文：合并后记忆簿会超出 {0} 条。请先精简记忆再同步，或另存一份。
- 英文：Archive has more than 300 memories. Reduce the number before importing.
- 英文：Merging would put the memory book {0} over its limit. Both copies are unchanged. Trim the book and sync again, or keep both chats.
- 英文：Merging would put the memory book {0} over its limit. Trim it before syncing, or save a separate copy.
- 出现在：导入存档、多端同步 → 待你决定
- 原因：单本记忆簿最多 1000 条。两边各自没满，合并时也可能超出上限。
- 解决：先备份，再在原设备精简后重新导出或同步。同步时也可以点「另存一份」，保留两份对话再分别整理。

<a id="err-memory-tidy"></a>

## 整理记忆没成功

- 也叫：整理记忆失败、记忆簿没更新、边玩边整理失败、没有写出记忆条目
- 原文：边玩边整理要用供应商的模型：在「配图与声音」里选一个辅助模型，或在顶栏选一个供应商的模型
- 原文：{0} · {1} 没有写出记忆条目，下次到了间隔再试
- 原文：还没有可以整理的剧情
- 原文：正在整理记忆
- 英文：Tidying memory needs a provider's model: pick a helper model under Pictures & sound, or a provider's model in the top bar
- 英文：{0} · {1} wrote no memory entries; it tries again at the next interval
- 英文：There's no story to tidy yet
- 英文：Already tidying memory
- 出现在：边玩边整理之后（最新回复下的「⚠ 整理记忆没成功」，记忆簿里写着原因）；记忆簿里点「现在整理」时
- 原因：没有能用的供应商模型；模型没按格式写出记忆条目（推理型模型可能把输出额度花在了思考上）；对话里还没有剧情；上一次整理还没完。
- 解决：在「配图与声音」里选一个辅助模型（不带推理的快模型最合适）；到下一个间隔会自动再试，也可以在记忆簿里点「现在整理」。

<a id="err-plot"></a>

## 剧本用不了

- 也叫：剧本报错、选了剧本开不了对话、剧本不能用
- 原文：这个剧本还不能用：{0}
- 原文：这个剧本不在了
- 原文：这个剧本里还没有幕
- 原文：已保存；这个剧本还不能用：{0}
- 原文：剧本要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。
- 英文：This script can't be played yet: {0}
- 英文：This script is gone
- 英文：This script has no scenes yet
- 英文：Saved; this script can't be played yet: {0}
- 英文：Scripts need the background service restarted: close every window, wait a minute, then open it again from the desktop icon.
- 出现在：开新对话选了剧本、给对话挂剧本、打开剧本窗口时
- 原因：剧本的结构有问题（有一幕既没有出口也不是结局、有一幕从开头走不到、没有结局）；剧本在别处被删了；更新后后台服务还没重启。
- 解决：在「修改角色卡 → 剧本 → 管理剧本」里按上方的检查改好再保存；剧本被删了就换一个；重启应用。

<a id="err-plot-guide"></a>

## 向导写剧本没写出来

- 也叫：向导写剧本报错、生成剧本失败、剧本写不出来、拆大纲失败
- 原文：向导的回答读不出来，再试一次
- 原文：这一卷已经有 {0} 幕了，在「改剧本」里开下一卷再加
- 原文：一本剧本最多 {0} 卷
- 原文：这条回复不在当前这条路上
- 英文：The guide's answer couldn't be read. Try again.
- 英文：This volume already has {0} scenes; start the next volume under "Edit script" to add more
- 英文：A script holds {0} volumes at most
- 英文：That reply isn't on this way of the story
- 出现在：让向导写剧本、贴大纲拆幕、问问向导改、就这样走、回到岔路口时
- 原因：模型的回答里没有能读的剧本（写到一半断了，或者没按格式写）；故事所在的这一卷已经有 120 幕，「就这样走」加不进新的一幕；剧本已经有 8 卷，不能再让向导写下一卷；换路时选的那条回复已经不在当前这条路上（比如刚切换了版本）。
- 解决：点「再试一次」或换一个更强的辅助模型；在「改剧本」的「卷」里点「开下一卷」（见「剧本分卷」），或者删掉这一卷里的几幕再加；已经 8 卷的只能删掉一卷或把内容并进别的卷；重新打开路线图再选一次。

<a id="err-story-guide"></a>

## 剧情向导没有回答

- 也叫：剧情向导报错、向导没反应、问向导失败
- 原文：剧情向导要用供应商的模型：在「配图与声音」里选一个辅助模型，或在顶栏选一个供应商的模型
- 原文：向导还在写，等它写完或先停下
- 原文：上次还没写完服务就停了，再试一次。
- 英文：The story guide needs a provider's model: pick a helper model under Pictures & sound, or a provider's model in the top bar
- 英文：The guide is still writing: wait for it or stop it first
- 出现在：剧情向导窗口里发问、重试时
- 原因：对话用的是订阅模型，又没有配辅助模型或别的供应商模型；上一句还没答完；回答写到一半时后台服务停了。
- 解决：在「设置 → 配图与声音」里选一个辅助模型，或在顶栏选一个供应商的模型；等上一句写完，或点「停止」再问；服务重启后点「重试」。

<a id="err-story-guide-plan"></a>

## 剧情向导的引导改不了

- 也叫：开始引导失败、完成引导报错、停止引导报错
- 原文：这个方案没有目标
- 原文：现在没有在引导
- 英文：This plan has no goal
- 英文：No direction is being followed now
- 出现在：点方案卡片的「开始引导」，或引导条上的「完成」「停」「保存」时
- 原因：方案里没写出目标；引导已经在别的窗口或设备上停掉了。
- 解决：让向导重新出一个方案；刷新页面，引导条会跟着更新。

<a id="err-web-search"></a>

## 打开了联网时报错

- 也叫：联网搜索、web search、地球图标
- 原文：（这个对话打开了「联网」：这个供应商或模型可能不支持联网搜索，点输入框左边的地球图标关掉再试。）
- 英文：(Web search is on for this chat: this provider or model may not support it. Click the globe left of the input box to turn it off and try again.)
- 出现在：发出一轮对话时，跟在供应商的报错后面
- 原因：这个对话开着「联网」，而不少供应商、中转站或模型不支持联网搜索的参数，会直接拒绝整个请求。
- 解决：点输入框左边的地球图标关掉联网再发；要联网的话换一个支持搜索的供应商或模型。

<a id="err-plugin-only-calls"></a>

## 模型只返回了工具调用，插件没有给出正文

- 原文：模型只返回了工具调用，插件没有给出正文
- 英文：The model only returned tool calls, and no plugin made a reply out of them
- 出现在：开着会改写请求的插件，发出一轮对话时
- 原因：插件给这一轮加了自己的工具，模型只回了工具调用、没写正文，而插件也没有把它变成回复。
- 解决：重新生成一次；还是这样，到 设置 → 更多 → 插件 里先关掉这个插件，或者点它的「权限…」，把改写请求改成「不允许」，再告诉插件作者。

<a id="err-plugin-transport-skipped"></a>

## 错误日志里：插件的请求钩子跳过了

- 原文：「{0}」出错了，这一次跳过它：{1}
- 原文：「{0}」超过 {1} 毫秒，被打断了，这一次跳过它
- 原文：「{0}」返回的东西格式不对，这一次跳过它
- 原文：这一轮插件钩子合计超过 {0} 毫秒，「{1}」没有调用
- 原文：请求钩子的脚本不能引用别的模块（{0}）
- 原文：这个接口不支持模型自己的工具调用，插件给的工具没有用上
- 原文：这一轮插件钩子的时间用完了，脚本「{0}」没有加载
- 原文：插件的流式替换让回复变得太长（超过原文 4 倍或 100 万字），这一次没有替换
- 原文：断流补救之前的错误：{0}
- 英文："{0}" failed; skipped this time: {1}
- 英文："{0}" ran over {1} ms and was stopped; skipped this time
- 英文："{0}" returned something in the wrong shape; skipped this time
- 英文：This turn's plugin hooks went over {0} ms in all; "{1}" wasn't called
- 英文：A request hook script can't import other modules ({0})
- 英文：This API has no tool calling of its own; the plugin's tools weren't used
- 英文：This turn's time for plugin hooks ran out; the script "{0}" was not loaded
- 英文：A plugin's stream replacements made the reply too long (over 4 times the original or 1,000,000 characters); nothing was replaced this time
- 英文：The error before the rescue: {0}
- 出现在：设置 → 更多 → 错误日志，开着会改写请求的插件时
- 原因：插件改写请求或回复的那部分出错、太慢（每次 1.5 秒，一轮合计 3 秒，加载脚本也算在里面）、返回的东西不对，或者这个接口用不了插件给的工具；或者插件的替换规则把回复变得太长，这一条就按模型原文显示和保存。「断流补救之前的错误」是回复断掉、插件决定补救时，记下供应商原来的报错（插件本身只知道是哪一类问题）。
- 解决：不用处理：这一次跳过这个插件，这一轮照常发出、照常保存。总是出现的话，把错误日志里的这几行发给插件作者；不想用它就在 设置 → 更多 → 插件 里关掉。

<a id="err-request-scripts"></a>

## 错误日志里：脚本改写的请求没有用上

- 也叫：预设脚本改写失败、发送前改写请求没起作用、照原样发、CHAT_COMPLETION_SETTINGS_READY
- 原文：改写请求超时，这一次跳过它
- 原文：改写请求时出错：{0}
- 原文：改过的请求格式不对，这一次照原样发
- 原文：改过的请求格式不对或太长，这一次照原样发
- 原文：这一次不能带工具，脚本把内容放进了工具里，所以照原样发
- 英文：Took too long to change the request; skipped this time
- 英文：Error while changing the request: {0}
- 英文：The changed request has the wrong format; sent as it was this time
- 英文：The changed request has the wrong format or is too long; sent as it was this time
- 英文：Tools cannot be sent this time, and the script put content in a tool, so the request was sent as it was
- 出现在：设置 → 更多 → 错误日志，用着会在发送前改请求的预设或角色卡脚本时
- 原因：脚本太慢（每个最多 4 秒，合计 10 秒）、自己出错，或者改出来的请求没法发。最后一条是脚本把一部分内容挪进了工具，而这一轮带不了工具：用了反而会丢内容，所以整份不用。
- 解决：不用处理：这一轮照常发出，只是没有用上脚本的改动。总是出现的话，把错误日志里的这几行发给写预设或卡的人；不想用它，到「酒馆助手脚本」的「脚本权限…」里把「发送前改写请求」改成不允许。

<a id="err-plugin-calls"></a>

## 插件用不了模型，或者改不了回复和记忆

- 也叫：插件重写失败、插件不能加版本、插件调用模型失败、插件写不进记忆簿
- 原文：这段对话用的不是供应商的模型，不能借给插件或卡片界面
- 英文：This chat does not use a provider's model, so plugins and card interfaces cannot borrow it
- 原文：插件不可用，请重新打开
- 英文：The plugin is unavailable. Open it again.
- 原文：这条回复上有剧情存档，不能加版本
- 英文：This reply carries a story archive and cannot take another version
- 原文：这条记忆是玩家改过、固定或限定的，插件不能动
- 英文：The player edited, pinned or restricted this memory; a plugin cannot change it
- 出现在：插件或卡片界面自己的提示里，它调用模型、给最新的回复加版本、写记忆簿时
- 原因：第一条：这段对话没有选供应商的模型，或者选的那个供应商已经删掉了。第二条：这个插件刚被关掉、更新或卸载，它的页面还开着。第三条：最新的回复后面刚做过压缩，剧情存档记在这条回复上，换一版会和存档对不上。第四条：你自己改过、固定过或限定了谁知道的记忆，插件不能改也不能删。
- 解决：第一条在对话顶栏选一个供应商的模型。第二条到 设置 → 更多 → 插件 看它是不是开着，再重新打开它的页面。第三条接着写一轮，再让插件改新的那条回复。第四条是有意这样的；想让插件管这一条，就在记忆簿里取消固定或限定，你改过的只能自己接着改。

<a id="err-prepare-ask"></a>

## 插件问：允许它在发送前读取对话吗

- 也叫：发送前准备、插件要读我的聊天、补充临时参考资料、每次都可能计费、sendPipeline
- 原文：允许「{0} · {1}」在本页每次发送前读取{2}，并给正文模型补充临时参考资料吗？它可能自动另调模型，每次都可能计费。跳过或取消不能退回已产生的费用。拒绝仍可正常发送。
- 英文：Allow “{0} · {1}” to read {2} before each send on this page and add temporary references for the main model? Automatic extra calls may cost money. Skipping or canceling cannot refund charges already incurred. You can still send if you decline.
- 出现在：打开页面后第一次发送时，用着带「发送前准备」的插件或扩展（4.1.0 起）
- 原因：不是出错。这个插件会在你每次发送前，先读你这次写的话和最近几条看得见的消息，整理一份参考资料给写正文的模型。最多读几条写在这句话里，也可能一条都不读。它有时要另调一次模型，那次单独计费，所以先问你。
- 解决：想用就同意，不想用就点「取消」，照样能发送。

资料只给这一轮用，不写进聊天记录。回答只管这一页：刷新页面、重开应用，或者把插件关掉再打开，下次发送会再问。拒绝以后，每次发送都会提示一句「没有允许，本轮不带这份资料」。不想再看到，到 设置 → 更多 → 插件 → 展开插件 → 权限… 里关掉「发送前读取最近的对话并给本轮补充资料」，或者关掉整个插件。

<a id="err-prepare-skipped"></a>

## 发送前准备没有带上资料，或者取消了发送

- 也叫：发送前准备失败、准备超时、插件正在准备、本轮不带这份资料、点了发送却没发出去
- 原文：{0} · {1}：{2}，本轮不带这份资料
- 英文：{0} · {1}: {2}. Sending without this reference.
- 原文：等待超时
- 英文：timed out
- 原文：准备失败
- 英文：preparation failed
- 原文：资料不完整或超过上限
- 英文：reference incomplete or over the limit
- 原文：当前模型可能保留会话，已跳过发送前准备
- 英文：Skipped preparation because this model may retain its session.
- 原文：正在生成，稍后再试
- 英文：Still generating, try again shortly
- 原文：已取消发送，请核对草稿
- 英文：Send canceled. Check your draft.
- 原文：分支已变化，请核对后再发送
- 英文：The branch changed. Review your draft before sending.
- 出现在：聊天页，点了发送以后，用着带「发送前准备」的插件或扩展时（4.1.0 起）
- 原因：「等待超时」是插件在限定时间里没做完，一般是 30 秒，插件作者最长能设到 2 分钟。「准备失败」是插件自己出错，或者它调用的模型出错。「资料不完整或超过上限」是它给的内容断了，或者这一轮各插件的资料加起来超过 32000 字符。「当前模型可能保留会话」是这段对话的模型会自己记住发过去的内容，临时资料不适合给它。「正在生成」是上一条还在准备或生成时，快捷回复或脚本又想发送。最后两条是准备的时候你点了「取消发送」、改了文字或附件，或者换了对话、分支、模型。
- 解决：写着「本轮不带这份资料」或「已跳过」的不用处理，你的话照常发出。最后两条是没有发出去，你写的字还在输入框里，看一遍再点发送。

准备的时候，输入框上方写着「正在准备…」。不想等就点「跳过」，这一轮不带它的资料，照常发送。跳过或取消之前已经调用的模型，费用退不回来。总是超时或失败，就把这句话告诉插件作者；不想用它，在插件的「权限…」里关掉这一项。

<a id="err-no-text"></a>

## 模型没有返回正文、被审查拦下

- 也叫：空回复、没反应、content_filter、PROHIBITED_CONTENT、SAFETY、RECITATION、审核、破限
- 原文：{0} 没有返回正文{1}
- 原文：{0} 的内容审查拦下了这次请求（{1}）。这是 Gemini 服务端的审查，设置里关不掉，换 API Key 或中转也一样。可以换用别的模型；或者回滚最近几轮、改掉角色卡和预设里可能触发它的内容再试（最常见的是露骨内容里出现了年龄小或看起来年幼的角色）。
- 原文：{0} 的安全过滤拦下了这次回复（{1}）。可以重试、改写最近的输入，或者换用别的模型。
- 原文：{0} 认为回复和已有的受版权保护的文字太像，没有给出（{1}）。重试一次，或者换个说法。
- 原文：{0} 的模型拒绝了这次请求（{1}）。可以重试、改写最近的输入，或者换用别的模型。
- 英文：{0} returned no text{1}
- 英文：{0}'s content check blocked this request ({1}). This is Gemini's own check on Google's servers: no setting turns it off, and another API key or relay gets the same answer. Use another model, or roll back the last few turns and change what in the card or preset may trigger it (most often, explicit content with a young or young-looking character).
- 英文：{0}'s safety filter blocked this reply ({1}). Try again, rephrase the last input, or use another model.
- 英文：{0} held the reply back as too close to existing copyrighted text ({1}). Try again, or put it another way.
- 英文：{0}'s model declined this request ({1}). Try again, rephrase the last input, or use another model.
- 出现在：发出一轮对话时
- 原因：模型回了空内容。括号里写着 PROHIBITED_CONTENT、SAFETY、content_filter 的，是供应商自己的内容审查拦下了；refusal 是模型自己拒绝回答（Claude 会这样说），不是 CicaTavern 的问题，在 CicaTavern 里关不掉；RECITATION 是模型觉得和受版权保护的文字太像。请求里能放宽的审核应用都已经开到最宽（Gemini 的各类安全过滤和 Agent Platform 的破限检测都是关的）；剩下的是供应商服务器那边的检查，比如 Gemini 的 PROHIBITED_CONTENT，谁都关不掉。
- 解决：重试一次；不行就换个模型，或者回滚最近几轮、改掉可能触发审查的内容。Gemini 的 PROHIBITED_CONTENT 换密钥、换中转都一样。模型写了思考、只是没写正文的，那一轮会留着，见「光是思考就用完了输出上限，或者只有思考没有正文」。

<a id="err-help-lookups"></a>

## 助手查了很多次资料还没有回答

- 也叫：应用帮助报错、查资料停了、小助手没回答
- 原文：助手查了 {0} 次资料还没有回答：可以重新生成，或者换个问法
- 英文：The assistant looked things up {0} times without answering: regenerate, or ask another way
- 出现在：直连对话打开了「应用帮助」，发出一轮对话时
- 原因：一轮里助手最多查 6 次帮助资料和源码，查满了还在要查，没给出回答。多半是问题太宽，或者模型没照要求在查完后回答。
- 解决：点「重新生成」再试；把问题问具体些（哪个界面、哪句报错）；或者换个更强的模型。

<a id="err-reply-upstream-end"></a>

## 上游没写完就停了

- 也叫：突然结束、写到一半停了、停在半句、话没说完、回复断在半句、内容审查截断、安全过滤、SAFETY、PROHIBITED_CONTENT、content_filter、finish_reason、卡一下就结束了
- 平台：Windows、Mac、安卓、手机浏览器
- 原文：⚠ 上游审查，没写完
- 原文：⚠ 上游停在半句
- 原文：⚠ 上游停住，等到超时
- 原文：上游问题：{0} 写到中途停住，一直没有发来新内容，应用等到「超时」才断开（供应商的「高级」里可以调）。写好的部分留下了，可以继续生成或重新生成。
- 原文：上游问题：{0} 写到中途停住，一直没有发来新内容，应用等了十分钟才断开。写好的部分留下了，可以继续生成或重新生成。
- 原文：上游 {0} 写到中途，连着 {1}没有发来任何内容，应用按供应商「高级」里的「超时」断开了。停住的是上游，断开的是应用：可以继续生成，想多等就把「超时」调长。
- 原文：上游写到中途停住，应用等到超时断开了，写好的部分留下了
- 原文：上游问题：{0} 的内容审查在这里截住了回复（停止原因 {1}），不是应用停的。可以改写最近的输入或换个模型重新生成；直接继续生成，常常会停在同一个地方。
- 原文：上游问题：{0} 没写完就停了（停止原因 {1}），不是应用停的。可以继续生成或重新生成；总是这样就换个模型或供应商。
- 原文：上游问题：{0} 没写完就结束了连接，也没说停止原因（模型、供应商或中转站那边断的），不是应用停的。可以继续生成或重新生成；总是这样就换个模型或供应商。
- 原文：多半是上游问题：{0} 报的是正常写完（停止原因 {1}），但文字停在半句；应用收到的就这么多。有些供应商会把内容审查的截断也报成正常结束。可以继续生成或重新生成。
- 原文：多半是上游问题：{0} 报的是正常写完，但文字停在半句；应用收到的就这么多。有些供应商会把内容审查的截断也报成正常结束。可以继续生成或重新生成。
- 原文：上游模型的内容审查截住了回复，写好的部分留下了（停止原因：{0}）
- 原文：上游没写完就结束了回复，写好的部分留下了（停止原因：{0}）
- 原文：上游报的是正常结束，但回复停在半句（停止原因：{0}）
- 原文：上游没写完就停了（停止原因：{0}）
- 英文：⚠ Cut by upstream's content check
- 英文：⚠ Upstream stopped mid-sentence
- 英文：⚠ Upstream went silent, timed out
- 英文：Upstream problem: {0} went silent partway, and the app hung up once the timeout ran out (set under the provider's Advanced). What was written has been kept. Continue or regenerate.
- 英文：Upstream {0} went silent partway: nothing for {1}, so the app hung up, as the timeout under the provider's Advanced says. Upstream stopped sending; the app closed the connection. Continue, or raise the timeout to wait longer.
- 英文：Upstream went silent partway and the app timed out; what was written has been kept
- 英文：Upstream problem: {0}'s content check cut the reply off here (stop reason {1}). The app did not stop it. Reword your last message or switch models and regenerate; continuing often stops at the same place.
- 英文：Upstream problem: {0} stopped before it was done (stop reason {1}). The app did not stop it. Continue or regenerate; if it keeps happening, switch model or provider.
- 英文：Upstream problem: {0} ended the connection before it was done and gave no stop reason (cut at the model, provider or relay). The app did not stop it. Continue or regenerate; if it keeps happening, switch model or provider.
- 英文：Most likely an upstream problem: {0} reported a normal end (stop reason {1}), but the text stops mid-sentence, and this is all the app received. Some providers report a content-check cut as a normal end. Continue or regenerate.
- 英文：Most likely an upstream problem: {0} reported a normal end, but the text stops mid-sentence, and this is all the app received. Some providers report a content-check cut as a normal end. Continue or regenerate.
- 英文：The upstream model's content check cut the reply off; what was written has been kept (stop reason: {0})
- 英文：Upstream ended the reply before it was done; what was written has been kept (stop reason: {0})
- 英文：Upstream reported a normal end, but the reply stops mid-sentence (stop reason: {0})
- 英文：Upstream stopped before the reply was done (stop reason: {0})
- 出现在：最新回复的末尾和下方的小标签；设置 → 更多 → 错误日志
- 原因：问题在上游（模型、供应商或中转站），不是应用停的。分三种：模型自己的内容审查在半路截住；连接没给结束标记就关了；报的是正常写完，文字却停在半句（有些供应商把审查截断也报成正常结束，所以写「多半」）。另有一种是上游写到中途停住、一直不发内容，应用等满「超时」（默认 600 秒）才断开：停住的是上游，断开的是应用。
- 解决：写好的部分会留下来，这时不会自动补写变量。点提示里的「继续生成」接着写，或者重新生成。被内容审查截住的，继续生成常常还停在同一个地方：改写最近的输入，或者换个模型。总是没说原因就断，换个供应商或中转站。

报的是正常写完、句子也完整的回复不会标。只有变量更新块没写完的也不标，照常自动补写变量。

<a id="err-truncated"></a>

## 回复写到输出上限被截断

- 也叫：回复不完整、话没说完、截断、max_tokens、length、变量块没了、选项没了
- 原文：⚠ 写到输出上限，被截断
- 原文：回复写到了输出上限，后面被截断（末尾的选项、变量块可能缺了）
- 原文：⚠ 联网搜索中途停了，没写完
- 英文：⚠ Cut off at the output limit
- 英文：The reply hit the output limit and was cut off (choices or variable blocks at the end may be missing)
- 英文：⚠ Paused mid-search, unfinished
- 出现在：回复下方的提示、错误日志里
- 原因：模型写到了单次输出的上限，后半段没写出来。上限是供应商「高级」里填的「最大输出 token」，没填就看模型和接口自己的；预设的「最大回复长度」只告诉模型，不会截断。会思考的模型把一部分额度花在思考上，更容易碰到。联网搜索搜了太多次时也会中途停下。
- 解决：平时会先自动接着写两次（设置 → 世界书与状态 → 扫描与状态 → 回复写到输出上限时自动接着写）。还没写完就点回复下方的「继续生成」让模型从断开的地方接着写（或在输入框里输入 /continue）；常这样就调大上限：在这个供应商的「高级」里填「最大输出 token」（比如 64000）。标签的详细说明写着这次停在多少 token、上限从哪来。填大了还在同样的地方断，是模型或中转站自己压低了，换模型或把思考调低。

<a id="err-thinking-cap"></a>

## 光是思考就用完了输出上限，或者只有思考没有正文

- 也叫：只有思考没有正文、没有返回正文 max_tokens、思考太长、正文写进思考里了、从思考里取正文
- 原文：⚠ 只有思考，没有正文
- 原文：模型只写了思考，没写正文
- 英文：⚠ Thinking only, no reply text
- 英文：The model only wrote its thinking, no reply text
- 原文：{0} 的模型光是思考就用完了输出上限{1}，还没写到正文。在「模型供应商」这个供应商的「高级」里把「最大输出 token」填大（比如 64000），或者把思考调低、关掉
- 原文：{0} 的模型光是思考就用完了输出上限，还没写到正文。把思考调低或关掉，再试一次
- 英文：{0}'s model used up the output limit{1} on thinking alone and never got to the reply.
- 出现在：聊天页，回复下方的提示；错误日志里
- 原因：思考也算在输出上限里，这一轮的思考把上限占满了，正文一个字都没写。没到上限的，是模型或中转站把正文当成思考发来了，或者模型想完就停了。
- 解决：这一轮留着，思考展开在上面（4.0.1 起；以前整轮不存）。正文混在思考里的，点「从思考里取正文」，删掉不要的，保存剩下的，变量会按它算好；思考里没有正文的，点「重新生成」，不管它接着写也可以。常这样的话，在这个供应商的「高级」里把「最大输出 token」填大（比如 64000），或者在顶栏、设置里把思考调低，或在供应商的「高级」里把「思考」关掉。

<a id="err-forge-plan-cut"></a>

## 出方案写到输出上限

- 也叫：写的方案读不出来、方案截断、出方案失败、创作角色卡到上限、方案写不完
- 原文：{0} 写的方案读不出来{1}，再试一次，或者换个模型
- 原文：（写到输出上限被截断了，自动接着写了 {0} 次还没写完）
- 原文：（写到输出上限被截断了）
- 原文：。还是写不完的话：换一个单次能写更多的模型；会思考的模型，在「模型供应商」这个供应商的「高级」里把「思考」关掉；或者把规模调低、玩法积木和开场白选少一些
- 英文：{0} wrote a plan that can't be read{1}
- 出现在：创作角色卡的「出方案」
- 原因：整份方案一次写完，思考也算在输出上限里。写到上限时会从断开的地方自动接着写，最多三次，还是没写完，或者接起来读不通。模型没写到上限也读不出来的，是没按格式写。
- 解决：点报错下面的「换个模型…」换一个单次能写更多的；会思考的模型，在「模型供应商」这个供应商的「高级」里把「思考」关掉；把规模调低一档，玩法积木、开场白少选一些，附的资料少放一些。

<a id="err-continue"></a>

## 继续生成用不了

- 也叫：continue 失败、接着写不了
- 原文：没有可以继续生成的回复
- 原文：开场白不能继续生成，发一句话接着玩就行
- 原文：要继续生成的回复不存在
- 英文：There is no reply to continue
- 英文：An opening can't be continued; just send a message to go on
- 英文：The reply to continue doesn't exist
- 出现在：点「继续生成」或输入 /continue 时
- 原因：最新一条不是模型的回复（比如对话还只有开场白，或者最后一条是你说的话），或者那条回复已经删掉了。
- 解决：对话还只有开场白时，直接发一句话；想改开场白，在「修改角色卡」里改，再开新对话；最后一条是你的话时直接发送或重新生成。

<a id="err-edit-message"></a>

## 改消息时内容不能为空

- 原文：内容不能为空；整轮不要了可以用「回滚到这里」
- 原文：开场和剧情存档不能在这里改；存档用「查看 / 修改」
- 英文：The text can't be empty. To drop the whole turn, use "Roll back to here"
- 英文：The greeting and story archives can't be edited here. For an archive, use "View / edit"
- 出现在：修改一条消息后保存时
- 原因：把消息清空了，或者要改的是开场白、剧情存档。
- 解决：整轮不要了，用那条消息下面的「回滚到这里」；剧情存档点「查看 / 修改」去改。

<a id="err-ejs"></a>

## EJS 模板出错

- 也叫：EJS、模板报错、楼层渲染
- 原文：⚠ {0} 条 EJS 模板出错
- 原文：回复里的 EJS 模板出错：{0}
- 原文：发给模型的内容里有 EJS 模板出错：{0}
- 英文：⚠ {0} EJS template errors
- 英文：An EJS template in the reply failed: {0}
- 英文：An EJS template in what was sent to the model failed: {0}
- 出现在：回复下方或你那条消息下方的提示、错误日志里
- 原因：角色卡、世界书或正则里写的 EJS 模板（<% %> 这类）运行出错，多是卡作者的模板用到了这里没有的函数或变量。出错的那段不显示，其他照常。
- 解决：把鼠标放在提示上能看到具体哪里出错。一般不影响剧情；想修的话把报错发给卡作者。

<a id="err-card-ui"></a>

## 卡片界面里的报错

- 也叫：状态栏报错、前端报错、酒馆助手、卡的界面弹红框
- 原文：卡片界面用了 /{0}，CicaTavern 没有这个命令，跳过了这一步（其余照常执行）
- 原文：界面保存的变量太大
- 原文：不支持修改条目的「{0}」
- 原文：要渲染的内容太长
- 原文：要检查的模板太长
- 原文：对话已经开始，不能再换开场白
- 原文：地址不对
- 英文：The card interface used /{0}, which CicaTavern does not have: that step was skipped (the rest ran as usual)
- 英文：The variables the card's UI saved are too large
- 英文：Changing an entry's “{0}” is not supported
- 英文：The texts to render are too long
- 英文：The template to check is too long
- 英文：The chat has already started; its opening can't be switched now
- 英文：That address isn't valid
- 出现在：角色卡自带的网页界面（状态栏、开场页、面板）
- 原因：卡的界面脚本请 CicaTavern 做了一件它不支持或不允许的事：用了这里没有的斜杠命令（这一步跳过，其余照常执行）、存的变量超过 20 万字、改世界书条目的某个字段、对话开始后还要换开场白，或者给了一个写错的网址。
- 解决：这是卡的界面和 CicaTavern 的兼容问题，正文对话一般不受影响。开场白要在发出第一句之前换；其他的可以把报错发给卡作者或开发者。

<a id="err-slash-command"></a>

## 斜杠命令没执行，或者名字不能用

- 也叫：命令用不了、命令没在运行、命令重名、登记命令失败、/命令没反应
- 原文：/{0} 是「{1}」的命令，它现在没在运行。再发送一次，就当普通的话发出去
- 英文：/{0} is a command of "{1}", which is not running now. Send it again to send it as plain text
- 原文：「{0}」的 /{1} 出错了：{2}
- 英文：/{1} of "{0}" failed: {2}
- 原文：「{0}」的 /{1} 没做完：它所在的界面关掉或重新加载了
- 英文：/{1} of "{0}" did not finish: the page it runs in was closed or loaded again
- 原文：/{0} 是应用自带的命令，换一个名字
- 英文：/{0} is one of the app's own commands. Use another name
- 原文：/{0} 已经是「{1}」的命令了，换一个名字
- 英文：/{0} is already a command of "{1}". Use another name
- 原文：命令名不能是空的，不能有空格和 |，也不能用 / # : 开头：{0}
- 英文：A command's name cannot be empty, hold spaces or |, or start with / # : — {0}
- 原文：登记命令要写 name 和 run
- 英文：Registering a command needs name and run
- 出现在：输入框、快捷回复；错误日志
- 原因：命令是角色卡或插件带的。前三条是你用它的时候：它的脚本还没加载好或者插件关着、它自己出错、执行到一半它的界面没了。后四条是它登记命令的时候名字不能用，和自带的重名，或者另一个插件先占了这个名字。
- 解决：没在运行就等一两秒再试，或者去「设置 → 更多 → 插件」把它打开；打的字还在输入框里。它自己出错的，把冒号后面的话发给作者。两个插件抢同一个名字时，关掉先占着的那个，再重新打开对话。名字不能用的，要作者改名。

<a id="err-workshop-avatar"></a>

## 换不了头像

- 也叫：头像传不上、头像太大、头像格式不对
- 原文：头像压缩后还是超过 200 KB，换一张简单点的图
- 英文：The avatar is still over 200 KB after compressing; pick a simpler image.
- 原文：头像超过 200 KB，换一张小一点的图
- 英文：The avatar is over 200 KB; pick a smaller image
- 原文：头像只能是 webp 或 png 图片
- 英文：An avatar can only be a webp or png image
- 原文：这张图读不了，换一张试试
- 英文：This image can't be read; try another one.
- 原文：头像不能是动图：换一张静态的 PNG 或 WebP
- 英文：An avatar can't be animated. Use a still PNG or WebP
- 原文：头像不能超过 512×512：缩小一点再换
- 英文：An avatar can be at most 512×512. Make it smaller and try again
- 原文：头像要用 PNG 或 WebP
- 英文：An avatar must be PNG or WebP
- 原文：这张头像被管理员撤下了：换一张
- 英文：A moderator removed this avatar. Choose another one
- 出现在：工坊 → 我的发布 → 点头像换图
- 原因：应用会把选的图裁成 256×256 再压缩，细节特别多的图压完可能还超过 200 KB；选的文件不是图片，或者浏览器读不了它。一天最多换 3 次，超过时会提示操作太频繁。
- 解决：换一张颜色和细节简单些的图，或者先用别的软件把图裁小；第二天再换。

<a id="err-frame-storage-save"></a>

## 卡的界面存的东西没保存上

- 也叫：界面存档丢了、localStorage 没存上、卡的设置没记住
- 原文：「{0}」的界面存的内容没能交给应用保存，正在重试；重试成功前关掉页面会丢。
- 英文：What the pages of "{0}" saved has not reached the app yet; retrying. Closing the page before it gets through loses it.
- 原文：「{0}」的界面存的内容这次没能读到，界面这次存不了东西；刷新页面再试。
- 英文：What the pages of "{0}" saved could not be read this time, so they can't save anything now. Reload the page to try again.
- 原文：卡和插件界面以前存在浏览器里的内容，有 {0} 项因为超过它的上限没能挪到应用里，先留在这个浏览器里。
- 英文：{0} item(s) that card and plugin pages had saved in this browser were over their limit and could not be moved into the app; they stay in this browser for now.
- 原文：卡和插件界面以前存在浏览器里的内容，有 {0} 项没能挪到应用里（超过上限，或者名字太长），先留在这个浏览器里。
- 英文：{0} item(s) that card and plugin pages had saved in this browser could not be moved into the app (over the limit, or a name too long); they stay in this browser for now.
- 原文：「{0}」的界面这次存的内容超过了它的上限（另一个窗口或设备也在存），没有存上；界面里已换成应用里存的。
- 英文：What the pages of "{0}" just saved went over its limit (another window or device is saving too) and was not kept; the pages now show what the app has.
- 原文：「{0}」的界面这次存的内容应用没有收下，没有存上；界面里已换成应用里存的。
- 英文：The app did not accept what the pages of "{0}" just saved, so it was not kept; the pages now show what the app has.
- 出现在：卡或插件的界面（状态栏、面板、开场页）存东西、打开时，或者更新后第一次打开应用时；每张卡每种情况提示一次，也记进「错误日志」；搬不过去的那条只在第一次提示
- 原因：卡和插件界面存的东西（localStorage）放在应用的数据文件夹里。第一条：界面一存，页面先记下，再交给后台；后台没收到（后台服务停了、断开了），页面会一直重试。第二条：打开界面时没能从后台读到它存的东西，这次界面存不了。第三条：以前存在浏览器里的东西搬进应用时，有的超过了这张卡或插件约 50 万字的上限（或者名字太长），就先留在浏览器里没搬。第四条：另一个窗口或设备同时也在给这张卡存东西，合起来超过了上限。第五条：应用不收这次存的内容（比如一次存得太大）。后两种界面里会换成应用里存的那份，不会两边对不上。
- 解决：第一、二条先确认应用还开着（关掉所有窗口再从桌面图标打开），然后刷新页面。第三条一般不用管：留下的那几项还在浏览器里，下次打开会再试；卡的界面清掉一些旧内容后就能搬过去。

<a id="err-vn-save"></a>

## 视觉小说里不能存档

- 原文：这里还不能存档：等这一轮写完再存
- 英文：Can't save here yet: wait for this turn to finish
- 出现在：视觉小说模式点存档时
- 原因：这一轮还在生成，或者还没有可存的画面。
- 解决：等这一轮写完再存。

<a id="err-vn-face-helper"></a>

## 辅助模型没能标表情

- 原文：辅助模型没能标表情（{0}），这一轮按叙述判断。
- 英文：The helper model couldn't label expressions ({0}); this turn goes by the narration.
- 出现在：视觉小说模式
- 原因：给立绘挑表情要用辅助模型读台词，这次调用失败了（括号里是原因，多是辅助模型的供应商连不上或密钥不对）。
- 解决：这一轮表情按叙述猜，不影响剧情。经常出现的话，在 设置 → 配图与声音 的「画面提示词」里检查辅助模型能不能用。

<a id="err-image-refused"></a>

## 画图被拒绝：没过内容审核

- 也叫：生图失败、画不出来、moderation、content policy、nsfw、flagged
- 原文：{0} 拒绝画这张：多半是提示词或参考图没过它的内容审核。改掉敏感的描述再画，或者在「配图与声音」里关掉参考图试试。（{1}）
- 英文：{0} refused to draw this one: the prompt or reference image most likely failed its content moderation. Remove anything sensitive and draw again, or try turning off the reference image in "Pictures & sound". ({1})
- 出现在：配图、画头像、画人设图时
- 原因：生图服务自己的内容审核拦下了提示词或参考图（角色头像）。gpt-image 已经用的是 OpenAI 最宽松的一档审核，Gemini 生图的安全过滤也是关的，再被拦就是服务那边关不掉的检查。
- 解决：点「配图」后弹出的提示词确认框里，改掉敏感的描述再画；或者在 设置 → 配图与声音 的「画图方式」里关掉参考图再画；也可以换一种画图方式。

<a id="err-gemini-404"></a>

## Gemini 画图或朗读返回 404

- 原文：（模型名不对，或者这个供应商不是 Google 的地址）
- 原文：（模型名不对，或者「{0}」不是 Google 的地址{1}）
- 英文：(a wrong model name, or this provider isn't Google's address)
- 英文：(a wrong model name, or "{0}" isn't Google's address{1})
- 出现在：用 Gemini 画图、Gemini 朗读时，跟在供应商的报错后面
- 原因：Gemini 的画图和朗读只能走 Google 自己的接口：模型名写错，或者选的供应商不是用「Gemini API」或「Gemini Agent Platform」模板建的（普通中转站多半没有这个接口）。
- 解决：在 设置 → 配图与声音 里，给 Gemini 画图或朗读选用「Gemini API」或「Gemini Agent Platform」模板建的供应商，模型名从下拉提示里选。

<a id="err-comfy-unreachable"></a>

## 连不上 ComfyUI

- 平台：Windows、Mac
- 原文：连不上 ComfyUI：先打开 ComfyUI，再确认地址（默认 http://127.0.0.1:8188）
- 原文：连不上 ComfyUI（{0}）：先把它开起来，地址对了再读取。（{1}）
- 英文：Can't connect to ComfyUI: start ComfyUI, then check the URL (default http://127.0.0.1:8188)
- 英文：Can't reach ComfyUI ({0}): start it, check the address, then read again. ({1})
- 出现在：用 ComfyUI 画图、点「读取模型」时
- 原因：ComfyUI 没开，或者填的地址、端口不对。
- 解决：先启动 ComfyUI，等它的网页能打开，再把那个地址（默认 http://127.0.0.1:8188 ）填到「画图方式」里。手机访问时，ComfyUI 也是由电脑去连的，地址照样填电脑上的。

<a id="err-comfy-exec"></a>

## ComfyUI 执行出错

- 原文：ComfyUI 执行出错：{0} 节点 {1}：{2}{3}
- 原文：ComfyUI 执行出错，去 ComfyUI 界面看看是哪个节点
- 原文：（显存不够：画幅小一点，或者先关掉别的占显存的程序）
- 英文：ComfyUI failed while running: {0} node {1}: {2}{3}
- 英文：ComfyUI hit an error. Check the ComfyUI interface to see which node failed
- 英文：(out of video memory: use a smaller picture size, or close other programs using the GPU first)
- 出现在：用 ComfyUI 画图时
- 原因：工作流在 ComfyUI 里运行时出错：某个节点的模型文件没有、节点没装，或者显存不够（out of memory）。
- 解决：到 ComfyUI 的网页里看出错的节点；缺节点的用 ComfyUI Manager 装上；显存不够就选小一点的画幅，或关掉别的占显存的程序。

<a id="err-comfy-size"></a>

## ComfyUI 画出来的尺寸不对

- 原文：ComfyUI 画出来是 {0}×{1}，不是{2}：工作流里找不到酒馆能改的宽高。在 ComfyUI 里把 Empty Latent Image 的宽高改成 %width% 和 %height%，再导出（API）导入。
- 原文：ComfyUI 画出来是 {0}×{1}，不是{2}：工作流里 {3} 也定了尺寸，酒馆不改它。在 ComfyUI 里去掉它，或把它的宽高改成 %width% 和 %height%，再导出（API）导入。
- 原文：找不到酒馆能改的宽高，选的画幅不会生效：把 Empty Latent Image 的宽高改成 %width% 和 %height%，再导出（API）导入
- 英文：ComfyUI drew {0}×{1}, not {2}: the workflow has no width and height the tavern can change. Set Empty Latent Image's width and height to %width% and %height% in ComfyUI, then export (API) and import again.
- 英文：ComfyUI drew {0}×{1}, not {2}: {3} in the workflow also sets a size, which the tavern leaves alone. Remove it in ComfyUI, or set its width and height to %width% and %height%, then export (API) and import again.
- 英文：No width and height the tavern can change, so the picture size you pick won't take effect: set Empty Latent Image's width and height to %width% and %height%, then export (API) and import again
- 出现在：导入 ComfyUI 工作流后、用它画图时
- 原因：导入的工作流里宽高写死了，酒馆改不了，所以选的横图、竖图不生效。
- 解决：在 ComfyUI 里把 Empty Latent Image（或决定尺寸的节点）的宽、高改成 %width% 和 %height%，用「导出（API）」导出，再到「画图方式」里重新导入。

<a id="err-comfy-lora"></a>

## ComfyUI 加不了 LoRA

- 原文：工作流里找不到采样器用的模型，加不了 LoRA
- 英文：No sampler in the workflow takes a model, so a LoRA can't be added
- 出现在：用导入的 ComfyUI 工作流、并且这张卡设了 LoRA 时
- 原因：酒馆要把 LoRA 接在采样器用的模型上，这个工作流里找不到这样的节点（用了少见的自定义节点）。
- 解决：换一个用标准采样器（KSampler 等）的工作流，或者把 LoRA 直接做进工作流里，卡的「画风与 LoRA」里不再选。

<a id="err-sd-unreachable"></a>

## 连不上 SD WebUI

- 平台：Windows、Mac
- 原文：连不上 SD WebUI：先打开 WebUI（启动参数加 --api），再确认地址（默认 http://127.0.0.1:7860）
- 英文：Can't reach SD WebUI: start the WebUI (with --api), then check the address (default http://127.0.0.1:7860)
- 出现在：用 SD WebUI 画图时
- 原因：WebUI 没开、地址不对，或者启动时没加 --api，酒馆调不了它。
- 解决：在 WebUI 的启动参数里加上 --api 再启动（用整合包启动器的，在启动器的设置里打开 API），等网页能打开后，把地址（默认 http://127.0.0.1:7860 ）填到「画图方式」里。

<a id="err-image-url"></a>

## 手动填的生图接口地址或 Key 不对

- 也叫：手动填地址、生图接口地址、生图 Key、接口地址不对
- 原文：生图接口地址要写成 http:// 或 https:// 开头的网址，写到 /v1 为止
- 原文：生图接口地址里不要带账号密码，密钥填在 API Key 里
- 原文：生图接口的 API Key 格式不对：只能是一串不带空格的字母、数字和符号
- 原文：先填生图接口的地址，再填它的 API Key
- 原文：还没填生图接口的地址：在「配图与声音」里填
- 原文：选了手动填地址，还没填接口地址
- 英文：The image API address must start with http:// or https:// and go up to /v1
- 英文：Leave the account and password out of the image API address; put the key in API Key
- 英文：The image API key doesn't look right: it should be one run of letters, digits and symbols without spaces
- 英文：Enter the image API address first, then its API key
- 英文：No image API address yet: enter one in Pictures & sound
- 英文：You chose to enter the address by hand but have not entered it
- 出现在：保存配图设置、点「获取」、画图时（画图方式选了 OpenAI 兼容图片接口，供应商选了「手动填地址和 Key」）
- 原因：接口地址空着或不是网址，或者 Key 里带了空格、换行等。
- 解决：接口地址照服务商文档写到 /v1 为止（比如 https://api.mosi.cn/v1）；Key 从服务商后台重新复制一遍，前后不要带空格。

<a id="err-novelai"></a>

## NovelAI 令牌不对或付费问题

- 也叫：NAI、Anlas、Opus、pst 令牌
- 原文：NovelAI 令牌格式不对：在 NovelAI 网页「设置 → Account → Get Persistent API Token」复制（pst- 开头）
- 原文：NovelAI 不认这个令牌：在 NovelAI 网页重新生成持久令牌，再到「配图与声音」里粘贴。（{0}）
- 原文：NovelAI 要求付费：订阅没生效，或者这张超出了 Opus 的免费范围而 Anlas 不够。（{0}）
- 原文：NovelAI 一个账号同时只画一张，上一张还没画完，稍等再画。
- 原文：NovelAI 读不了一起发去的人设图或立绘：把那张图重新上传一次（会存成 PNG）再画。（{0}）
- 原文：（已过期）
- 英文：The NovelAI token doesn't look right: copy it from "Settings → Account → Get Persistent API Token" on the NovelAI website (it starts with pst-)
- 英文：NovelAI didn't accept this token: generate a new persistent token on the NovelAI website and paste it in "Pictures & sound". ({0})
- 英文：NovelAI asks for payment: your subscription isn't active, or this picture is outside Opus's free range and you don't have enough Anlas. ({0})
- 英文：NovelAI draws only one picture at a time per account, and the last one isn't done yet. Wait a moment and try again.
- 英文：NovelAI couldn't read the reference image or sprite sent along: upload that picture again (it is saved as a PNG), then draw. ({0})
- 英文：(expired)
- 出现在：保存 NovelAI 令牌、用 NovelAI 画图、看账户状态时
- 原因：令牌要用「持久令牌」（pst- 开头），不是登录密码；令牌重新生成过之后旧的就失效；订阅过期（账户状态后面显示「（已过期）」）或 Anlas 不够时 NovelAI 不给画。照立绘或人设图画时，应用会先把 PNG 图调成 NovelAI 收的尺寸；WebP 和 JPG（有的角色包自带）调不了，NovelAI 可能不收。
- 解决：在 NovelAI 网页「设置 → Account → Get Persistent API Token」复制令牌，粘贴到「画图方式」里的 NovelAI。付费问题去 NovelAI 续订或买 Anlas。说读不了人设图或立绘时，把那张图存下来，在原处重新上传一次。令牌和密钥一样，不要发到群里。

<a id="err-novelai-relay"></a>

## NovelAI 中转站不认 Key 或要求付费

- 也叫：NAI 中转、第三方中转、中转站 Key、积分不够、402、401
- 原文：中转站不认这个 Key：检查「配图与声音 → 画图方式」里填的 Key 和接口地址。（{0}）
- 原文：中转站要求付费：{0}
- 英文：The relay doesn't accept this key: check the key and address under Pictures & sound → Image backend. ({0})
- 英文：The relay asks for payment: {0}
- 出现在：NovelAI 的「连到」选了「第三方中转」，画图或点「检查」时
- 原因：括号里和冒号后面是中转站自己的原话。不认 Key：Key 填错、过期，或者 Key 不是这个地址的。要求付费：中转站的积分或额度不够，或者这张超出了它免费的范围（很多中转按 1MP、28 步、带不带参考图算）。
- 解决：Key 的问题到中转站重新复制 Key，填进「中转站的 Key」再保存。付费问题照中转站说的办：充值，或者在「尺寸」里选「都在 1MP 以内」，关掉照人设图画。

<a id="err-media-settings"></a>

## 配图与声音的设置保存不了

- 原文：{0}地址不对
- 原文：模型名不对：{0}
- 原文：Gemini 模型名不对（例如 {0}）
- 原文：朗读模型名不对（例如 gpt-4o-mini-tts）
- 原文：模型文件名不对：{0}
- 原文：ComfyUI 的选项名不对：{0}
- 原文：转写模型名不对（例如 whisper-1）
- 原文：本地转写服务地址不对：要以 http:// 或 https:// 开头
- 原文：尺寸要写成「宽x高」，比如 832x1216，每边 {0} 到 {1}：{2}
- 原文：选了第三方中转，还没填中转站地址
- 原文：生图接口地址要写成 http:// 或 https:// 开头的网址，写到 /v1 为止
- 原文：其他设置都存好了，只有这一处没存：{0}
- 原文：其他设置都存好了，有 {0} 处没存：{1}
- 英文：{0} URL isn't valid
- 英文：That model name isn't valid: {0}
- 英文：That isn't a Gemini model name (for example {0})
- 英文：Invalid voice model name (e.g. gpt-4o-mini-tts)
- 英文：Model file name not valid: {0}
- 英文：ComfyUI option name not valid: {0}
- 英文：The transcription model name isn't valid (for example whisper-1)
- 英文：The local transcription server's address isn't valid: it must start with http:// or https://
- 英文：Write a size as width x height, such as 832x1216, each side {0} to {1}: {2}
- 英文：Third-party relay chosen, but no relay address yet
- 英文：Everything else is saved. Only this one is not: {0}
- 英文：Everything else is saved; {0} are not: {1}
- 出现在：设置 → 配图与声音、语音输入里保存，或者画图前选模型时
- 原因：填的地址或名字格式不对：地址要以 http:// 或 https:// 开头、中间不能有空格；模型名只能有字母、数字和 . _ - : / @ + 这些符号，不能有空格和中文。「ComfyUI地址不对」「SD WebUI地址不对」「本地语音桥接地址不对」都是这一类。3.1.0 和更早的版本里，一栏不对整页都存不了，哪怕它在别的页、看不见：改朗读设置却报「生图接口地址」，多半是浏览器把保存过的用户名和密码自动填进了配图的「接口地址」和「API Key」；这时窗口常常一打开就显示「有改动还没保存」，而且只有存过密码的那个浏览器（比如客户端用的 Edge）会这样。
- 解决：3.1.0 以后的版本，其他设置照常保存，窗口会跳到没存的那一栏并写明原因，改好再点一次「保存」。3.1.0 和更早的版本报「生图接口地址」时，到「配图 → 画图方式」选「OpenAI 兼容图片接口」，「供应商」选「手动填地址和 Key」，把「接口地址」和「API Key」清空，再换回原来的选择保存；也可以在浏览器的密码管理里删掉为 127.0.0.1 保存的密码。其他的照括号里的例子改。模型名最好从下拉提示里选，或者点「读取模型」「从接口获取」让它填。自定义尺寸写成 832x1216 这样，每边 256 到 4096。NovelAI 选了「第三方中转」就要填「中转站地址」，不用中转就把「连到」改回「NovelAI 官方」。

<a id="err-vn-scene-list"></a>

## 场景和自选背景没读出来

- 原文：没能读取场景和自选背景，请重试。
- 英文：Could not load scenes and your chosen background. Please try again.
- 出现在：视觉小说模式 → 场景
- 原因：没能从后台读到这张卡的场景列表，可能是网络中断或后台还没准备好。
- 解决：确认能连上后台，点「重新读取」或重新打开「场景」。不用重新上传自选背景。

<a id="err-model-no-pictures"></a>

## 这个模型看不了图片

- 也叫：发图报错、模型看不到图、不支持图片
- 原文：{0} · {1} 看不了图片：换一个能看图的模型，或者去掉图片再发
- 原文：订阅模型暂时看不了图片：换成供应商的模型，或者去掉图片再发
- 原文：当前模型看不了图片：换一个模型，或者去掉图片再发。
- 原文：前面有 {0} 张图没发给模型：它看不了图片，或者图片不在这台设备上
- 英文：can't look at pictures: switch to a model that can, or remove the pictures and send again
- 出现在：发带图片的消息时
- 原因：这个对话用的模型只收文字（DeepSeek 的多数模型、部分国产模型），或者供应商不收图片。最后一条是之前的消息里有图，模型看不了，文字照常发了。
- 解决：
1. 顶栏换一个能看图的模型再发。话和图都放回输入框了，不用重选。
2. 这个模型其实能看图：设置 → 模型 → 模型供应商，展开「哪些模型能看图」，把它改成「能看图」再保存。
3. 没报错，但模型说没看到图，或者说的内容不对：多半是中转站没把图转过去，换一个供应商试试。

<a id="err-chat-picture"></a>

## 发给模型的图片读不出来

- 也叫：HEIC 打不开、照片发不出去、图片还在处理
- 原文：这台设备读不出「{0}」，换成 JPG 或 PNG 再试
- 原文：有一张图片读不出来，请换一张
- 原文：图片太大了，一张最多 {0} MB
- 原文：一条消息最多带 {0} 张图片，多出来的 {1} 张没有加上
- 原文：有一张图片已经不在这个对话里了，请重新选图
- 原文：这张图片的文件不在这台设备上
- 原文：图片还在处理，马上就好
- 英文：This device can't read {0}. Try a JPG or PNG.
- 出现在：点输入框左边的图片按钮选图、粘贴、拖放，或者发送时
- 原因：图片要先在你的设备上打开、缩小再发。苹果的 HEIC 照片在 Windows 和多数安卓浏览器里打不开；文件坏了也一样。说文件不在这台设备上，是对话同步或复制过来时图片没跟着来。
- 解决：把照片另存或导出成 JPG 再选；iPhone 可以在「设置 → 相机 → 格式」里选「兼容性最佳」，以后直接拍成 JPG。图片不在这台设备上的，再同步一次，或者重新选图。

<a id="err-image-too-large"></a>

## 上传的图片太大

- 原文：图片太大了（15 MB 以内）
- 原文：人设图太大（最多 15MB）
- 原文：场景图太大（最多 12MB）
- 原文：背景图太大（最多 12MB）
- 原文：头像太大（最多 1MB）
- 原文：技能图太大（最多 12MB）
- 英文：Image is too large (15 MB max)
- 英文：The reference image is too large (15MB max)
- 英文：The scene picture is too large (12 MB at most)
- 英文：The background picture is too large (12 MB at most)
- 英文：The picture is too large (1 MB at most)
- 英文：The skill picture is too large (12 MB at most)
- 出现在：换角色卡头像、设「我的头像」、上传人设图、场景图、主题背景图、技能图（游戏规则 → 技能特写）时
- 原因：图片文件超过了上限：角色卡头像和人设图 15 MB，「我的头像」裁好以后 1 MB，场景图、背景图和技能图 12 MB。
- 解决：用看图软件把图片缩小或另存为 JPG 再上传。

<a id="err-sprite-faces"></a>

## 表情和立绘不太像，或表情先不画

- 原文：这种画图方式不能照着立绘改，表情是按长相重新画的，可能和立绘不太一样。
- 原文：这种画图方式不能照着立绘改，动作是按长相重新画的，可能和立绘不太一样。
- 原文：这种画图方式不能照着立绘改，这一套是按长相重新画的，可能和立绘不太一样。
- 原文：选的画图方式不能照着立绘改表情（重画出来会像另一个人），表情先不画：可以换成能参考图片的画图方式，或者导入表情包。
- 英文：This image backend can't edit the sprite, so the expression was drawn anew from the looks and may not quite match the sprite.
- 英文：This image backend can't edit the sprite, so the pose was drawn anew from the looks and may differ a little from the sprite.
- 英文：This way of drawing can't edit the sprite: this outfit was drawn anew from the looks and may differ a little.
- 英文：The way of drawing picked can't edit expressions from the sprite (drawn anew they look like someone else), so expressions are left out: pick a way of drawing that takes a reference picture, or import an expression pack.
- 出现在：视觉小说模式画立绘和表情时；换装间里画衣服、表情和动作时
- 原因：选的画图方式不支持参考图片，只能按长相描述重画，所以画出来的表情、动作或衣服和立绘可能像两个人。
- 解决：换成能参考图片的画图方式（支持改图的 OpenAI 兼容接口、Gemini、带参考图的 NovelAI 等），或者自己导入表情包。

<a id="err-image-response"></a>

## 生图服务返回的东西不对

- 原文：响应太大
- 原文：跳转到了不支持的地址：{0}
- 英文：Response too large
- 英文：Redirected to an address that isn't supported: {0}
- 出现在：配图时
- 原因：生图服务返回的内容超过 64 MB，或者给的图片链接跳到了不是网页地址的地方。多见于不太规范的中转站。
- 解决：重试一次；经常出现就换一个生图服务或模型。

<a id="err-browser-tts"></a>

## 这个浏览器不能朗读

- 也叫：没声音、读不出来、浏览器音色
- 平台：安卓、手机浏览器、Windows、Mac
- 原文：这个浏览器不能朗读：换 Edge 或 Chrome 打开，或者在「配图与声音 → 朗读来源」里设一个本地语音桥接或云端服务
- 原文：这个浏览器不能朗读：设一个云端服务或本地语音桥接，或者换 Edge / Chrome 打开。
- 原文：这个浏览器不能朗读
- 原文：浏览器朗读出错：{0}
- 英文：This browser can't read aloud: open the app in Edge or Chrome, or set up a local voice bridge or a cloud service in "Pictures & sound → Voice sources"
- 英文：This browser can't read aloud: set up a cloud service or a local voice bridge, or open this in Edge / Chrome.
- 英文：This browser can't read aloud
- 英文：Browser speech error: {0}
- 出现在：点朗读、试听时
- 原因：选的是浏览器自带的音色，但这个浏览器（或安卓应用里的系统网页组件）没有朗读功能，或者朗读时出错。安卓版里一般没有浏览器音色。
- 解决：在 设置 → 配图与声音 的「朗读来源」里设一个云端服务（Fish Audio、MiniMax、MOSS、通义千问、Gemini 或供应商的朗读接口）；电脑上可以换 Edge 或 Chrome 打开。

<a id="err-tts-failed"></a>

## 朗读失败、试听失败

- 原文：朗读失败（{0}）
- 原文：试听失败（{0}）
- 原文：这段语音放不出来，朗读停了。可以重新合成再试
- 原文：（这个供应商可能没有 /audio/speech 朗读接口，或者模型名不对）
- 英文：Couldn't read aloud ({0})
- 英文：Preview failed ({0})
- 英文：This audio could not be played, so reading stopped. Synthesize it again to retry
- 英文：(this provider may not have an /audio/speech endpoint, or the model name is wrong)
- 出现在：点朗读、试听时
- 原因：朗读服务回了错误但没说原因（括号里是状态码），或者选的供应商没有朗读接口。大多数中转站和国内模型服务没有 /audio/speech，阿里云百炼（通义千问）也没有。
- 解决：换一个有朗读接口的供应商（比如 OpenAI 官方），或者改用 Fish Audio、MiniMax、MOSS、Gemini 朗读；通义千问的供应商改在「朗读来源 → 通义千问」里用。

<a id="err-qwen-voice"></a>

## 通义千问朗读报错

- 也叫：Qwen TTS、阿里云百炼、InvalidParameter、音色不属于这个模型
- 原文：（模型名不对，或者音色不属于这个模型：换了模型要换成它自己的音色，qwen-audio-3.1 的系统音色以 _v3.1 结尾）
- 原文：（「{0}」不是阿里云百炼的地址：要选用「通义千问」模板建的供应商）
- 原文：还没选通义千问朗读用的供应商：在「配图与声音 → 朗读来源」里选用「通义千问」模板建的那个
- 英文：(the model name is wrong, or the voice does not belong to this model: qwen-audio-3.1's system voices end in _v3.1)
- 英文：("{0}" is not an Alibaba Cloud Bailian address: pick the provider made from the "Qwen" template)
- 英文：No provider for Qwen speech yet: in Pictures & sound → Voice sources, pick the one made from the "Qwen" template
- 出现在：用通义千问的音色朗读、试听时
- 原因：百炼的每个模型只认自己的一组音色，3.0 的音色（比如 longanhuan_v3.6）配 3.1 的模型会被拒；或者选的供应商不是百炼的地址；或者还没选供应商。
- 解决：在 设置 → 配图与声音 → 朗读来源 → 通义千问 里，选「通义千问」模板建的供应商，音色写这个模型的音色列表里的 voice 参数（留空用 4 个系统音色）。

<a id="err-cloud-voice"></a>

## 云端朗读服务报错

- 也叫：Fish Audio、MiniMax、MOSS、HTTP 401、HTTP 402、额度不足
- 原文：{0} HTTP {1}：{2}{3}
- 原文：密钥无效或已过期
- 原文：额度不足
- 原文：没有权限
- 原文：模型或音色不存在
- 原文：请求参数或音色不匹配
- 原文：限流或额度不足
- 原文：服务暂时异常
- 英文：{0} HTTP {1}: {2}{3}
- 英文：Key invalid or expired
- 英文：Not enough quota
- 英文：Permission denied
- 英文：Model or voice not found
- 英文：Invalid request parameters or mismatched voice
- 英文：Rate limited or out of quota
- 英文：Service temporarily unavailable
- 出现在：朗读、试听、「从账户读取音色」时
- 原因：云端朗读服务返回了错误，比如「Fish Audio HTTP 401：密钥无效或已过期」。401 是密钥不对，402 是余额不够，404 是音色 ID 或模型不存在，429 是太频繁或额度用完，5xx 是服务那边的问题。
- 解决：按冒号后的说明处理：重新粘贴密钥、充值、检查音色 ID。密钥不要发到群里。

<a id="err-cloud-voice-unreachable"></a>

## 连不上云端朗读服务

- 平台：Windows、Mac、安卓
- 原文：连不上 {0}：等了 {1} 秒没有回应。{2}
- 原文：连不上 {0}：{1}
- 原文：检查网络，以及「设置 → 网络代理」里的代理是否在运行。
- 原文：现在没走代理：要开代理才能上这个网站的话，去「设置 → 网络代理」选「跟随系统代理」或填代理地址。
- 原文：手机应用不经过代理设置：这个网站在国内多半要开手机上的加速器才能连（全局模式，或把它加进代理规则；能按应用分流的，要把 CicaTavern 勾上），也可以改用国内能直连的 MiniMax 国内站或 MOSS。
- 英文：Can't connect to {0}: no response after {1} seconds. {2}
- 英文：Can't connect to {0}: {1}
- 英文：Check your network, and whether the proxy in "Settings → Network proxy" is running.
- 英文：No proxy is in use right now: if this site needs a proxy, go to "Settings → Network proxy" and choose "Use system proxy" or enter a proxy address.
- 英文：The phone app does not go through a proxy setting: in mainland China this site usually needs a VPN app on the phone (global mode, or with the site added to its proxy rules; one that routes per app needs CicaTavern ticked), or use MiniMax's China site or MOSS, which connect directly.
- 出现在：朗读、试听时
- 原因：Fish Audio、MiniMax 国际站、Gemini 等在国内通常要走代理，没开代理或代理没在运行就连不上。
- 解决：电脑版在 设置 → 连接 → 网络代理 里设好代理；安卓版开手机上的加速器；或者改用国内能直连的 MiniMax 国内站或 MOSS。

<a id="err-minimax"></a>

## MiniMax 朗读报错

- 原文：MiniMax 错误 {0}：{1}
- 原文：密钥不对，或者和站点（国内站 / 国际站）不一致
- 原文：参数不对：检查模型和音色 ID
- 原文：余额不足
- 原文：限流，稍后再试
- 英文：MiniMax error {0}: {1}
- 英文：Wrong key, or it doesn't match the site (China site / international site)
- 英文：Invalid parameters: check the model and voice ID
- 英文：Insufficient balance
- 英文：Rate limited. Try again later
- 出现在：用 MiniMax 朗读、试听时
- 原因：MiniMax 返回了错误码。1004 是密钥不对，或者国内站的密钥选了国际站（反过来也一样）；1008 是余额不足；2013 是模型或音色 ID 不对；1002、1039 是太频繁。
- 解决：在「朗读来源」的 MiniMax 里，站点选和密钥同一个（国内站 minimaxi.com，国际站 minimax.io），检查音色 ID，余额不足去 MiniMax 充值。

<a id="err-voice-format"></a>

## 朗读的密钥或音色 ID 格式不对

- 原文：密钥格式不对：只粘贴密钥本身，不要带空格或换行
- 原文：音色 ID「{0}」不对：每行写一个音色，ID 在前，后面可以空一格写名字
- 英文：Invalid key format: paste just the key, with no spaces or line breaks
- 英文：Invalid voice ID "{0}": write one voice per line, ID first, optionally followed by a space and a name
- 出现在：朗读来源里保存密钥、音色列表时
- 原因：密钥里夹了空格或换行；音色列表的某一行开头不是音色 ID。
- 解决：只粘贴密钥本身。音色每行一个，ID 在前，比如「male-qn-qingse 青涩青年」。Fish Audio 可以直接粘贴音色页面的链接。

<a id="err-voice-bridge"></a>

## 本地语音桥接连不上

- 也叫：借电脑朗读、桥接地址
- 原文：连不上 {0}：电脑上的酒馆开着吗？手机和电脑在同一个 Wi-Fi 吗？
- 原文：访问口令不对：把电脑上酒馆「设置 → 手机访问」里的链接整条粘贴过来
- 原文：电脑上的酒馆不让访问：把它「手机访问」里的链接整条粘贴到「桥接地址」（链接里带着口令）
- 原文：{0}连不上：{1}
- 原文：本地语音桥接（{0}）没开
- 原文：连不上
- 英文：Can't connect to {0}: is CicaTavern running on your computer? Are your phone and computer on the same Wi-Fi?
- 英文：Invalid access code: paste the whole link from "Settings → Phone access" in CicaTavern on your computer
- 英文：CicaTavern on your computer refused access: paste the whole link from its "Phone access" into "Bridge URL" (the link carries the access code)
- 英文：{0} can't be reached: {1}
- 英文：The local voice bridge ({0}) isn't running
- 英文：Can't connect
- 出现在：设置 → 配图与声音 的「朗读来源」→ 本地语音桥接（标题旁显示「连不上」）
- 原因：「桥接地址」填的服务没开，或者借另一台电脑上的酒馆朗读时，那台电脑没开、不在同一个 Wi-Fi，或者链接里的口令不对。提示里说的「局域网访问」就是现在的「手机访问」。
- 解决：借电脑朗读：在电脑上打开 设置 → 连接 → 手机访问，把显示的链接整条（带 # 后面的口令）复制，粘贴到手机上的「桥接地址」；确认电脑开着酒馆、两边在同一个 Wi-Fi。用不上这个功能的话，把「桥接地址」清空。

<a id="err-dictation-browser"></a>

## 浏览器语音识别出错

- 也叫：语音输入、麦克风、说话转文字
- 原文：连不上浏览器的语音识别服务（Chrome 用 Google 的，Edge 用微软的）：检查网络，或者在「语音输入」里改用别的方式
- 原文：浏览器的语音识别不支持这个语言：在「语音输入」里换一个
- 原文：浏览器的语音识别出错了：{0}
- 英文：Couldn't reach the browser's speech recognition service (Chrome uses Google's, Edge uses Microsoft's): check the network, or pick another way under Voice input
- 英文：The browser's speech recognition doesn't support this language: pick another under Voice input
- 英文：The browser's speech recognition failed: {0}
- 出现在：点输入框旁的麦克风说话时
- 原因：选的是浏览器自带的语音识别，它要把录音发给 Google（Chrome）或微软（Edge）。在国内 Chrome 的识别服务通常连不上。
- 解决：在 设置 → 配图与声音 → 语音输入 里改用供应商的转写接口或本地 whisper 服务；或者电脑上换 Edge。

<a id="err-dictation-https"></a>

## 网页不能用麦克风（要 https）

- 平台：手机浏览器
- 原文：这个地址的网页不能直接用麦克风（要 https 或本机地址），改用手机的录音机：录完点确定
- 原文：这个地址的网页不能用麦克风（要 https 或本机地址），试不了；输入框旁的麦克风会改用手机的录音机
- 英文：A page at this address can't use the microphone itself (that needs https or this machine's own address), so the phone's recorder is used: confirm when you've recorded
- 英文：A page at this address can't use the microphone (that needs https or this machine's own address), so this test can't run; the microphone beside the input box uses the phone's recorder instead
- 出现在：手机浏览器通过「手机访问」打开时点麦克风
- 原因：浏览器只让 https 网页或本机地址用麦克风，手机访问电脑用的是 http 局域网地址。
- 解决：照提示用手机自带的录音机录一段，录完点确定，会自动转成文字。这不是故障。

<a id="err-dictation-transcribe"></a>

## 语音转写失败

- 原文：转写失败（{0}）
- 原文：录音太大了：一次最多 25 MB
- 原文：（这个供应商可能没有 /audio/transcriptions 语音转写接口，或者模型名 {0} 不对）
- 原文：本地转写服务出错：{0}
- 原文：连不上本地转写服务 {0}：确认它开着、地址和端口没写错（{1}）
- 原文：本地转写服务没有 {0} 这个接口：OpenAI 兼容的服务填到 /v1，whisper.cpp 填到 /inference
- 英文：Transcription failed ({0})
- 英文：The recording is too large: 25 MB at most
- 英文：(this provider may have no /audio/transcriptions endpoint, or the model name {0} is wrong)
- 英文：The local transcription server failed: {0}
- 英文：Couldn't reach the local transcription server {0}: check that it is running and the address and port are right ({1})
- 英文：The local transcription server has no {0}: give an OpenAI-compatible server's address up to /v1, whisper.cpp's up to /inference
- 出现在：语音输入、语音输入设置里的测试
- 原因：转写服务出错：选的供应商没有语音转写接口（很多中转站和国内模型服务没有），模型名不对，本地 whisper 服务没开或地址不对，或者一次录得太长。
- 解决：换一个有转写接口的供应商（OpenAI 的 whisper-1、硅基流动等），或者检查本地服务的地址；录音分几段说。

<a id="err-lan-token"></a>

## 手机打开链接要口令

- 平台：手机浏览器
- 原文：口令不对
- 英文：Wrong access code
- 出现在：手机浏览器打开电脑上酒馆的链接时
- 原因：链接没带口令或口令不对。手机访问的链接 # 后面带着口令，复制时少了一截，或者手动输入的地址没有口令，就会要你填。
- 解决：在电脑上打开 设置 → 连接 → 手机访问，把链接整条复制到手机上打开，或者整条粘贴到口令框里。不要把这个链接发到群里：拿到链接的人能用你的模型额度。

<a id="err-lan-unreachable"></a>

## 手机打不开电脑上的链接

- 也叫：手机访问打不开、局域网打不开、一直转圈
- 平台：手机浏览器
- 原文：无法访问此网站
- 英文：This site can’t be reached
- 出现在：手机浏览器打开「手机访问」的链接时
- 原因：手机连不到电脑：「谁可以打开」还是「仅这台电脑」或改完没重启服务；两边不在同一个 Wi-Fi；最常见的是 Windows 把这个 Wi-Fi 标成了「公用网络」，或者防火墙拦了 Node.js。
- 解决：按下面几步排查。

1. 电脑上 设置 → 连接 → 手机访问，「谁可以打开」选「同一 WiFi 或 Tailscale」，然后关掉所有窗口等一分钟，再从桌面图标打开。
2. 手机和电脑连同一个 Wi-Fi（访客网络通常互相隔离）。
3. Windows：把这个 Wi-Fi 改成「专用网络」，在防火墙里允许 Node.js 入站；Mac：系统设置 › 网络 › 防火墙 里允许 CicaTavern 传入连接。
4. 出门在外用 Tailscale，不要把端口映射到公网。安卓版应用自己就能玩，不需要这个。

<a id="err-lan-copy"></a>

## 复制手机链接失败

- 原文：复制失败，请长按链接选择
- 英文：Couldn't copy. Long-press the link to select it
- 出现在：设置 → 连接 → 手机访问 里点「复制」
- 原因：浏览器不让这个页面写剪贴板。
- 解决：长按或用鼠标选中链接文字，手动复制。

<a id="err-message-copy"></a>

## 复制消息失败

- 原文：复制失败，请长按文字选择
- 英文：Couldn't copy. Long-press the text to select it
- 出现在：聊天页消息下方点「复制」，或「复制…」里的任何一项
- 原因：浏览器不让这个页面写剪贴板（手机浏览器通过局域网打开电脑上的酒馆时偶尔会这样）。2.8.1 及以前，iPhone、iPad 上「复制…」的每一项都会这样，之后的版本已修好。
- 解决：先更新到最新版；还不行就长按消息文字手动选取复制，选取时名字、按钮和输入框不会被选进去。

<a id="err-update-github"></a>

## 检查更新连不上 GitHub

- 也叫：检查更新失败、更新连不上、GitHub 超时
- 平台：Windows、安卓
- 原文：连不上 GitHub（{0}）。在国内通常要在 设置 → 连接 → 网络代理 里设代理。
- 原文：连 GitHub 超时。在国内通常要在 设置 → 连接 → 网络代理 里设代理。
- 原文：网络超时
- 原文：{0}；国内镜像也没读到（{1}）
- 原文：上次检查没成功：{0}
- 英文：Can't reach GitHub ({0}). In mainland China you usually need a proxy: Settings → Network proxy.
- 英文：GitHub timed out. In mainland China you usually need a proxy: Settings → Network proxy.
- 英文：Network timeout
- 英文：{0}; the mirror in China couldn't be read either ({1})
- 英文：Last check failed: {0}
- 出现在：设置 → 更多 → 更新、打开时的自动检查
- 原因：国内网络常常连不上 GitHub。GitHub 几秒内没回应时会自动改问国内镜像 cnb.cool，两边都读不到才报错。
- 解决：过一会儿再点「检查更新」；电脑版可以在 设置 → 连接 → 网络代理 里设代理（安卓版没有这个设置，提示里说的代理要开手机上的加速器）；也可以到发布页（GitHub Releases 或 cnb.cool）手动下载新版本。

<a id="err-update-github-refused"></a>

## GitHub 拒绝了检查更新

- 也叫：403、查询次数用完、rate limit
- 原文：GitHub 拒绝了这次查询（{0}）
- 原文：GitHub 的查询次数用完了：没登录时每个网络地址每小时只能查 60 次，手机网络、公司或学校的网络常常很多人共用一个地址。大约 {0} 分钟后恢复
- 原文：{0}。备用的 latest.json 也没读到（{1}），过一会儿再试，或者打开发布页看看
- 原文：超时
- 原文：回复太长
- 英文：GitHub refused this check ({0})
- 英文：GitHub's query limit is used up: without signing in, each network address gets 60 checks an hour, and phone networks, offices and schools often put many people behind one address. It resets in about {0} min
- 英文：{0}. The backup latest.json couldn't be read either ({1}); try again in a while, or open the release page
- 英文：timed out
- 英文：The reply is too long
- 出现在：设置 → 更多 → 更新 里检查更新
- 原因：GitHub 限制了查询次数（同一个网络地址每小时 60 次，共用网络很容易用完），备用的版本文件也没读到（括号里是原因，「超时」就是没等到回应）。
- 解决：等提示的时间过去再查；或者直接打开发布页看有没有新版本。

<a id="err-content-update"></a>

## 小修复没有生效

- 也叫：补丁已过期、配图无法显示、启动回退
- 原文：待用补丁已过期，请重新检查
- 英文：Pending patch expired. Check again.
- 原文：说明配图无法显示，下次启动会恢复原来的补丁。
- 英文：The preview failed to load. The previous patch will be restored on restart.
- 出现在：设置 → 更多 → 更新 → 小修复（只在已配置小修复的版本中出现）
- 原因：准备启用的补丁需要重新确认有效期，或者启动时无法显示补丁里的说明配图。
- 解决：过期时先核对设备日期和时间，再点「检查并下载小修复」。配图无法显示时，保存正在编辑的内容，完整退出后重新打开应用。要暂停使用补丁，打开「记录和来源」里的「使用原版启动」。切换补丁不会回退聊天记录。

<a id="err-update-location"></a>

## 更新位置选不了或写不进去

- 平台：Windows
- 原文：无法打开文件夹选择窗口，请重试
- 原文：无法写入，请检查文件夹权限或更换更新位置。
- 原文：空间不足，请清理空间或更换更新位置。
- 原文：请选择程序目录和数据目录以外的文件夹
- 原文：更新位置已变，请重新选择文件夹
- 原文：请先完成当前的更新操作
- 英文：Could not open the folder picker. Try again.
- 英文：Cannot write here. Check folder permissions or change the update location.
- 英文：Not enough disk space. Free up space or change the update location.
- 英文：Choose a folder outside the application and data folders.
- 英文：The update location has changed. Choose a folder again.
- 英文：Finish the current update operation first.
- 出现在：设置 → 更多 → 更新 →「更换更新位置」或「下载更新」
- 原因：更新需要在目标位置下载和解压新版。目录只读、磁盘已满、选在旧程序或数据目录里面，或选好后位置发生变化，都会阻止更新。不会自动换到其他盘。
- 解决：先结束正在进行的选择或下载，再点「更换更新位置」。选择能新建文件夹且空间充足的上级目录，核对路径后点下载。如果选择窗口一直打不开，可以手动将 Windows 发布包解压到新文件夹运行。

<a id="err-update-download"></a>

## 下载更新失败

- 平台：Windows
- 原文：下载失败：{0} 回复 {1}
- 原文：连不上国内镜像（{0}）
- 原文：下载中断了
- 原文：下载不完整（{0} / {1} 字节），再试一次
- 原文：SHA-256 对不上，已丢弃下载的文件。应为 {0}，实际 {1}
- 英文：Download failed: {0} answered {1}
- 英文：Can't reach the mirror in China ({0})
- 英文：The download was interrupted
- 英文：The download is incomplete ({0} / {1} bytes). Try again
- 英文：The SHA-256 doesn't match, so the download was discarded. Expected {0}, got {1}
- 出现在：设置 → 更多 → 更新 →「下载更新」
- 原因：下载途中断网、被代理掐断，或者下载来源（GitHub 或国内镜像）出错；下载的文件和发布页公布的校验值对不上时，为了安全直接丢弃。
- 解决：点「重新下载」，或者换个下载来源（「改从 GitHub 下载」「从国内镜像下载」）；都不行就到发布页手动下载，解压到新文件夹运行。数据不在程序文件夹里，不受影响。

<a id="err-update-sha"></a>

## 这个版本不能自动更新

- 原文：发布页上写的 SHA-256 和 GitHub 算的对不上，不能自动更新。到发布页确认后手动下载。
- 原文：这个版本没有公布 SHA-256，不能自动更新。到发布页手动下载。
- 原文：应用内更新只支持 Windows 发布包
- 原文：这份 CicaTavern 不是从发布包运行的（比如从源码运行），用 git pull 或到发布页下载更新
- 英文：The SHA-256 on the Releases page doesn't match the one GitHub computed, so the app won't update itself. Check the Releases page and download it by hand.
- 英文：This version has no published SHA-256, so the app won't update itself. Download it by hand from the Releases page.
- 英文：In-app updates only work for the Windows release package
- 英文：This CicaTavern isn't running from a release package (from source, for example). Update with git pull, or download the update from the Releases page
- 出现在：设置 → 更多 → 更新
- 原因：应用内更新要核对发布页公布的 SHA-256，核对不了就不自动装；从源码运行的、或者不是 Windows 发布包的，不在应用里装更新。
- 解决：到发布页手动下载新版本。Windows：解压到新文件夹，双击里面的 CicaTavern.exe，再在 设置 → 更多 →「桌面快捷方式」重新放一个图标；数据不在程序文件夹里，不受影响。从源码运行的用 git pull。

<a id="err-update-mac"></a>

## Mac 版在应用里更新不了

- 也叫：Mac 更新失败、Mac 不能更新、dmg 更新
- 平台：Mac
- 原文：这个版本没有这台 Mac 能在应用里安装的更新包，到发布页下载 dmg
- 原文：这份 CicaTavern 不是从 CicaTavern.app 运行的（比如从源码运行），用 git pull 或到发布页下载更新
- 原文：更新包里缺文件，或者不是 Mac 发布版
- 原文：新版本的 node 运行不了（{0}）
- 原文：这是 CicaTavern.app 自带的版本，要删就把 CicaTavern 从「应用程序」移到废纸篓
- 原文：应用内更新只支持 Mac 上的 CicaTavern
- 英文：This version has no update package this Mac can install in the app: download the dmg from the release page
- 英文：This CicaTavern isn't running from CicaTavern.app (from source, for example): use git pull, or download the update from the release page
- 英文：The update package is missing files, or isn't the Mac release
- 英文：The new version's node doesn't run ({0})
- 英文：This is the version inside CicaTavern.app: to delete it, move CicaTavern from Applications to the Trash
- 英文：In-app updates only work for CicaTavern on a Mac
- 出现在：设置 → 更多 → 更新
- 原因：发布页上没有给这台 Mac（这种芯片）的更新包，或者下载的包不完整、里面的 Node 在这台 Mac 上跑不起来；从源码运行的不在应用里更新。最后一条是在清理旧版本时想删 App 自带的那个版本：它在 CicaTavern.app 里面，不能从应用里删。
- 解决：到发布页下载对应芯片的 dmg（Apple 芯片用 mac-arm64，Intel 用 mac-x64），先在设置里「退出应用并停止后台服务」并关掉窗口，再把 CicaTavern 拖进「应用程序」替换旧的。数据在 ~/.cicatavern，不受影响。

<a id="err-mac-launch"></a>

## Mac 版打不开或连不上服务

- 也叫：Mac 打不开、Mac 闪退、Mac 白屏、Mac 启动失败
- 平台：Mac
- 原文：CicaTavern 没能启动
- 原文：连不上 CicaTavern 的服务
- 原文：运行不了内置的 Node：
- 原文：内置的 Node 被系统终止了（信号 {0}）。
- 原文：没能移到「应用程序」
- 原文：下载没成功：
- 英文：CicaTavern did not start
- 英文：Can't reach the CicaTavern server
- 英文：Could not run the bundled Node:
- 英文：The bundled Node was stopped by the system (signal {0}).
- 英文：Could not move it to Applications
- 英文：The download failed:
- 出现在：打开 CicaTavern.app、窗口里、保存文件时
- 原因：「没能启动」时下面附着后台服务的输出，常见的是端口 8790 被占用（已经开着一个，或者别的程序在用）、App 不完整。「连不上服务」是后台服务退出了。「没能移到应用程序」多是权限或旧版本还开着。「下载没成功」是保存文件时出错。
- 解决：

1. 「CicaTavern 没能启动」：看提示里的输出，点「重试」；还不行，退出后重新从发布页下载 dmg 安装。
2. 「连不上 CicaTavern 的服务」：按 ⌘R 重新启动服务。
3. 「没能移到「应用程序」」：自己把 CicaTavern 拖进「应用程序」文件夹，再从那里打开。
4. 都不行时，把提示里的文字（不含 API Key）连同版本号发到群里或 GitHub Issue。

<a id="err-update-restart"></a>

## 重启更新没成功

- 平台：Windows
- 原文：正在安装或卸载附加包，等它做完再重启
- 原文：重启没能开始：{0}
- 原文：缺少 bin/update-apply.mjs
- 原文：更新没成功：{0}
- 原文：服务没有回应：从桌面图标重新打开 CicaTavern
- 英文：An add-on is being installed or removed. Restart once it's done
- 英文：Couldn't start the restart: {0}
- 英文：bin/update-apply.mjs is missing
- 英文：Update failed: {0}
- 英文：The service isn't responding: reopen CicaTavern from its desktop icon
- 出现在：点「重启并更新」「回到上一版」之后
- 原因：切换版本的程序没能启动（程序文件夹不完整，常见于被杀毒软件删了文件），或者新版本没能启动。新版本起不来时会自动回到原来的版本。
- 解决：说正在安装或卸载附加包的，等它做完再点一次。别的情况，从桌面图标重新打开 CicaTavern 看现在是哪个版本；还不行就到发布页手动下载新版本解压运行。

<a id="err-update-android"></a>

## 安卓更新下载没成功

- 平台：安卓
- 原文：下载没成功：{0}。检查网络后再试，或者换个下载来源（国内网络常常连不上 GitHub），也可以到发布页手动下载。
- 原文：还没允许 CicaTavern「安装未知应用」，所以没装上。再点一次「下载并安装」，在打开的设置里打开开关后返回。
- 英文：The download failed: {0}. Check the network and try again, or try the other source (GitHub is often unreachable from mainland China), or download it from the release page.
- 英文：CicaTavern isn't allowed to install unknown apps yet, so nothing was installed. Tap Download and install again, turn the switch on in the settings that open, then come back.
- 出现在：安卓版 设置 → 更多 → 更新
- 原因：下载安装包时网络断了或连不上 GitHub；或者第一次更新时还没允许 CicaTavern 安装应用。
- 解决：换个下载来源再试；第一次更新时在弹出的系统设置里打开「安装未知应用」开关再返回。也可以用浏览器到发布页下载 APK 覆盖安装，数据都保留。

<a id="err-update-phone-browser"></a>

## 手机上不能替电脑更新

- 平台：手机浏览器
- 原文：在电脑上打开 CicaTavern 更新：手机上不能替电脑装新版本。
- 英文：Open CicaTavern on the computer to update: a phone can't install a new version for the computer.
- 出现在：用手机浏览器访问电脑上的酒馆，打开 设置 → 更多 → 更新
- 原因：更新要在运行酒馆的那台电脑上做。
- 解决：在电脑上打开 CicaTavern，设置 → 更多 → 更新。

<a id="err-restart-needed"></a>

## 要重启后台服务后才能用

- 也叫：更新后功能用不了
- 原文：错误日志要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。
- 原文：使用指南要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。
- 原文：屏蔽词要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。
- 原文：你的角色和文风要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。
- 原文：语音输入要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。
- 原文：性能记录要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。
- 原文：要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。
- 原文：隐藏楼层窗口要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。现在可以先在输入框里打 /hideold 10。
- 英文：The error log works once the background server restarts: close every window, wait a minute, then open it from the desktop icon.
- 英文：Blocked words work once the background server restarts: close every window, wait a minute, then open it from the desktop icon.
- 英文：Personas and styles work after the background service restarts: close every window, wait a minute, then open it from the desktop icon again.
- 英文：Voice input works once the background server restarts: close every window, wait a minute, then open it from the desktop icon.
- 英文：The performance log needs the background service restarted: close all windows, wait a minute, then open the app from its desktop icon again.
- 英文：This works once the background server restarts: close every window, wait a minute, then open it from the desktop icon.
- 英文：The Hide messages window needs the background service restarted: close every window, wait a minute, then open it from the desktop icon. For now you can type /hideold 10 in the input box.
- 出现在：手动更新之后打开新功能时
- 原因：页面已经是新版本，后台还在跑旧版本的服务。
- 解决：关掉所有 CicaTavern 窗口（包括手机上打开的），等一分钟让服务退出，再从桌面图标打开；或者在 设置 → 更多 →「退出应用并停止后台服务」后重新打开。

<a id="err-boot-modules"></a>

## 看得到界面但角色卡空白，设置也打不开

- 也叫：重启后台、启动失败、模块加载失败、Failed to fetch dynamically imported module、HTTP 404
- 原文：页面没能启动
- 原文：后台仍在运行旧代码
- 原文：后台文件有更新，后台还在运行旧代码。
- 原文：请重新加载。还是不行的话，把应用完全关掉再打开。
- 原文：无法核对后台版本。若刚更新过程序，请先在电脑上停止旧后台，再重新打开。
- 原文：无法确认重启结果，请重新加载或从桌面重新打开。
- 原文：新后台未通过启动检查，原服务仍在运行。请检查代码或启动日志。
- 原文：后台正在处理任务。请等任务完成后再试。
- 原文：后台已更换，请重新加载页面。
- 原文：此端口运行的是另一份安装。请先从原窗口退出后台，或换一个端口。
- 英文：The page could not start
- 出现在：刚打开或刷新页面时
- 原因：首页已经送达，但启动脚本或它依赖的文件没能加载。提示中的 app.js 是入口，真正缺少的可能是下面列出的另一个文件。更新文件后，电脑上的旧后台也可能还在运行。
- 解决：先检查连接，再点「重新加载」。若刚更新过程序，请保存其他窗口的内容，等生成、导入、备份和同步结束后重启后台。打开手机访问或入站同步时，关窗口不会退出后台。

1. 电脑上如果还能打开设置，用「设置 → 更多 → 退出应用并停止后台服务」，再从桌面打开。
2. 若提示中有「重启后台」，可以不进设置，点击后再确认。重启会短暂断开所有设备，等新后台启动后此页会自动重新加载。提示忙碌就稍后再试。不要重复点击。
3. 若提示新后台没有通过启动检查，请保留原服务，检查启动日志。若同一文件始终返回 404，记录文件名和 HTTP 状态，检查安装是否完整；不要删除角色卡、聊天或设置。
4. 页面顶部只出现一条「后台文件有更新，后台还在运行旧代码。」时，页面照常可用：方便时点「重启后台」，或点「先不管」收起。只有从桌面图标打开时刚好发现后台过期，才会先停在整页提示上，点「继续打开」照常进入。
5. 安卓和 iPhone 应用自带后台，没有电脑上的后台可重启：先点「重新加载」，还不行就把应用完全关掉再打开。

<a id="err-page-cannot-start"></a>

## 旧手机打开后点哪里都没反应，或提示页面没能启动

- 也叫：打开没反应、点不动、点击无响应、白屏、荣耀、华为、旧手机、老手机、WebView 太旧、页面没能启动
- 原文：页面没能启动：{0}
- 英文：The page could not start. On Android, update Android System WebView (Chrome 80 or later) and open the app again.
- 出现在：安卓应用或手机浏览器打开 CicaTavern 时
- 原因：手机系统自带的网页内核（WebView）太旧。国产手机，尤其没有谷歌服务的华为、荣耀，WebView 常年不更新；2.5.0 及以前在 Chrome 89 以下的内核上读不懂页面的脚本，页面出来了但什么都不响应。
- 解决：更新到 2.6.0 以后，Chrome 80 以上的内核都能打开。如果明确提示更新 WebView：

1. 在应用商店搜「Android System WebView」更新（华为、荣耀在「应用市场」搜 WebView）。
2. 更新后把 CicaTavern 从后台划掉，重新打开。
3. 还是不行，请记录手机系统版本和页面报错。若显示缺少某个文件，见「看得到界面但角色卡空白，设置也打不开」。

<a id="err-start-wait"></a>

## 打开后只有输入框，角色卡和对话都不出来

- 也叫：启动卡住、空白、黑屏、只有输入框、一直不出来、切回来就卡住
- 原文：还在读取角色卡和对话，比平时久
- 原文：再等一会儿，或者重新载入。对话和设置都不会丢。
- 英文：Still reading your cards and chats, longer than usual
- 英文：Wait a little longer, or reload. Your chats and settings are safe.
- 出现在：刚打开应用，或者打开到一半切去别的应用再回来时，手机上更容易遇到
- 原因：启动时要读的内容有一份没有回音，多半是手机把应用暂停了一会儿。4.0.1 及以前页面会一直空等，什么也不说。
- 解决：4.1.0 起会自己再读几次，iPhone 和 iPad 上切回来还没动静会自动重新载入。等了 25 秒左右还不行就显示上面的提示，点「重新载入」。更早的版本，从后台划掉应用再打开，对话和设置都不会丢。

<a id="err-page-incomplete"></a>

## 页面没有加载完整（iPhone、iPad）

- 也叫：切回来打不开、页面加载不完整、只有一行字、要划掉后台、反复重新载入
- 原文：页面没有加载完整。从后台划掉 CicaTavern 再打开，对话和设置都不会丢。
- 出现在：iPhone、iPad 上切到别的应用一会儿再回来时
- 平台：iPhone、iPad
- 原因：页面被系统收走后重新载入，连着几次都没载入完。4.0.1 及以前，手机忙、脚本读得慢一点也会被当成没载入完，更容易出现；4.1.0 起只要还在读就会等。
- 解决：从后台划掉应用再打开，对话和设置都不会丢。更新到 4.1.0。还是常出现，请把「设置 → 更多 → 错误日志」里的「页面载入记录」发来。

<a id="err-chat-froze"></a>

## 打开对话时整个页面没反应

- 也叫：卡死、点什么都没反应、界面不动、打开就卡住、重启也没用
- 原文：之前打开「{0}」时页面没有反应，正在检查原因…
- 原文：正则「{0}」在这段对话上跑不完，卡住了页面，这台设备上显示时先跳过它。可以在 设置 → 写作 → 正则 里关掉或修改。
- 原文：之前打开「{0}」时页面没有反应，可能是这张卡的界面脚本卡住了。这次没有自动打开它，其他卡和对话照常能用。
- 英文：The page stopped responding when "{0}" was opened before. Checking why…
- 英文：The regex "{0}" never finishes on this chat and froze the page, so this device skips it when showing the chat. You can turn it off or change it in Settings → Writing → Regex.
- 英文：The page stopped responding when "{0}" was opened before; a script in the card's interface may be stuck. It wasn't opened this time. Your other cards and chats work as usual.
- 原文：打开「{0}」后页面接连崩溃，可能是这张卡的界面太占内存。这次没有自动打开它，其他卡和对话照常能用。
- 英文：The page crashed again and again after "{0}" was opened; the card's interface may use too much memory. It wasn't opened this time. Your other cards and chats work as usual.
- 出现在：上次打开某段对话时页面卡死、被强行关掉之后，再次打开应用时
- 原因：角色卡或预设的显示正则在这段对话的文字上一直算不完，或者角色卡界面里的脚本陷入死循环。页面在这时停住，点什么都没反应；而应用每次启动都会打开最近的对话，所以重启后还是卡住。手机和平板上更容易遇到：应用里的网页视图让卡片界面和页面共用一个线程。
- 解决：更新到最新版再打开应用，卡住的那段对话不会再自动打开，应用会自己找原因，见下面。iPhone、iPad 和 Mac 上，4.0.1 及以前有些卡的显示正则算得特别慢（开头是 `(?<=` 的那种），4.1.0 起不慢了；还没更新的，在「设置 → 写作 → 正则」里先关掉它们。

卡住的那段对话下次启动时不会自动打开，应用会先在后台逐条试这段对话的显示正则：

1. 找到跑不完的正则：这台设备显示时跳过它，然后照常打开对话。之后可以在「设置 → 写作 → 正则」里关掉或修改它，改过的正则会重新启用。
2. 正则都没问题：多半是卡片界面的脚本卡住了。这段对话先不打开，其他卡和对话照常能用。想再试就点「仍然打开」，也可以在对话列表里点它；不想要了再导出或删掉。
3. 卡住和找到的正则都记在「设置 → 更多 → 错误日志」里，反馈问题时附上日志和卡，方便查原因。

<a id="err-error-log-copy"></a>

## 错误日志复制不了

- 在哪：设置 → 更多 → 错误日志
- 原文：没能复制：在上面的框里全选后手动复制
- 英文：Couldn't copy: select everything in the box above and copy it by hand
- 出现在：错误日志里点「复制」
- 原因：浏览器不让这个页面写剪贴板。
- 解决：在日志框里全选（Ctrl+A）后手动复制，或者点「保存为文件」把文件发出去。日志里的密钥、令牌和电脑用户名已经去掉，发之前可以先看一遍。

<a id="err-android-save"></a>

## 安卓上保存失败

- 平台：安卓
- 原文：保存失败
- 英文：Couldn't save
- 出现在：安卓版导出角色卡、存档、错误日志等文件时
- 原因：应用没能把文件写进手机的「下载」文件夹（存储空间满了，或者系统不让写）。
- 解决：清出一些空间再试；错误日志可以改用「复制」。

<a id="err-font-missing"></a>

## 找不到填的字体

- 原文：这台设备上找不到「{0}」，正文用宋体显示。
- 英文：“{0}” isn't on this device: the story shows in Serif.
- 出现在：主题里填本机字体时
- 原因：这台设备上没装这个字体，或者名字和系统里显示的不一样。手机上一般没有电脑装的字体。
- 解决：照系统字体列表里的名字填（比如「霞鹜文楷」），或者先安装这个字体。

<a id="err-file-too-long"></a>

## 文件太长只读入了一部分

- 原文：文件太长，只读入了前 {0} 个字，保存后生效
- 英文：The file is too long; only its first {0} characters were read. Takes effect when you save
- 出现在：设置 → 配图与声音 的「画面提示词」里「从文件读入」
- 原因：读入的生图规则文件超过了这一栏的长度上限，后面的部分没读进来。
- 解决：把文件里用不上的部分删掉再读入，或者读入后手动精简。

<a id="err-card-pack-too-large"></a>

## 带图片的角色卡压缩包太大

- 原文：选的内容太大了（超过 500MB），去掉几项再导出
- 原文：文件太大（最多 500MB）
- 英文：Too much picked (over 500MB): untick a few and export again
- 英文：The file is too large (500MB at most)
- 出现在：导出角色卡 →「带上图片和设置…」点导出时；「导入角色卡」选了一个 zip 时
- 原因：一张卡连图片一起的压缩包最多 500MB。导出时勾选的图片加起来超过了，或者导入的 zip 超过了。
- 解决：导出时去掉几项（场景图和立绘最占地方）再导出；导入的 zip 太大时，请对方少勾几项重新导出。

<a id="err-card-file"></a>

## 卡的附带文件加不上或装不了

- 原文：附带文件的名字不能用：{0}
- 原文：附带文件「{0}」太大：每个最多 {1} MB
- 原文：附带文件合计太大：一张卡最多 {0} MB
- 原文：附带文件太多：最多 {0} 个
- 原文：附带文件「{0}」读不出来，包可能坏了
- 原文：这个卡包写着带附带文件，清单里却没有写清是哪些。别人给的包，请告诉作者；自己做的，在清单的 files 里写上「名字: 文件名」，或者从 parts 里去掉 files
- 原文：包里没有附带文件「{0}」（files/{1}）
- 原文：太大了，每个最多 {0}
- 英文：This name can't be used for an attached file: {0}
- 英文：The attached file “{0}” is too big: at most {1} MB each
- 英文：The attached files are too big together: at most {0} MB for a card
- 英文：Too many attached files: at most {0}
- 英文：The attached file “{0}” can't be read. The pack may be damaged.
- 英文：This card pack says it has attached files, but its manifest doesn't say which. If someone gave it to you, tell its author; if it's yours, list them under files as “name: file name”, or take files out of parts
- 英文：The pack is missing its attached file “{0}” (files/{1})
- 英文：Too big: at most {0} each
- 出现在：左栏 → 卡片「⋯」→ 卡的文件… 里添加或改名时；导入带附带文件的卡包时
- 原因：附带文件（模型、动作、声音这类）每个最多 64 MB，一张卡最多 200 个、合计 256 MB。名字最多 80 个字，不能有 \ : * ? " < > | 这些符号，也不能以空格开头或结尾。导入时缺了文件或文件坏了，整个包都不装，原有的卡不变。
- 解决：自己做的卡，把模型的贴图缩小或减面、声音转成 MP3 再加，用不上的先删掉，名字里的符号去掉。别人给的卡包报错，重新下载一次；还是不行就把这句话发给作者，请对方重新打包。

<a id="err-card-file-workshop"></a>

## 附带文件不能投到工坊

- 原文：附带文件暂时不能投到工坊：去掉这一项再发，或者把文件包直接发给对方
- 原文：这张卡的附带文件（模型、声音等）还不能投到工坊，这次不会带上。
- 英文：Attached files can't go to the workshop yet: leave them out, or send the pack to people directly
- 英文：This card's attached files (models, sounds and so on) can't go to the workshop yet and won't be included.
- 出现在：把带附带文件的卡发布到创意工坊时
- 原因：工坊现在不收附带文件，审核时还看不了里面的内容。卡本身和图片照常能投。
- 解决：卡离了这些文件就玩不了的话，先别投工坊，用「导出角色卡 → 带上图片和设置…」勾上「附带文件」，把压缩包直接发给别人。

<a id="err-zip-unreadable"></a>

## 压缩包读不出来

- 原文：这个 zip 读不出来（分卷、zip64 和加密的 zip 不支持；7z、rar 先解压，再选里面的卡）
- 英文：This zip can't be read (split, zip64 and encrypted zips aren't supported; unpack a 7z or rar first and pick the card inside)
- 出现在：「导入角色卡」选了一个 .zip 或 .charx 时
- 原因：文件不是 zip（7z、rar 改了扩展名的也算），或者是分卷压缩、zip64、加了密码的 zip，本应用读不了。
- 解决：先用解压软件解开，再选里面的角色卡、世界书这些文件导入；要带图的话，把解出来的文件夹重新压成普通的 zip（不加密码、不分卷）再导入。

<a id="err-cg-too-large"></a>

## CG 图太大或格式不对

- 原文：CG 太大（最多 12MB）
- 原文：CG 要是 PNG、JPG 或 WebP
- 原文：CG 视频太大（最多 100MB）
- 原文：视频太大（最多 100MB），先压一下再加
- 英文：The CG is too large (12 MB at most)
- 英文：A CG must be a PNG, JPG or WebP
- 英文：The CG video is too big (100 MB at most)
- 英文：The video is too big (100 MB at most): compress it first
- 出现在：视觉小说 → 右上角 → CG 里「加图」或加视频时
- 原因：一张 CG 最多 12MB，而且只认 PNG、JPG、WebP（GIF、BMP 这些不行）；CG 视频（MP4、WebM）最多 100MB。
- 解决：换一张，或者先用看图软件另存成 JPG 再加；视频先用剪辑或压缩软件压小（降低分辨率或码率）再加。导入压缩包时，太大或格式不对的 CG 会直接跳过。

<a id="err-card-pack-expired"></a>

## 上传的角色卡压缩包过期了

- 原文：上传的文件已经过期，请重新选一次
- 英文：The uploaded file has expired: pick it again
- 出现在：「导入角色卡」选了一个 zip，在「更新这张卡还是另存」的询问上停了很久才点
- 原因：上传的压缩包只在后台留十分钟，或者中间又导入了另一个压缩包。
- 解决：重新点「导入角色卡」选一次这个 zip。

<a id="err-sync-provider-version"></a>

## 供应商同步需要两台设备都更新

- 原文：为保留各自的密钥，已暂停同步供应商。请把两台设备都更新后再同步。
- 英文：Provider sync is paused to keep each device’s own keys. Update both devices and sync again.
- 出现在：设置 → 更多 → 多端同步
- 原因：两边都选了供应商，但至少一台没选密钥。旧版无法区分某些自定义请求头或额外请求参数里存的密钥，继续同步可能传走或覆盖这些值。
- 解决：把两台设备都更新到 4.0.1 或更新的版本，再点「立即同步」。不用勾选密钥。其他类别仍可同步。

<a id="err-sync-memory-version"></a>

## 记忆簿需要新版同步

- 原文：这段对话的记忆簿在新版中改过。为防止覆盖，已暂停同步这段对话。请把两台设备都更新后再同步。
- 英文：The memory book in this chat was edited in a newer version. Sync is paused for this chat to avoid overwriting changes. Update both devices and sync again.
- 出现在：多端同步 → 上次有几项没同步成功
- 原因：发起同步的设备不会逐条合并新版记忆，可能把一边的修改整本覆盖掉。另一台设备没有把这段对话交给旧版合并。其他对话和素材可以继续同步。
- 解决：两台设备都更新后点「立即同步」。不用删对话、删记忆或重新配对。

<a id="err-sync-unreachable"></a>

## 多端同步连不上另一台

- 原文：连接超时。请确认两台设备在同一局域网，再核对同步地址。
- 英文：Connection timed out. Check that both devices are on the same local network and verify the sync address.
- 原文：对方拒绝连接。请确认电脑已开启同步，并核对同步端口。
- 英文：Connection refused. Check that sync is enabled on the computer and verify its sync port.
- 原文：收到了其他服务的回应。请填写同步端口，不是酒馆网页端口。
- 英文：A different service replied. Enter the sync port, not the web app port.
- 原文：对方返回了非预期的 HTTP 状态。请核对同步地址和端口。
- 英文：Unexpected HTTP status. Check the sync address and port.
- 原文：对方正在处理另一台设备的配对。请稍后再在那边取一个新的配对码。
- 英文：The other device is pairing with another device. Get a new pairing code there later.
- 原文：开始配对时连接中断。请在那边取一个新的配对码再试。
- 英文：Connection interrupted while starting pairing. Get a new pairing code on the other device and try again.
- 原文：已配对，但首次同步没有完成。请在设备列表点「立即同步」，不用重新配对。
- 英文：Paired, but the first sync did not finish. Choose Sync now in the device list. No need to pair again.
- 原文：局域网搜索没有完成，请手动填写电脑上的同步地址。
- 英文：Local discovery did not finish. Enter the sync address shown on the computer.
- 原文：配对没有完成，请检查同步地址。
- 英文：Pairing did not finish. Check the sync address.
- 原文：连不上这个地址：看看地址对不对、那边是不是开着「让别的设备连过来同步」
- 英文：Can't reach this address: check it, and that “Let other devices connect to sync” is on over there
- 原文：连不上「{0}」：两台要在同一个局域网，而且那边开着 CicaTavern
- 英文：Can't reach “{0}”: both must be on the same local network, with CicaTavern open over there
- 原文：没找到。先在那台上点「让别的设备连过来」（电脑上要勾上「让别的设备连过来同步」），两台连同一个 Wi-Fi，再找一次。还是找不到，就手动填地址。
- 英文：Nothing found. Press “Let another device connect” on the other device first (on a computer, turn on “Let other devices connect to sync”), put both on the same Wi-Fi and search again. If that fails, enter the address by hand.
- 原文：地址不对，要写成 192.168.1.20:8797 这样
- 英文：The address is wrong: write it like 192.168.1.20:8797
- 原文：请允许 CicaTavern 访问本地网络后重试，并检查 Wi-Fi、另一台上写着的同步地址和端口。
- 英文：Allow Local Network access for CicaTavern and try again. Check Wi-Fi and the sync address and port shown on the other device.
- 原文：在这个地址没有找到原来那台设备。请检查同步地址、那边是不是开着 CicaTavern，以及本地网络权限。
- 英文：The paired device was not found at this address. Check its sync address, that CicaTavern is open there, and Local Network access.
- 原文：iPhone、iPad 第一次会问能不能访问本地网络，点「允许」。点过「不允许」的话，到系统设置 → 隐私与安全性 → 本地网络里打开 CicaTavern。
- 英文：The first time, iPhone and iPad ask whether CicaTavern may use the local network: tap Allow. If you tapped Don't Allow, turn on CicaTavern in Settings → Privacy & Security → Local Network.
- 原文：同步时请保持应用在前台。如曾拒绝访问，请在系统设置 → 隐私与安全性 → 本地网络中开启 CicaTavern。
- 英文：Keep the app in the foreground while syncing. If you denied access, turn on CicaTavern in Settings → Privacy & Security → Local Network.
- 出现在：设置 → 更多 → 多端同步：配对、更改地址、立即同步时
- 原因：两台不在同一个 WiFi（或路由器开了「AP 隔离」「访客网络」，设备之间互相看不到），那边没开 CicaTavern 或没打开「让别的设备连过来同步」，电脑的防火墙挡住了，或者地址填错了。两台手机之间：另一台锁屏了，或者应用没开着。
- 解决：

1. 两台连同一个 WiFi，那台电脑开着 CicaTavern，「让别的设备连过来同步」是打开的。
2. Windows 防火墙：第一次打开时弹出的提示要选「专用网络」允许；点错了的话到「Windows 安全中心 → 防火墙和网络保护 → 允许应用通过防火墙」里给 CicaTavern（node.exe）勾上专用网络。Mac 在「系统设置 → 网络 → 防火墙」里允许。
3. 「在局域网里找」找不到时，把那台电脑同步页上写的地址照抄进来，形如 192.168.1.20:8797。注意这不是浏览器打开酒馆的端口。
4. iPhone 和 iPad 如果拒绝过权限，请在系统设置 → 隐私与安全性 → 本地网络里开启 CicaTavern。那台设备的地址变了时点「更改地址」，保存后点「立即同步」。
5. 手机、平板之间（4.0.1 起）：两台都打开 CicaTavern，别锁屏，再点一次。那台只是没开着的话，列表里灰字写「那台没开着，下次一起开着时再同步」，不用处理。
6. 如果已经配对，首次同步没有完成，在设备列表点「立即同步」，不用再输配对码。展开「同步诊断」可以复制阶段、原因和耗时，不包含配对码、设备名称或地址。

<a id="err-sync-pair-code"></a>

## 配对码不对

- 原文：没配对上：配对码不对，或者中途断了。为了安全，这个配对码已经作废，在那边取一个新的配对码
- 英文：Not paired: the pairing code is wrong, or the connection dropped halfway. To be safe this code no longer works: get a new one on the other device
- 原文：这个配对码已经作废了：在那边取一个新的配对码
- 英文：This pairing code no longer works: get a new one on the other device
- 原文：那边没有在等配对：先在那边点「添加设备」（手机上是「让别的设备连过来」）拿到配对码
- 英文：The other device isn't waiting to pair: press “Add a device” there (“Let another device connect” on a phone) to get a pairing code
- 出现在：多端同步 → 添加设备（手机上是「连到另一台」）→ 配对
- 原因：配对码输错了、超过 5 分钟过期了，或者配到一半断了网；也可能那边还没点「添加设备」（手机上是「让别的设备连过来」）。一个配对码只能用一次：输错一次就作废，这样同一个 WiFi 里的别人没法一个个试。
- 解决：在要连的那台上重新点「添加设备…」（手机上是「让别的设备连过来」）拿一个新的配对码，5 分钟内输入。

<a id="err-sync-port-busy"></a>

## 同步端口被占用

- 原文：同步端口都被占用了
- 英文：All the sync ports are in use
- 出现在：打开「让别的设备连过来同步」时
- 原因：同步用应用端口加 7 起的十个端口（发布版从 8797 起），都被别的程序占着。
- 解决：关掉占用这些端口的程序（常见的是另开的一份 CicaTavern），再打开开关。

<a id="err-sync-item-failed"></a>

## 有几项没同步成功

- 原文：这边的文件现在读不出来，这次没有同步它
- 英文：Its file can't be read here right now; it was left out of this sync
- 原文：那边的文件现在读不出来，这次没有同步它
- 英文：Its file can't be read on the other device right now; it was left out of this sync
- 原文：连接断了，下次接着传
- 英文：The connection dropped; it goes on next time
- 原文：文件传过来和原来的不一样，下次重新传
- 英文：The file arrived different from the original; it is sent again next time
- 原文：这台设备的存储空间不够
- 英文：This device is out of storage space
- 原文：那台设备的存储空间不够
- 英文：The other device is out of storage space
- 原文：有两个文件的名字只差大小写，这台设备放不下两个
- 英文：Two of its files have names that differ only in upper and lower case; this device can't hold both
- 原文：那台设备不同步这一项
- 英文：The other device doesn't sync this item
- 出现在：多端同步 → 设备那一块的「上次有几项没同步成功」，或者点「立即同步」后的提示
- 原因：读不出来：这个文件坏了（多半是存档时断电），或者正被别的程序占着（杀毒软件、看图软件）。没同步成功的这几项不会被当成删除，下次再试。
- 解决：断线和传错的不用管，下次自动接着传。空间不够就清出一些空间。读不出来的，关掉占用它的程序再点「立即同步」；如果是对话、卡，或者卡的存档、剧情向导的聊天坏了，重新打开一次应用、点开那张卡或那段对话，应用会把坏文件挪到一边（文件名后面带 .bad-），下次同步就从另一台拿回好的那份。名字只差大小写的（手机上能放两个，Windows 和 Mac 不能），改掉其中一个的名字。「那台设备不同步这一项」是那台上勾了「只同步选中的卡」，没选这张。

<a id="err-sync-trouble"></a>

## 多端同步用不了

- 原文：多端同步现在用不了：同步自己的文件夹（数据目录里的 sync）读写不了（{0}）。看看磁盘是不是满了，或者那个文件夹能不能写
- 英文：Device sync can't be used right now: its own folder (sync in the data folder) can't be read or written ({0}). Check whether the disk is full, or whether that folder can be written
- 原文：多端同步用不了：{0}
- 英文：Device sync can't be used: {0}
- 出现在：设置 → 更多 → 多端同步的最上面；错误日志
- 原因：磁盘满了，数据目录里的 sync 文件夹没有写入权限，或者正被别的程序占着。应用其他功能不受影响。
- 解决：清出空间或改好权限，重新打开「多端同步」，这行字就没了。

<a id="err-sync-copy-failed"></a>

## 另存一份失败

- 原文：另存失败
- 英文：Couldn't save the copy
- 出现在：多端同步 → 待你决定 → 另存一份
- 原因：另存的那一刻这台设备上正好又改了这一项，或者正在生成回复。
- 解决：等回复写完，点「立即同步」后再选一次。

<a id="err-backup-not-backup"></a>

## 选的文件不是备份包

- 原文：这不是 CicaTavern 的备份包（设置 → 更多 → 备份与换设备 导出的 zip）
- 英文：This isn't a CicaTavern backup (a zip exported from Settings → More → Backup & moving devices)
- 原文：读不了这个压缩包：{0}
- 英文：Can't read this zip: {0}
- 出现在：设置 → 更多 → 备份与换设备 → 从备份导入… 选了文件之后
- 原因：选的不是「导出备份」得到的 zip（比如角色卡压缩包、别人的整合包），或者文件没下载完、拷坏了。
- 解决：选「导出备份」导出的那个 zip。角色卡压缩包和整合包用左栏的「导入角色卡、世界书或预设」导入。文件坏了就在原设备上重新导出一次，等下载完成再拷。

<a id="err-backup-newer"></a>

## 备份是更新版本导出的

- 原文：这个备份是更新版本的 CicaTavern 导出的，先更新这边的 CicaTavern
- 英文：This backup comes from a newer CicaTavern: update CicaTavern here first
- 出现在：从备份导入时
- 原因：备份的格式比这边的 CicaTavern 新，这边读不全。
- 解决：先在「设置 → 更多 → 更新」把这边更新到和导出那边一样或更新的版本，再导入。

<a id="err-backup-passphrase"></a>

## 备份里的密钥打不开

- 也叫：口令不对、忘了口令、备份密码错误、密钥解不开
- 原文：要先填口令。想不起来就去掉「密钥」，其余的照常导入。
- 英文：Enter the passphrase first. If you can't remember it, untick Keys; the rest still imports.
- 原文：口令不对，或者文件坏了。想不起来就去掉「密钥」，其余的照常导入。
- 英文：Wrong passphrase, or the file is damaged. If you can't remember it, untick Keys; the rest still imports.
- 原文：文件里的密钥加了口令，要先填口令
- 英文：The keys in this file are protected by a passphrase. Enter it first
- 原文：这份密钥是更新版本加密的，先更新 CicaTavern
- 英文：These keys were encrypted by a newer version. Update CicaTavern first
- 原文：文件里加密的密钥坏了，读不出来
- 英文：The encrypted keys in this file are damaged and can't be read
- 出现在：导入加了口令的备份，勾了「密钥」的时候；导入加了口令的供应商文件的时候（4.0.1 起）
- 原因：口令和导出时设的不一样（大小写、中间的空格都算），或者文件没拷完整、被改过。提到「更新版本」的，是导出那边的 CicaTavern 比这边新。
- 解决：重新输口令；输错时什么都没变，不用重新选文件。想不起来就去掉「密钥」，其余照常导入，Key 到「供应商」里再填一次，或者在旧设备上重新导一份。供应商文件想不起口令时，把口令留空，就不带 Key 导入。文件坏了就重新导出、重新拷。提到「更新版本」的，先更新这边。

<a id="err-backup-busy"></a>

## 上一个备份还在导入

- 原文：正在导入上一个备份，等它完成
- 英文：The last backup is still being imported, wait for it to finish
- 出现在：从备份导入时，又选了一个备份
- 原因：同一时间只导入一个备份，上一个还没导完（比如在另一个窗口或手机上点的）。
- 解决：等它完成后再导入。导入进度在原来那个窗口里看。

<a id="err-backup-import-failed"></a>

## 备份没有导入完

- 原文：上传中断了，再试一次
- 英文：The upload was interrupted, try again
- 原文：导入失败
- 英文：Import failed
- 出现在：设置 → 更多 → 备份与换设备 → 从备份导入… 读取文件或导入的时候
- 原因：读取时页面关了、网络断了（手机浏览器连电脑时 WiFi 断开、电脑睡眠），或者导入途中后台服务停了、磁盘满了。
- 解决：确认磁盘还有空间（导入时要留出和备份差不多大的地方），再导入一次。已经导入的部分留在这边，再导入时这边已有的会按你选的保留或替换，不会重复。

<a id="err-slab-hurt"></a>

## 负伤的同伴不能上场

- 原文：负伤的不能上场
- 英文：Those who are hurt cannot fight
- 原文：{0}负伤了，养好再上场
- 英文：{0} is hurt and cannot fight yet
- 出现在：随身册的「队伍」里把负伤的同伴拖到出战位置，或点它的「出战」时
- 原因：故事里写了它负伤（回复里的「负伤」入队标记），它就暂时只能待命，出战的位置留给没受伤的。
- 解决：等故事里伤好（模型写「归队」），或者在随身册里点开它，点「已经好了」，它就能上场。改动照旧下一轮生效。

<a id="err-book-novel-retry"></a>

## 从小说抽取时出错，自动接着读

- 原文：出错了：{0}。{1} 秒后自动接着读（第 {2} / {3} 次）。{4}
- 英文：Something went wrong: {0}. Continuing on its own in {1} s (try {2} of {3}). {4}
- 出现在：世界书 → 从小说抽取，读的过程中，进度那里
- 原因：供应商限流、断线或暂时不可用。勾着「出错时自动接着读」时，等一会儿（15 秒起，越等越久）自己接着读，最多 8 次；被限流时这一轮同时读的段数自动减半，后面会写着。
- 解决：一般不用管，等它接着读。一直读不成会停下，这时可以停下换一个模型，再点「接着抽」从停下的地方接着读；密钥错、请求被拒绝这类不会自动重试，先在供应商里改好。

<a id="err-novel-read-only"></a>

## 读小说的对话不能写

- 原文：这是读小说的对话，不能在这里写；想接着这个故事玩，可以照这部小说做一张卡
- 英文：This chat is for reading a novel and can't be written in. To play on in this story, make a card from the novel.
- 出现在：插件或卡的脚本往「读小说」的对话里发消息时（这种对话没有输入框，自己写不了）
- 原因：这段对话是用来按章节读原文的，每一章是书里的文字，不是模型写的回复，不能接着往下写。
- 解决：只读的话从「目录」选章节；想在这个故事里玩，用「创作角色卡 → 从小说开始」照这部小说做一张卡，再开新对话。

<a id="err-novel-vn-mark"></a>

## 整理章节出错

- 原文：第 {0} 章出错了：{1}。一会儿自动再试。
- 英文：Chapter {0} failed: {1}. Trying again shortly.
- 原文：模型没有按格式回答
- 英文：The model didn't answer in the right format
- 原文：还没有能整理章节的模型：在「设置 → 模型」或「配图与声音」的辅助模型里选一个供应商的模型
- 英文：No model to prepare chapters with: pick a provider's model in Settings → Models, or as the helper model in Pictures & sound
- 出现在：「读小说」整理章节时，视觉小说的「目录」里
- 原因：整理章节要发给模型：供应商限流、断线、暂时不可用时会等一会儿自动再试（每章最多 3 次）；模型回的不是要的格式也会再问一次；都不成，这一章在目录里标「没整理成」。没设默认模型也没设辅助模型时整理不了。
- 解决：在「目录」里点那一章的「再试」，或在「整理设置」里换一个模型再试。没整理成的章照样能读，只是说话人靠程序认。没有模型时，先在「设置 → 模型」里添加供应商、选默认模型。

<a id="err-opening-fought"></a>

## 开局不能再改了

- 原文：已经打过仗了，开局不能再改
- 英文：There has been a fight, so the start can't change any more.
- 原文：打过仗了，开局不能再改。
- 英文：There has been a fight, so the start can't change any more.
- 原文：这段对话是导入的存档，带着自己的进度，开局不能再改
- 英文：This chat is an imported save with its own progress, so its start can't change.
- 出现在：游戏菜单 → 角色 → 开局，点「再掷一次」「重新读角色」「改回卡上的」或「按我的角色定」时
- 原因：开局（强弱、属性、技能）只能在第一场战斗之前改。打过一场以后，战斗的结果是按当时的属性算的，再改开局就对不上了，所以这段对话里任何一个分支打过仗都不能再改。导入的剧情存档（或从中途分支出来的对话）带着自己的等级、物品、任务和队伍，换开局会把这些都覆盖掉，所以也不能改，这时游戏菜单里不显示开局的按钮。
- 解决：想换开局，开一个新对话；把卡的「开局数值」设成「按我的角色定」，新对话开场时会自动定一次。

<a id="err-opening-read"></a>

## 没能按你的角色定开局

- 原文：没能按你的角色定开局（{0}），先用卡上的。游戏菜单「角色」里可以再试
- 英文：Couldn't set your start from your character ({0}), so the card's start is used. You can try again in Game menu → Character
- 原文：按角色定开局要用供应商的模型：在顶栏选一个，或在「配图与声音」里选一个辅助模型
- 英文：Setting your start from your character needs a provider's model: pick one in the top bar, or pick a helper model under Pictures & sound.
- 出现在：卡的「开局数值」是「按我的角色定」，开新对话之后
- 原因：括号里是具体原因。常见的是没有可用的供应商模型（用的是订阅、又没选辅助模型）、供应商连不上，或者模型的回答不是要的格式（「辅助模型的回答读不出来，再试一次」）。
- 解决：这时故事按卡上设的开局走，什么都没坏。修好模型以后，打开 游戏菜单 → 角色，在最下面的「开局」点「按我的角色定」再试一次；第一场战斗之前都能改。

<a id="err-sticker-too-big"></a>

## 表情图太大

- 原文：表情图太大（最多 8MB）
- 英文：The sticker picture is too big (up to 8 MB)
- 出现在：表情包窗口里上传一张图时
- 原因：一张表情包最多 8MB。
- 解决：换一张小一点的图，或者先用看图软件缩小、转成 JPG 或 WebP 再传。PNG、JPG、WebP 上传时会自动缩到 512 以内；GIF 动图照原样存，所以大的动图要先压缩。

<a id="err-spar-refused"></a>

## 现在不能切磋

- 原文：现在不能切磋：要开着完整的游戏规则，对手要在敌人图鉴里
- 英文：No spar now: it needs the game rules at the full level, and the opponent in the bestiary
- 出现在：卡片界面调用 `CicaTavern.spar()` 发起切磋时（界面拿到的 `error` 里）
- 原因：游戏规则关着或者只开到「轻度」（切磋要「完整」才有战斗），或者对手的名字不在这张卡的敌人图鉴里（名字里也不能有 |、: 这类标记用的符号）。
- 解决：在游戏规则里把程度开到完整；让卡调用时用敌人图鉴里的名字，名册里的人要切磋就在图鉴里放一个同名的。见[切磋和试招](battle.md#game-spar)。

<a id="err-live-eyes-edit"></a>

## 不能照着图改，做不了眨眼

- 原文：这种画图方式不能照着图改，做不了眨眼；在「配图与声音」里换一个能改图的（OpenAI 兼容、Gemini、带参考图的 ComfyUI 工作流）
- 英文：this drawing method can't edit a picture, so it can't make blinking; in Pictures & sound pick one that can (OpenAI-compatible, Gemini, a ComfyUI workflow with a reference picture)
- 原文：{0} 不能照着图改，换一个能改图的模型或画图方式
- 英文：{0} can't edit a picture; pick a model or drawing method that can
- 原文：现在的画图方式（{0}）不能照着图改眼睛，所以「生成」只做呼吸、轻摆和立体感。要眨眼，二选一：
- 英文：The current drawing method ({0}) can't edit the eyes of a picture, so 'Make' does only breathing, sway and depth. For blinking, either:
- 出现在：立绘的「微动」小窗里「生成」「只重做眨眼」时（闭眼、半闭眼没做成，括号里写着这句）；选着「做眨眼」、画图方式又改不了图时，小窗的眨眼那栏下面
- 原因：眨眼要把立绘的头和肩照着原图只改眼睛。NovelAI、SD WebUI、没有参考图的 ComfyUI 工作流不能照着图改；OpenAI 兼容的接口里，有的模型只会生图、没有改图（比如 MOSS-Image，或 grok2api 只有 Web 账号时的生图模型）。
- 解决：小窗里「换一种画图方式…」（或「换…」）选一种能改图的：Gemini、本机 Codex、带改图模型的 OpenAI 兼容接口（grok2api 用 grok-imagine-image-edit），或工作流里有 {{reference}} 的 ComfyUI；只这一次用，不改设置。也可以在别的软件里把立绘改成闭眼、半闭眼，点眼睛那排的「上传」，见[自己上传闭眼图](stage.md#vn-live-eyes-upload)。不想要眨眼的话选「不眨眼」，只做呼吸和轻摆。见[给立绘做微动](stage.md#vn-live-make)。

<a id="err-live-eyes-upload"></a>

## 上传的闭眼图没用上

- 原文：这张图和立绘的长宽比例不一样：要上传同一张立绘、只改了眼睛的图
- 英文：This picture's proportions differ from the sprite's: upload the same sprite with only the eyes changed
- 原文：没用上这张图：{0}。要同一张立绘，只有眼睛不一样；眼睛不在框里的话先挪一下框
- 英文：Couldn't use this picture: {0}. It must be the same sprite with only the eyes different; if the eyes aren't in the box, move the box first
- 原文：还在读图，等一下再传
- 英文：Still reading the picture; upload in a moment
- 出现在：立绘的「微动」小窗里，点「半闭」「闭上」下面的「上传」传了图以后
- 原因：上传的图要是同一张立绘、只有眼睛不一样，应用只从里面取两只眼睛贴回去。长宽比例不同（裁过、换了构图）直接不收；比例对但找不到两只变了的眼睛、或者变的地方太大（像重画了一张），括号里写具体原因。「还在读图」是小窗刚打开、立绘还没读完就点了上传。
- 解决：用原立绘去改，只动眼睛，别裁别缩放构图；先看「头和肩」的框有没有框住眼睛，不对就拖过去再传。见[自己上传闭眼图](stage.md#vn-live-eyes-upload)。

<a id="err-live-eyes-timeout"></a>

## 改眼睛超时

- 原文：改眼睛超过 {0} 秒没有回来
- 英文：the eye edit didn't come back within {0} seconds
- 原文：图片太大了（12 MB 以内）
- 英文：the picture is too large (12 MB at most)
- 出现在：立绘的「微动」小窗里，闭眼或半闭眼没做成时
- 原因：每次改眼睛最多等 3 分钟，没回来会自动再试一次，两次都没回来就报这句。常见的是画图接口卡住（反代账号限流、排队）、Codex 额度用完。「图片太大」只在直接调接口、传了特别大的图时出现。
- 解决：过一会儿在小窗里点「只重做眨眼」，或者「换…」用另一种画图方式。深度和摆动已经做好的话不用重做。见[给立绘做微动](stage.md#vn-live-make)。

<a id="err-live-picture-replaced"></a>

## 做微动的时候立绘换掉了

- 原文：做微动的时候这张图换掉了，做好的没存：再做一次
- 英文：the picture was replaced while its live motion was being made, so nothing was saved: make it again
- 出现在：立绘的「微动」小窗里「生成」「只重做眨眼」做完、保存时
- 原因：微动是照着开始做时的那张立绘（或表情、衣服）做的。做的这一会儿，这张图被换成了别的（上传了新图、从人设图抠出），做好的深度、摆动和闭眼图对不上新图，所以没存，新图原来也没有微动。
- 解决：在小窗里对新图再点一次「生成」。见[给立绘做微动](stage.md#vn-live-make)。

<a id="err-workshop-unreachable"></a>

## 工坊读不到或刷新不成功

- 也叫：工坊打不开、工坊连不上、工坊空白
- 原文：没读到工坊：{0}
- 英文：Couldn't read the Workshop: {0}
- 原文：这次刷新没成功，显示的是上次读到的：{0}
- 英文：This refresh didn't work; showing what was read last time: {0}
- 原文：连不上（{0}）
- 英文：Couldn't connect ({0})
- 原文：现在连不上工坊
- 英文：Can't reach the Workshop right now
- 出现在：打开工坊、点「刷新」时
- 原因：GitHub 和国内镜像两处都没连上。冒号后面按地址写了各自的原因。
- 解决：检查网络；连不上 GitHub 时一般国内镜像还能用，两处都不通的话在「设置 → 连接 → 网络代理」里设代理再点「刷新」。读到过一次之后，没网也能浏览上次的清单。见[工坊](workshop.md#workshop)。

<a id="err-workshop-download"></a>

## 从工坊下载文件失败

- 也叫：工坊下载不了、装到一半失败、安装失败、指纹对不上、文件不存在
- 原文：下载失败：连不上下载服务器
- 英文：Download failed: couldn't connect to the download server
- 原文：下载失败：该版本文件不存在
- 英文：Download failed: the file for this version wasn't found
- 原文：下载失败：文件校验没通过，指纹对不上
- 英文：Download failed: the file checksum didn't match
- 原文：下载失败：{0}
- 英文：Download failed: {0}
- 出现在：从工坊安装或更新时
- 原因：「连不上」是这个源的几个下载地址都没连上，或者中途断了、超时了；「文件不存在」是几个地址都没有这个文件，可能刚发布还没传到，也可能已经撤下；「校验没通过」是下载到的内容和清单里写的不一样，常见是网络缓存给了旧文件，或者路上被改过。冒号后面是别的字时，是几个地址各自失败的原因。
- 解决：

1. 连不上：检查网络，要代理的话在「设置 → 连接 → 网络代理」里设，再装一次。
2. 文件不存在：回到工坊点「刷新」再装；还是没有就过一阵再试，或者告诉作者。
3. 校验没通过：过几分钟再装；一直这样就换个网络或代理。对不上的文件不会装进来，已装的不受影响。

<a id="err-workshop-signature"></a>

## 工坊的清单签名或指纹对不上

- 也叫：清单被改过、签名错误、指纹不对、旧清单
- 原文：签名对不上，可能被人改过，没有采用
- 英文：The signature doesn't match; it may have been tampered with, so it wasn't used
- 原文：清单正在更新，稍后再试
- 英文：The listing is being updated; try again in a moment
- 原文：指纹对不上，文件可能被人改过
- 英文：The fingerprint doesn't match; the file may have been tampered with
- 原文：这是一份旧清单（第 {0} 版，已经见过第 {1} 版），没有采用
- 英文：This is an old list (number {0}; number {1} was seen already), so it wasn't used
- 原文：这份清单要 {0} 以上的应用才能读，现在是 {1}，先更新应用
- 英文：This list needs app version {0} or later; you have {1}. Update the app first
- 出现在：刷新工坊、安装或更新时
- 原因：工坊的清单带发布者的签名，每个文件带指纹（内容算出来的一串字符）。下载到的东西在路上被改过、网络缓存给了旧文件，或者镜像还没同步完，就对不上；比已经见过的更旧的清单也不用，免得下架的东西又出现。
- 解决：过一会儿再点「刷新」；一直这样的话换网络或换代理。对不上的文件不会装进来，已装的不受影响。清单要新版应用时，先到「设置 → 更多 → 更新」更新。

「清单正在更新，稍后再试」是官方的工坊正在发新清单：清单和它的签名分两次传上去，网络缓存也要几分钟才换，中间会有一小会儿对不上。这时照旧用上次读到的清单，等几分钟再点「刷新」就好。超过六分钟还对不上，才会说「签名对不上，可能被人改过」。

<a id="err-workshop-no-space"></a>

## 装工坊的东西时空间不够

- 也叫：存储空间不足、空间不够、手机满了、下载不了大文件
- 原文：存储空间不够：装「{0}」要大约 {1}，现在只剩 {2}。清出一些空间再试
- 英文：Not enough storage: installing "{0}" needs about {1}, and only {2} is free. Free up some space and try again
- 出现在：在工坊里安装或更新带素材的卡（文件包）或 mod 时
- 原因：带素材的卡和 mod 可能很大（官方源的最大 500 MB），先下载到本机再解开，需要的空间大约是文件大小的两倍半；本机已经下载过的，大约一倍半。开始之前先看剩余空间，不够就不下载。
- 解决：删掉用不到的东西（手机上可以清一下相册和其他应用的缓存），再点「安装」。下载中断会自动接着下，接不上就从头再下，没下完的部分不会留在本机。

<a id="err-zip-name-encoding"></a>

## 文件包里的文件名读不了

- 也叫：文件名乱码、GBK、zip 读不出来
- 原文：这个文件里的文件名不是 UTF-8 编码，这台设备读不了：请作者用 UTF-8 文件名重新打包
- 英文：The file names inside aren't UTF-8, and this device can't read them: ask the author to pack it again with UTF-8 file names
- 出现在：安卓上从工坊安装带素材的卡或 mod 时
- 原因：包里的文件名是旧的中文 Windows 编码（GBK）。电脑版认得这种编码；部分安卓设备上的应用不认得。工坊的包要逐个文件核对名字，读错了就核对不了，所以不装。自己导入的卡 zip 和备份不受影响，照常能导入：包里卡用到的文件名都是英文字母和数字，在哪都读得对；中文名的只会是说明之类的附带文件，读成乱码也不影响导入。
- 解决：在电脑上安装；或者请作者用 CicaTavern 导出（导出的文件名都是 UTF-8），或用会写 UTF-8 文件名的压缩工具重新打包。

<a id="err-workshop-expired"></a>

## 工坊的清单过期了

- 原文：这份清单很久没更新了（{0} 已过期）。还能浏览和安装，但下架的消息可能不是最新的。
- 英文：This list hasn't been updated for a long time (it expired on {0}). You can still browse and install, but takedown news may not be current.
- 原文：清单已过期，下架的消息可能不是最新的。
- 英文：The list has expired; takedown news may not be current.
- 出现在：工坊顶上；「已安装」的条目下面
- 原因：官方的清单至少每两周重新签发一次。拿到的清单超过有效期，可能是镜像没同步，也可能有人一直给你一份旧的。
- 解决：照常能浏览和安装。点「刷新」再试；一直过期就换网络或代理。

<a id="err-workshop-missing-item"></a>

## 工坊条目需要的内容包找不到

- 原文：需要的「{0}」在工坊里找不到了
- 英文："{0}", which it needs, is no longer in the Workshop
- 原文：内容包「{0}」{1}，工坊里找不到了
- 英文：Content pack "{0}" {1}, no longer in the Workshop
- 出现在：条目详情的「需要」里；安装按钮下面
- 原因：这个条目要和某个内容包一起用，那个内容包已经从工坊下架或删掉了。
- 解决：这个条目暂时装不了。已经装了的不受影响。

<a id="err-workshop-conflict"></a>

## 工坊条目和已装的冲突

- 原文：和已装的「{0}」不能同时用。装上后两个都在，由你决定停用哪个；应用不会替你停用。
- 英文：Can't be used together with "{0}", which you have. Both stay installed and you decide which to turn off; the app won't turn either off for you.
- 出现在：安装前的预览页
- 原因：作者写明这两个不能同时启用（比如都要接管状态栏）。
- 解决：照常能装。装完在对应的窗口里把不想用的那个停用。

<a id="err-workshop-mod-file"></a>

## 从文件装 mod 装不上

- 也叫：本地 mod 装不上、cicamod 装不了、试 mod 失败
- 原文：这个 mod 是给「{0}」的：先从工坊装上这张卡
- 英文：this mod is for "{0}": install that card from the Workshop first
- 原文：读不出这个 mod：{0}
- 英文：can't read this mod: {0}
- 原文：这个 mod 会从网上加载代码运行，不能装
- 英文：this mod loads code from the web to run, so it can't be installed
- 原文：编号「{0}」已经被另一个装过的条目用了
- 英文：the id "{0}" is already used by another installed item
- 原文：编号「{0}」已经是给另一张卡的 mod 了：先卸载那个
- 英文：the id "{0}" is already a mod for another card: uninstall that one first
- 出现在：创意工坊 → 已安装 → 从文件装 mod…
- 原因：mod 只能装到它写的那张卡上，而且这张卡要是从工坊装的；文件要是完整的 .cicamod（里面有 mod.json 和 files.json，指纹对得上）；从网上加载代码的不装；mod.json 里写的 id 已经被别的条目或别的卡的 mod 用了。
- 解决：先从工坊装上那张卡再装；文件坏了就用创作者工具包的 pack 重新打包；id 冲突时改 mod.json 的 id，或者先卸载占着它的那个。见[从文件装 mod](workshop.md#workshop-mod-file)。

<a id="err-workshop-scripts"></a>

## 工坊里带脚本的条目装不了

- 也叫：带脚本的卡装不了、脚本没审过、远程代码
- 原文：这一版的脚本还没有人工读过，暂时不能安装
- 英文：No one has read this version's scripts yet, so it can't be installed for now
- 原文：这个条目会从网上加载代码运行，官方的工坊不收这种
- 英文：This item loads code from the web to run; the official Workshop doesn't accept that
- 原文：带脚本的内容包还不能从工坊安装
- 英文：Content packs with scripts can't be installed from the Workshop yet
- 原文：这个文件里有脚本，但清单里没写，没有安装
- 英文：This file has scripts the list doesn't mention, so it wasn't installed
- 出现在：工坊条目的详情、安装预览页，点「安装」时
- 原因：官方的工坊只收脚本被人读过、不从网上加载代码运行的卡；带脚本的预设、正则集等内容包暂时都不收；世界书里的卡片界面代码（@frame-ui）也算脚本。只改文字样式的正则（加 div、span、表格、样式，不运行代码、不取网上的图片和样式）不算脚本，可以装；正则里一旦有脚本、onclick 这类事件、外部地址，或者把捕获的文字拼进标签和样式里，就算脚本。清单没写有脚本、文件里却有的，按不一致处理；文件读不出来的，也不装。
- 解决：等作者发出审过的新版本。急着用的话，向作者要卡文件自己导入（自己导入的卡不受这些限制，也不会被拦地址）。见[工坊](workshop.md#workshop)。

<a id="err-workshop-host-blocked"></a>

## 从工坊装的卡要连的地址被拦下

- 也叫：卡片界面连不上、联网被拦、状态栏加载不出图、工坊卡联网
- 原文：「{0}」在工坊里没有写要连接 {1}，没有连
- 英文："{0}" doesn't list {1} in the Workshop, so it wasn't connected
- 原文：「{0}」要连接 {1}，这张卡在工坊里没有写这个地址，已经拦下（{2}）
- 英文："{0}" tried to connect to {1}, which its Workshop listing doesn't name, so it was blocked ({2})
- 出现在：用从工坊装的卡游玩时，卡片界面报错；「错误日志」里一条「卡片界面联网」
- 原因：从工坊装的卡，代码的联网请求只能发到工坊里列出的地址（审核时从代码里读出来的），这是防止卡偷偷把对话发到别处。卡的新版本换了图床或接口、但清单没跟上时会这样。
- 解决：告诉卡的作者是哪个地址被拦（错误日志里有），等新版本。卡的其他功能照常能用。

<a id="err-workshop-more-abilities"></a>

## 新版本的脚本多了能力

- 原文：新版本的脚本多了能力
- 英文：The new version's scripts can do more
- 出现在：工坊「已安装」里点「更新」或「退回」时，弹出「新版本能做的事变多了」
- 原因：新版本的代码比你装的那一版多了能做的事（比如开始调用模型、连新的地址），或者你装的那一版没有脚本、新版本带了（列表里写「带了脚本（现在的版本没有）」）。从第三方源装的卡，新带的脚本装上后是关着的，要自己打开。
- 解决：看一下多了什么，同意就「同意，更新」（你以前的选择都照旧，新多出来的「自己发送」「调用模型」第一次用到时再问）；不同意点「留在现在的版本」。

<a id="err-workshop-login-code"></a>

## 第三方登录的确认码不对

- 也叫：Discord 登录不上、GitHub 登录不上、确认码、登录码
- 原文：这次登录已失效，请再点一次按钮。
- 英文：This sign-in has expired. Press the button again.
- 原文：确认码不对：照登录网页上显示的 6 位码再填一次
- 英文：That code is wrong: type the 6 characters the sign-in page shows
- 出现在：工坊登录框里用 Discord 或 GitHub 登录、等待网页确认或填确认码时
- 原因：工坊拒绝了这次登录，或等待网页确认超过了 10 分钟。确认码是登录网页上显示的 6 位字母和数字，填错 5 次这次登录就作废。注销后可以马上重新注册；之前的封禁和禁言会带回来。
- 解决：照网页上显示的码再填（大小写都行）；作废了就重新点「用 Discord 登录」或「用 GitHub 登录」。如果你没在 CicaTavern 里点过登录，却有人让你打开登录链接、把网页上的码告诉他，那是想登录你的账号，别给。

<a id="err-workshop-login-email"></a>

## 邮箱验证码登录不上

- 也叫：验证码不对、验证码过期、收不到验证码、临时邮箱、工坊登录不上
- 原文：验证码不对：照最新那封邮件里的 6 位数字再填一次
- 英文：Wrong code. Enter the 6 digits from the latest e-mail again
- 原文：验证码过期了：重新发一封，用新的验证码
- 英文：The code has expired. Send a new e-mail and use the new code
- 原文：这次登录等得太久失效了：重新登录一次
- 英文：This sign-in waited too long and expired. Sign in again
- 原文：不能用临时邮箱登录：换一个常用的邮箱
- 英文：Disposable e-mail addresses can't sign in. Use an address you keep
- 原文：邮箱写得不对：检查一下再发
- 英文：That e-mail address doesn't look right. Check it and send again
- 原文：验证码邮件暂时发不出去：过一会儿再试，或者用 GitHub、Discord 登录
- 英文：The code e-mail can't be sent right now. Try again later, or sign in with GitHub or Discord
- 原文：工坊的登录已经失效：在「我的发布」里重新登录
- 英文：Your Workshop sign-in has expired. Sign in again under My submissions
- 原文：这个 GitHub 或 Discord 账号已经连着另一个工坊账号：用那个账号登录，或者换一个第三方账号
- 英文：This GitHub or Discord account is already linked to another Workshop account. Sign in with that one, or use another third-party account
- 出现在：工坊的登录框里填邮箱、填验证码时；登录过期以后做要登录的事时
- 原因：验证码是邮件里的 6 位数字，只有最新那封里的有效，过一会儿就过期；一次性的临时邮箱不能注册；发信服务偶尔会暂时发不出去。登录太久不用会失效。一个 GitHub 或 Discord 账号只能连一个工坊账号。
- 解决：照最新那封邮件里的数字填；过期了就重新发一封。换一个常用邮箱，或者改用 GitHub、Discord 登录。登录失效了就在「我的发布」里重新登录。见[工坊账号和作者钥匙](workshop.md#workshop-account)。

<a id="err-workshop-publish"></a>

## 发布到工坊时被拦下

- 也叫：发布不了、投稿失败、提交审核失败
- 原文：「检查这张卡」还有 {0} 个错误，先修好再发布
- 英文：Check this card still shows {0} errors. Fix them before publishing
- 原文：有 {0} 个错误，修好才能发布
- 英文：Fix {0} errors before publishing
- 原文：名字不能空
- 英文：Enter a name
- 原文：带脚本的内容包暂时不能发布到工坊
- 英文：Content packs with scripts can't be published to the Workshop yet
- 原文：导出的文件已经过期，再导出一次
- 英文：The exported file has expired. Export it again
- 原文：外观文件不对：{0}
- 英文：the look file is not right: {0}
- 原文：配色文件不对：{0}
- 原文：主题文件不对：{0}
- 英文：the palette file is not right: {0}
- 原文：题材包格式不对，或没有可用的设置
- 英文：the genre pack is malformed or has no usable settings
- 原文：有一条正则太长
- 英文：a regex is too long
- 出现在：发布到工坊的「检查」「提交」两步
- 原因：发布前程序会把卡检查一遍，有错误的卡不能发；名字、简介、分级、来源、许可这些是必填的；带脚本的内容包暂时不收。发布前也会按工坊审核的标准检查文件本身（外观、配色、题材包的格式，正则的写法等），有错误也不能发。「只导出文件」做好的文件 10 分钟内要存下来。
- 解决：照提示在「检查这张卡」或「修改角色卡」里改好再发；带脚本的内容包先别发。文件本身的错误照提示在对应的设置页里改好（比如重新做一下配色、把太长的正则拆开）。导出的文件过期了就再导出一次。见[发布到工坊](workshop.md#workshop-publish)。

<a id="err-workshop-update"></a>

## 发新版本或撤回时被拦下

- 也叫：版本号不对、发不了新版本、撤回不了、钥匙换下了、作者钥匙不对、换设备发布、换成新钥匙
- 原文：版本号要比上次发布的 {0} 大
- 英文：The version must be higher than the last published version, {0}
- 原文：这个已经以「{0}」发布过，新版本要用同一个条目编号
- 英文：This was already published as "{0}". Use the same item ID for the new version
- 原文：这会给账号换上这台设备的新钥匙，其他设备上的那把就不能再发布和撤回了。建议先在旧设备导出、到这里导入。
- 英文：This gives your account this device's new key, and the key on your other devices can no longer publish or withdraw. Exporting the key on your old device and importing it here is recommended.
- 原文：这台设备还没有作者钥匙，撤回要用它签名：到「我的发布 → 作者钥匙」导入你在别的设备用的那把
- 英文：This device has no author key yet, and withdrawing must be signed with it. Import the key you use on your other device under My submissions → Author key
- 原文：这台设备的作者钥匙已经被换下了（在别的设备上换过钥匙，或在那边用新钥匙发布过）：到「我的发布 → 作者钥匙」导入现在在用的那把，或者「换一把钥匙」
- 英文：This device's author key has been replaced (the key was changed on another device, or a new key published from there). Import the key in use under My submissions → Author key, or choose "Replace key"
- 原文：工坊账号还没有登记作者钥匙：先发布一次作品（会登记这台设备的钥匙），或者到「我的发布 → 作者钥匙」导入
- 英文：Your Workshop account has no author key yet. Publish something once (this device's key is registered then), or import one under My submissions → Author key
- 原文：这把作者钥匙登记在别的工坊账号上：导入的是别的账号的钥匙，或者换了账号登录。用这个账号自己的钥匙，或者「换一把钥匙」
- 英文：This author key belongs to another Workshop account: it was imported from another account, or you signed in with a different one. Use this account's own key, or choose "Replace key"
- 原文：这台设备的作者钥匙读不了：重新导入，或者「换一把钥匙」
- 英文：This device's author key can't be read. Import it again, or choose "Replace key"
- 原文：这份投稿已经审核过了，「撤回投稿」撤不了：已上架的用「从工坊撤回」
- 英文：This submission has already been reviewed, so "Withdraw submission" can't take it back. For a listed one, use "Withdraw from Workshop"
- 原文：这个作品已经有一份投稿在等审核：等它审完，或者先「撤回投稿」再交新的
- 英文：This item already has a submission waiting for review. Wait for it, or withdraw that submission before sending a new one
- 原文：{0} 已经撤下，新的没交上去：{1}。填的都还在，再点一次就会重新提交
- 英文：{0} has been withdrawn, but the new one did not go in: {1}. What you filled in is still here; press again to submit it
- 原文：{0}。{1} 还在审核，没有动
- 英文：{0}. {1} is still in review, unchanged
- 原文：今天投稿的次数用完了（每天 {0} 份）。现在换，{1} 会撤下，新的又交不上去，所以没有动：{2} 小时后再换，或者先「只导出文件」交给站长
- 英文：Today's submissions are used up ({0} a day). Swapping now would withdraw {1} with nothing able to take its place, so nothing was changed. Swap it in {2} h, or use Export file only and hand that to the owner
- 原文：mod 是从卡上的改动做出来的，不能选文件更新：改好那张卡，再发布新版本
- 英文：A mod is made from changes to a card, so it cannot be updated from a file. Change the card, then publish a new version
- 原文：「{0}」是{1}，「{2}」是{3}：没有动
- 英文：“{0}” is: {1}. “{2}” is: {3}. Nothing was changed
- 原文：这张卡会被换掉的素材超过 500MB，留不了备份：没有动。先导出一份留着，或者在卡里删掉用不着的图片
- 英文：The assets of this card that would be replaced are over 500MB, too big to keep a backup: nothing was changed. Export a copy first, or delete pictures the card doesn't need
- 原文：读不到这张卡的素材：点「重新读取」再试
- 英文：Couldn't read this card's assets: tap “Read again” and try once more
- 原文：这份投稿已经申诉过了，每份只能申诉一次
- 英文：This submission has been appealed already; each can be appealed once
- 原文：这份投稿现在不能申诉（状态变了）：刷新「我的发布」看看
- 英文：This submission can't be appealed now (its status changed). Refresh My submissions
- 原文：找不到这份投稿：刷新「我的发布」再试
- 英文：This submission can't be found. Refresh My submissions and try again
- 原文：上传的文件过期了：再提交一次
- 英文：The uploaded files expired. Submit again
- 原文：正在上传的文件太多了：等一会儿再提交
- 英文：Too many uploads are in progress. Wait a moment and submit again
- 原文：等审核的投稿太多了：过几天再交，或者先「只导出文件」
- 英文：Too many submissions are waiting for review. Send it in a few days, or use "Export file only" for now
- 原文：文件超过 100 MB，交不上去：用「只导出文件」做成投稿文件交给站长
- 英文：The file is over 100 MB and can't be sent. Use "Export file only" and give the submission file to the site owner
- 原文：文件超过 500 MB，官方工坊收不了：把图片、音乐压小一点再发
- 英文：The file is over 500 MB, more than the official Workshop takes. Make the pictures and music smaller and submit again
- 原文：文件超过 {0} MB，官方工坊收不了：把图片、音乐压小一点再发
- 英文：The file is over {0} MB, more than the official Workshop takes. Make the pictures and music smaller and submit again
- 原文：文件太大：{0} 字节，上限 {1} 字节（20 MiB），超出 {2} 字节
- 英文：File too large: {0} bytes, limit {1} (20 MiB), over by {2} bytes
- 出现在：创意工坊 → 我的发布 里提交审核、发布新版本、撤回投稿、从工坊撤回、申诉时
- 原因：新版本要沿用上次的条目编号，版本号要比上次大。撤回和投稿都要用作者钥匙签名，工坊认的是账号现在登记的那一把：这台设备没有钥匙就撤不了；账号已经有钥匙、这台设备却没有（换了设备没导入）时，提交前会先问要不要换成这台设备的新钥匙；在别的设备上换过钥匙或用新钥匙发布过，这台设备上的旧钥匙就不能再用。「撤回投稿」只对还在等审核的有用；一个作品同时只能有一份投稿在等审核：审核中再交新版时，应用先传好新的，再撤下旧的、交上新的，中间断了会说清楚停在哪一步；每份投稿只能申诉一次。
- 解决：写着「已经撤下，新的没交上去」时，不用关窗口，再点一次提交；写着「还在审核，没有动」时，旧的照常在审，过一会儿再试。写着「读不到这张卡的素材」时，点素材那里的「重新读取」，读到了再提交。用文件包更新一张卡、会换掉的素材超过 500MB 时，先在卡的「⋯ → 导出」里自己存一份。版本号改大，比如 1.0.0 改成 1.0.1；条目名照上次的填。钥匙的问题：在现在用着钥匙的那台设备上「导出钥匙」，到这台设备「导入钥匙」；旧设备已经用不上了，就「换一把钥匙」（或者提交时选「换成新钥匙并提交」），其他设备上的那把从此作废。已经审核过的投稿用「从工坊撤回」。上传过期或等审核的太多，过一阵再交，或者「只导出文件」。文件包和 mod 最大 500 MB（在线提交和「只导出文件」一样），超过了就把图片、音乐压小一点；还在用旧后端时，超过 100 MB 的照提示「只导出文件」。见[改作品和撤回](workshop.md#workshop-update-withdraw)。

<a id="err-workshop-account"></a>

## 连不上工坊后端或钥匙导入失败

- 也叫：工坊登录失败、收不到验证码、导入钥匙失败、账号被封禁、不能点喜欢、操作太频繁
- 原文：连不上工坊后端：{0}
- 英文：Couldn't connect to the Workshop server: {0}
- 原文：口令不对，或者文件坏了
- 英文：Wrong passphrase or damaged file
- 原文：这个工坊账号被封禁了，不能用这项功能
- 英文：This Workshop account is banned and can't use this
- 原文：这个工坊账号被禁止投稿
- 英文：This Workshop account may not submit
- 原文：这个工坊账号不能再点喜欢
- 英文：This Workshop account can no longer like items
- 原文：不能关注自己
- 英文：You can't follow yourself
- 原文：操作太频繁了：等一会儿再试
- 英文：Too many requests. Wait a moment and try again
- 出现在：工坊 → 我的发布 里登录、提交、导入钥匙时
- 原因：登录和投稿要连工坊的后端（浏览和安装不用）；网络不通或后端在维护时会这样。导入钥匙要用导出时设的口令。违反规矩被封禁的账号不能再用对应的功能；短时间里点得太多，工坊会让你先等一会儿；不能关注自己。
- 解决：检查网络，国内连不上可以在「设置 → 连接 → 网络代理」里设代理再试；暂时连不上就用「只导出文件」。钥匙的口令忘了就打不开那个文件，只能在新设备登录后「换一把钥匙」。见[工坊账号和作者钥匙](workshop.md#workshop-account)。

<a id="err-workshop-daily-limit"></a>

## 今天投稿份数用完了

- 也叫：投稿被挡、投不上去、一天能投几个、操作太频繁、第 6 个投不了
- 原文：每个账号每天最多投 {0} 份：{1} 小时后可以再投，或者先「只导出文件」交给站长
- 英文：Each account can submit at most {0} a day. You can submit again in {1} hours, or use "Export file only" and send the file to the site owner
- 原文：每个账号每天最多投 {0} 份：{1} 分钟后可以再投，或者先「只导出文件」交给站长
- 英文：Each account can submit at most {0} a day. You can submit again in {1} minutes, or use "Export file only" and send the file to the site owner
- 出现在：工坊 → 发布作品 → 提交审核
- 原因：每个工坊账号每天最多在线投 5 份，注册当天 2 份，按北京时间早上 8 点（UTC 零点）重新计数。
- 解决：等提示里的时间过了再投；急的话点提示下面的「去导出投稿文件」，用「只导出文件」做成投稿文件交给站长。

<a id="err-workshop-work-missing"></a>

## 发布新版本时找不到原来的作品

- 也叫：发布新版本没反应、修改投稿、换设备后发新版本、卡删了还想更新
- 原文：这台设备上找不到原来的作品：到发布作品里选它重新发布
- 英文：The original work isn't on this device. Pick it in Publish to publish it again
- 出现在：工坊 → 我的发布 → 投过的作品 → 发布新版本 / 修改 / 修改后重投
- 原因：这些按钮要从这台设备上当初发布的那个作品出发，这里找不到它了。作品删掉了、或者是在别的设备上发布的，一般会直接给「选一个接着发…」，挑一个接上就行，不会出这句。
- 解决：在「我的发布 → 选择要发布的…」里选这个作品（换了设备的，先把作品导进来），条目名填得和上次一样，版本号比线上的大。

<a id="err-workshop-handle"></a>

## 作者短名设不上

- 也叫：短名格式不对、短名不能用、短名被占用、作者短名格式不正确或为保留名
- 原文：作者短名里不能有「{0}」：只能用小写字母 a–z、数字和连字符（-），不能用中文、空格、下划线或点。
- 英文：An author handle can't contain "{0}": use only lowercase letters a–z, digits and hyphens (-); no Chinese characters, spaces, underscores or dots.
- 原文：作者短名不能以连字符（-）开头。
- 英文：An author handle can't start with a hyphen (-).
- 原文：作者短名不能用：要 2 到 32 个字符，只能用小写字母、数字和连字符（-），不能以连字符开头，也不能是 admin、official、cicatavern 这类保留名
- 英文：That author handle can't be used: it needs 2 to 32 characters, only lowercase letters, digits and hyphens (-), not starting with a hyphen, and not a reserved name like admin, official or cicatavern
- 原文：这个作者短名已经有人用了（或是注销过的账号用过的），换一个
- 英文：That author handle is taken (or was used by a deleted account). Choose another
- 原文：作者短名设了就不能再改
- 英文：An author handle can't be changed once set
- 出现在：工坊 → 我的发布 → 设定短名
- 原因：作者短名会出现在每个条目的编号里（「短名.条目名」），所以只能用 2 到 32 个小写字母、数字和连字符，开头不能是连字符；admin、official、cicatavern、workshop 这类保留名不能用；别人用过的（包括注销了的账号）也不能再用。大写字母、前后的空格和开头的 @ 会自动去掉。
- 解决：照提示改，比如把「知更鸟」写成拼音「zhigengniao」，把「my_name」写成「my-name」。短名设了不能改，想好再定。见[工坊账号和作者钥匙](workshop.md#workshop-account)。

<a id="err-workshop-cicapack"></a>

## 工坊的文件包装不上

- 原文：文件包解开后太大
- 英文：The asset pack is too large when unpacked
- 原文：文件包里有清单没写的文件：{0}
- 英文：The asset pack contains a file not listed in the manifest: {0}
- 原文：文件包里的 {0} 对不上清单
- 英文：{0} in the asset pack doesn't match the manifest
- 出现在：从工坊安装带素材的卡时
- 原因：文件包装之前会按它自带的文件清单逐个核对，多了、少了、改过的文件，或者解开后太大，都一律不装。
- 解决：多半是下载出了错，点「刷新」后再装一次；一直不行就告诉作者。

<a id="err-workshop-mod"></a>

## 工坊里的 mod 装不上

- 原文：「{0}」的许可不允许改编，别人不能给它做 mod
- 英文：The license for “{0}” doesn't allow adaptations, so others can't make mods for it
- 原文：「{0}」的作者不接受别人做的 mod
- 英文：The author of “{0}” doesn't allow mods by others
- 原文：这个 mod 适用「{0}」{1}，你装的是 {2}，先更新那张卡
- 英文：This mod works with “{0}” {1}. You have {2}; update the card first
- 原文：角色卡「{0}」{1}，工坊里找不到了
- 英文：Character card “{0}” {1}, no longer in the Workshop
- 出现在：工坊里 mod 的详情页、安装时
- 原因：mod 只能装在它写明的那张卡、写明的那几个版本上。原卡的许可不允许改编、或者原卡作者声明了不接受别人做的 mod 时，别人做的 mod 装不了（原卡作者自己做的不受限）。原卡从工坊下架了，mod 也装不了。
- 解决：版本不对的，先在「工坊 → 已安装」里把那张卡更新（或退回）到 mod 适用的版本；许可和作者不接受的，只能等原卡作者改主意。

<a id="err-plugin"></a>

## 插件被拦下或装不上

- 原文：插件「{0}」没有声明「{1}」，没有执行
- 英文：The plugin “{0}” didn't declare “{1}”, so this was not done
- 原文：插件「{0}」没有写要连接 {1}，没有连
- 英文：The plugin “{0}” didn't list {1}, so it was not connected
- 原文：这不是 CicaTavern 的插件文件
- 英文：This isn't a CicaTavern plugin file
- 原文：这个插件被工坊标为恶意内容，已经关掉
- 英文：This plugin was marked as malicious by the workshop and has been switched off
- 原文：最多装 {0} 个插件，先卸载几个用不着的
- 英文：At most {0} plugins. Uninstall some you don't use first
- 原文：「{0}」是{1}，不是插件。「{2}」没有动
- 英文：“{0}” is not a plugin but: {1}. “{2}” was left as it is
- 原文：换掉的那一版没有留下备份，撤销不了
- 英文：The replaced version left no backup, so this cannot be undone
- 原文：「{0}」后来又换过一次，这次撤销不了
- 英文：“{0}” has been replaced again since, so this cannot be undone
- 原文：这个插件要 CicaTavern {0} 以上，现在是 {1}：先更新应用
- 英文：This plugin needs CicaTavern {0} or later, and this is {1}. Update the app first
- 原文：插件「{0}」没有声明「{1}」，没有读
- 英文：The plugin “{0}” didn't declare “{1}”, so nothing was read
- 原文：玩家在权限里关掉了插件「{0}」的「{1}」，没有执行
- 英文：The player turned off “{1}” for the plugin “{0}” in its permissions; not done
- 原文：插件「{0}」没有声明这一项
- 英文：The plugin “{0}” did not declare this
- 原文：这一项没有开关：自己发送、调用模型、改写请求在权限里选「允许」或「不允许」，远程代码应用管不到
- 英文：This one has no switch: for sending, calling the model and rewriting requests choose “Allow” or “Don't allow” in its permissions; remote code is beyond the app's control
- 原文：插件「{0}」一分钟内最多朗读 {1} 次
- 英文：The plugin “{0}” can read aloud at most {1} times a minute
- 原文：插件一次最多读 {0} 个字
- 英文：A plugin can read at most {0} characters at a time
- 原文：「{0}」往同一处加的菜单项超过了 {1} 个，多的没有加
- 英文：{0} added more than {1} menu items in one place; the extra ones were left out
- 原文：「{0}」在消息下面挂的内容超过了 {1} 条，先去掉一些
- 英文：{0} has put notes under more than {1} messages; it needs to remove some first
- 原文：「{0}」已经有 {1} 个对话框在等，这个没有弹
- 英文：{0} already has {1} dialogs waiting; this one wasn't shown
- 原文：没有允许插件「{0}」用这个朗读服务
- 英文：The plugin “{0}” isn't allowed to use this voice service
- 出现在：插件运行时（页面下方的提示、错误日志）；设置 → 更多 → 插件 → 从文件安装、从文件更新，替换后点「撤销」
- 原因：插件只能做它清单上写明的事、连写明的地址；它试着做别的，应用会拦下并提示。选的文件不是插件格式时装不上。被工坊标为恶意的插件会被关掉。自己导入的全局脚本要是和插件或插件里的脚本重名，会自动改个名字导入（名字后面加编号），并提示改成了什么。「撤销」只管最近一次替换：之后又换过，或者备份文件被删了，就撤销不了。插件文件里写了最低应用版本（`requires.app`），比它旧的应用不装。
- 解决：没有声明的事插件本来就不该做，一般不用管；经常出现说明插件有问题，可以告诉作者或卸载。写着「在权限里关掉了」的是你自己关的：到 设置 → 更多 → 插件 → 权限… 里打开那一项就行。标为恶意的插件建议卸载。插件太多时先卸载几个。撤销不了时，拿旧版的插件文件点「从文件更新…」换回去，设置照样留着。要更新版本的插件：到 设置 → 更多 → 更新 把应用更新到它写的版本，或者找作者要一个旧版应用能用的版本。
<a id="err-status-map"></a>

## 编辑地图时底图或地点放不进去

- 也叫：地图底图存不上、地图底图读不出来、地点太长
- 原文：底图没有存上：{0}。地点和位置都还在，可以再点「应用」。
- 英文：The picture was not saved: {0}. The places and positions are still here; press Apply again.
- 原文：底图读取失败，先不带图编辑。
- 英文：The picture could not be read; editing without it for now.
- 原文：底图：读取失败（{0}）
- 英文：Picture: could not be read ({0})
- 原文：读不到这张卡的场景图：{0}
- 英文：Could not read this card's scenes: {0}
- 原文：太长放不进（地名最多 40 字，片区最多 16 字）：{0}
- 英文：Too long (a name up to 40 characters, an area up to 16): {0}
- 出现在：修改角色卡 → 状态栏 → 调整样式 → 地图，和它的「编辑地图…」窗口
- 原因：第一条：上传的底图存成这张卡的场景时没成功（后台服务没响应、磁盘满了、这张卡的场景已经有 200 个），冒号后面是具体原因。第二条：选的场景图文件读不出来，多半是文件被删了或坏了。第三、四条：没读到这张卡的场景图清单，多半是后台服务没响应。第五条：粘贴的这几行地名超过 40 字，或者片区超过 16 字。
- 解决：
  1. 摆好的地点和位置都还在，不用重来。第一条按冒号后面的原因处理后再点「应用」；暂时不要图就在「底图…」里选「不用图」。
  2. 第二条：在「底图…」里换一张，或者去「配图与声音 → 场景」重新画、重新上传那张，回来点「重新读取」。
  3. 第三、四条：点「重新读取」。还是不行，关掉应用等一分钟再打开。
  4. 第五条：这几行留在框里，改短后再点「放进地图」。

<a id="err-plugin-storage"></a>

## 插件的分批数据存不进去

- 也叫：插件存储失败、插件数据坏了、数据与容量
- 原文：插件的分批数据文件坏了，没有改动它。可以在插件的「数据与容量」里清空分批数据（坏文件会改名留在原处）
- 英文：This plugin's batch data file is damaged and was left unchanged. You can clear the batch data under the plugin's Data and storage (the damaged file is renamed and kept in place)
- 原文：插件数据已变，请重新读取后再试
- 英文：Plugin data changed. Read again and retry.
- 原文：插件存储已超限：需要 {0}，上限 {1}。请先删除数据或在插件管理里扩容
- 英文：Plugin storage needs {0} units; limit {1}. Delete data or increase storage in plugin settings.
- 原文：插件当前不可用
- 英文：Plugin unavailable
- 原文：插件不可用或对话已切换，请重新打开
- 英文：Plugin unavailable or chat changed. Reopen it.
- 原文：插件存储请求无效或过大，请分批操作
- 英文：Invalid or oversized plugin storage request. Use smaller batches.
- 出现在：插件按对话分批存数据时（插件自己的提示、错误日志）；设置 → 更多 → 插件 → 某个插件的「数据与容量」
- 原因：第一条：这个插件的分批数据文件读不出来（被杀毒软件长时间占着，或者内容坏了）。这时只有分批数据存不了，插件平时存的那份（localStorage）照常。第二条：另一个窗口或设备刚改过这个插件的数据，插件拿着的是旧的。第三条：存的数据加起来超过了这个插件的容量。第四、五条：插件已经关掉或卸载，或者存的时候对话已经切走了。第六条：插件一次存得太多，或者请求的格式不对。
- 解决：第一条到插件的「数据与容量」里点「清空分批数据」：坏文件改名后留在原来的文件夹里，插件从空的重新开始。第二条插件重新读一次就好，一般插件会自己处理。第三条在「数据与容量」里删掉不要的数据，或者按插件的说明扩容。第四、五条重新打开对话或插件。第六条是插件的问题，可以告诉作者。和另一台设备同步过的话（两台都是 4.0.1 或更新），第一条清空以后，下次多端同步会把那边的数据拿回来；第二条也可能是多端同步刚写进来新的，插件重新读一次就好。恢复备份时，对话已经不在的那些行不会恢复。

<a id="err-file-ref-unpacked"></a>

## 作品还没打包（@file）

- 也叫：@file、没打包、导入插件失败、脚本是一行字、创作者工具包打包
- 原文：里面还有没展开的「@file {0}」：先用创作者工具包打包（node tools/cica-workshop.mjs pack <文件夹>），再导入打包出来的 {1}
- 英文：It still has an unexpanded "@file {0}". Pack it with the creator kit first (node tools/cica-workshop.mjs pack <folder>), then import the {1} it makes
- 出现在：导入插件、导入角色卡或文件包、从文件装 mod、发布到工坊时
- 原因：用创作者工具包做作品时，脚本和页面可以先写在单独的文件里，用「@file 路径」指过去；要用创作者工具包打包以后，这些地方才会换成文件的内容。直接拿没打包的文件来导入，脚本就只是「@file …」这一行字，所以应用不收。
- 解决：在作品文件夹外面运行提示里的打包命令，导入（或发布）打包出来的那个文件：插件是 .json，角色卡是 .cicapack，mod 是 .cicamod。

<a id="err-workshop-third-party"></a>

## 第三方源加不上或读不了

- 原文：连不上这个源（{0}）
- 英文：Can't reach this source ({0})
- 原文：钥匙指纹和链接里写的不一样（链接里是 {0}，源是 {1}），可能被人改过，没有添加
- 英文：The key fingerprint differs from the link (link: {0}, source: {1}); it may have been tampered with. Not added
- 原文：这个源的签名变了，可能被人改过。删掉它，确认来源可靠后再重新添加
- 英文：This source's signature changed; it may have been tampered with. Remove it, and add it again only once you've confirmed the source
- 出现在：工坊 → 源 → 添加第三方源，或刷新工坊时
- 原因：连不上是地址不对或网络不通（要以 https:// 开头，走设置里的网络代理）。指纹不一样或签名变了，说明清单不是用你添加时那把钥匙签的：可能维护者换了钥匙，也可能有人冒充。
- 解决：连不上就检查链接和代理；指纹或签名的问题向源的维护者确认，确实是他换了钥匙，就在「源」里删掉这个源、用他给的新链接重新添加。

<a id="err-workshop-bad-source"></a>

## 第三方源被官方标为恶意

- 原文：官方把这个源标为恶意，不能从它安装或更新
- 英文：The official takedown list marks this source as malicious: nothing can be installed or updated from it
- 原文：这个源被官方标为恶意：{0}。不能再从它更新；卡的脚本和插件已关，要用得自己确认后再打开。
- 英文：The official takedown list marks this source as malicious: {0}. Nothing more can be updated from it, and card scripts and plugins from it are off until you turn them on yourself.
- 出现在：从这个源安装或更新时；工坊 → 已安装里从它装的条目下面
- 原因：官方的下架表按钥匙指纹点名了这个第三方源，说明它发过有害的内容。
- 解决：建议在「源」里删掉它。已经从它装的卡、世界书不会被删，卡的脚本和插件被关掉了；确实信得过某一张卡，可以在卡的「⋯」里确认后重新打开脚本。

<a id="err-workshop-comment"></a>

## 工坊的评论发不出去

- 原文：评论里有不允许的词「{0}」，改一下再发
- 英文：The comment contains a word that isn't allowed (“{0}”). Change it and try again
- 原文：你被禁言到 {0}，之前不能发评论
- 英文：You're muted until {0} and can't comment before then
- 原文：同样的评论 24 小时内已经发过了
- 英文：You posted the same comment in the last 24 hours
- 原文：这条评论像是刷屏，没发出去：改一下内容再发
- 英文：This comment looks like spam and wasn't posted. Change it and post again
- 原文：这条评论已经删掉了或不能回复
- 英文：That comment was deleted or can't be replied to
- 原文：只能删自己的评论
- 英文：You can only delete your own comments
- 原文：只能改自己的评论
- 英文：You can only edit your own comments
- 原文：不能给自己的评论点「有用」
- 英文：You can't mark your own comment as helpful
- 出现在：工坊里条目详情的评论区，发表、回复、编辑评论时
- 原因：工坊后端有一张屏蔽词表，含这些词的评论不收；被管理员禁言的身份在期限内不能发评论（最长 7 天）。另外新身份前三天每天最多 5 条、同一个条目一分钟只能发一条，重复的、纯符号的也不收，这几种会提示「操作太频繁」或「疑似刷屏」。
- 解决：改掉提示里的词再发；被禁言的等到期；觉得处理错了，在交流群里找作者。

<a id="err-workshop-report"></a>

## 举报作品没交上去

- 原文：今天已经举报了 5 个作品，明天再来
- 英文：You've reported 5 works today. Try again tomorrow.
- 原文：先选一个举报原因
- 英文：Pick a reason first
- 原文：不能举报自己的作品
- 英文：You can't report your own item
- 原文：不能举报自己的头像
- 英文：You can't report your own avatar
- 原文：先起个昵称再举报：在「我的发布」里填昵称
- 英文：Choose a nickname before reporting: fill it in under My submissions
- 出现在：工坊里作品页面的「举报」小窗，点「提交」时
- 原因：每个工坊账号每天（按协调世界时，也就是北京时间早上 8 点换天）最多举报 5 个不同的作品；再报今天或以前报过的作品不算新的一次。举报原因是必选的。
- 解决：先在小窗里选一个原因再提交；满 5 个就等第二天。同一个作品想补充说明，直接再报一次，会换成新写的说明。

<a id="err-workshop-proposal"></a>

## 提交更新没交上去

- 原文：作者还没为现在这一版登记贡献者：等作者发布下一版之后才能提交
- 英文：the contributors of the current version aren't registered yet: you can hand in an update once the author publishes the next version
- 原文：只有作者在「贡献者」里写了你的工坊短名，你才能提交更新
- 英文：you can hand in updates only if the author lists your workshop handle among the Contributors
- 原文：你已经有 2 份提交在等作者处理：等作者处理，或者撤回一份再交
- 英文：you already have 2 updates waiting for the author: wait for the author, or withdraw one first
- 原文：这个作品还没在官方工坊上架，不能提交更新
- 英文：this work isn't up in the official workshop yet, so updates can't be handed in
- 原文：这个作品还没在官方工坊上架，不能提交更新。
- 英文：This work isn't up in the official workshop yet, so updates can't be handed in.
- 原文：作者已经发布了 {0}：先更新到新版，在新版上重新改
- 英文：the author has published {0}: update to it and make your changes again on the new version
- 原文：新版本号不对，或者和现在的版本一样
- 英文：the new version number is invalid, or the same as the current one
- 原文：文件太大：先导入到本机，再从上面的列表里选
- 英文：The file is too large: import it here first, then pick it from the list above
- 出现在：工坊里作品详情的「共同更新」，以及「提交更新…」小窗点「提交给作者」时
- 原因：只有作者在「贡献者」里写了工坊短名的人能提交；作者发布一版时，工坊才登记这一版的贡献者，所以作者刚加上你、还没发下一版时也交不了。同一个作品最多 2 份在等。交的版本要基于现在上架的那一版，新版本号要更大、没用过。选文件一次最多 25 MB。
- 解决：请作者把你的工坊短名写进「贡献者」并发布下一版；作者发了新版本，就先更新到新版、在新版上重新改；版本号写比现在大的；文件太大就先导入到本机，再在小窗的「本机的作品」里选它。

<a id="err-workshop-proposal-handle"></a>

## 更新提交处理不了

- 原文：找不到这份更新提交：刷新「我的发布」再试
- 英文：this update can't be found: refresh My publications and try again
- 原文：这份提交已经处理过了（采纳、婉拒、过时或撤回）：刷新看看
- 英文：this update has already ended (adopted, declined, outdated or withdrawn): refresh to see
- 原文：这份更新提交已经结束（撤回或过时了），不能再采纳：照常发布就是作者自己的新版本
- 英文：this update has ended (withdrawn or outdated) and can't be adopted anymore: publishing now makes it your own new version
- 原文：官方工坊里找不到这个作品（可能还没刷新到）
- 英文：this work isn't in the official workshop (maybe not refreshed yet)
- 原文：读不出其中一个文件，不能逐行对照：装到本机看看
- 英文：one of the files can't be read, so they can't be compared line by line: install it here to look
- 原文：这种文件不能逐行对照：装到本机看看
- 英文：this kind of file can't be compared line by line: install it here to look
- 原文：太长了，不能逐行对照：装到本机看看
- 英文：Too long to compare line by line: install it here to look
- 出现在：工坊 → 我的发布 → 更新提交，点「看改了什么」「装到本机看看」「采纳并发布…」，或者发布采纳的版本时
- 原因：对方刚撤回、你先发了新版本让它过时了，或者在别的设备上已经处理过；看差异和装到本机要从官方工坊取现在上架的版本，工坊目录还没刷新时找不到；文件读不出来或太长时不逐行对照。
- 解决：关掉工坊再打开，刷新「我的发布」；找不到作品就先在「浏览」里刷新一下工坊；不能逐行对照的，点「装到本机看看」自己看。提交已经结束的，照常发布就是你自己的新版本，不会标「已采纳」。

<a id="err-shared-styles"></a>

## 配色、主题、外观或题材包读不进来

- 原文：题材包格式不对，或没有可用的设置。
- 英文：The genre pack is malformed or has no usable settings.
- 原文：配色的背景图太大（最多 12MB）
- 英文：The palette's backdrop is too large (12 MB at most)
- 原文：主题里的图「{0}」太大（最多 {1} MB）
- 英文：The theme’s picture “{0}” is too large (at most {1} MB)
- 原文：主题里的图加起来太大（最多 {0} MB）
- 英文：The theme’s pictures are too large together (at most {0} MB)
- 原文：没能读到我的题材包，可以关掉这个窗口再打开。
- 英文：Couldn't read your genre packs. Close this window and open it again.
- 出现在：主题 → 我的配色、主题 → 我的主题、定制外观 → 外观库、游戏规则 → 题材包里「从文件读进来」，或从工坊安装这几种时
- 原因：文件不是 CicaTavern 导出的配色、主题、状态栏外观或题材包，或者里面没有能用的内容（配色要浅色深色各 12 个颜色，主题要有「界面」或「视觉小说」里的一样，外观要有样式，题材包至少要有一样设置）；配色带的背景图超过 12 MB；主题的背景图每张最大 5 MB，边框图每张最大 1 MB，加起来最大 14 MB。读不到我的题材包，多半是刚更新完、后台还没准备好。
- 解决：用对方从 CicaTavern 里「导出」的文件；背景图先缩小再存进配色；读不到题材包就关掉规则窗口再打开。

<a id="err-theme-agent"></a>

## agent 连不上主题，或截不了图

- 也叫：agent 连接失败、agent 改不了主题、连接断开了、截图失败
- 原文：口令不对，或者玩家已经断开了连接
- 英文：The token is wrong, or the player has disconnected
- 原文：连接已经断开
- 英文：The connection is closed
- 原文：只能由这台电脑上的 agent 连接
- 英文：Only an agent on this computer can connect
- 原文：这个平台上不能连接 agent
- 英文：Agents cannot be connected on this platform
- 原文：主题编辑器的窗口没有回应：请玩家看看窗口是不是还开着
- 英文：The theme window is not answering: ask the player whether it is still open
- 原文：截图没有等到：请玩家把主题编辑器的窗口切到前面，再试一次
- 英文：The picture did not come: ask the player to bring the theme window to the front, then try again
- 原文：没能截图：{0}
- 英文：The picture could not be taken: {0}
- 出现在：agent 改主题时的回答里
- 原因：口令只在这一次连接里有用：点了「断开」、关了主题编辑器的窗口、又重新连了一次或重启了应用，旧口令就失效。截图是编辑器的窗口画的，窗口关了或被系统暂停就画不出来。agent 装在别的电脑上、或在浏览器里运行的，也连不上；安卓应用里没有这个功能。
- 解决：在做一套主题的窗口里重新点「连接 agent…」，把新的连接说明复制给 agent。截不了图时把那个窗口切到前面再让它试。见[让 agent 来改主题](looks.md#theme-agent)。

<a id="err-workshop-attach"></a>

## 装好了但没挂到卡上

- 原文：已安装「{0}」，但没能挂到卡上。
- 英文：Installed "{0}", but it couldn't be put on the cards.
- 原文：装好了，但它要用的世界书或正则集没能挂到「{0}」上：在「已安装」里再挂。
- 英文：Installed, but the world books or regex sets it uses couldn't be put on "{0}": put them on in Installed.
- 出现在：从工坊安装世界书或正则集时，在预览页勾了「挂到哪些卡上」；安装角色卡时，它要用的世界书、正则集默认挂到这张卡上
- 原因：东西已经装好了，只是挂到卡上这一步没成功，多半是装的同时卡被删了或改了，或者后台刚好忙。
- 解决：点提示里的「挂到卡上…」再选一次；提示关掉了就到 工坊 → 已安装，在它那一行点「挂到卡上…」。见[工坊](workshop.md#workshop)。

<a id="err-plugin-overlay"></a>

## 插件悬浮窗无法打开

- 原文：没能打开插件悬浮窗，请重新打开插件后再试。
- 英文：Could not open the overlay. Turn the plugin off and on again.
- 原因：页面未能读取，或者应用后台版本过旧。
- 解决：在 设置 → 更多 → 插件 里把它关掉再打开。还不行就完全退出应用再启动，确认应用版本支持悬浮窗。

<a id="err-workshop-plugin-trust"></a>

## 插件信任设置没保存

- 原文：插件信任记录损坏，已保留原件并清空信任选择。请核对插件后重新选择。
- 英文：Plugin trust records were damaged. The original was kept and trust choices were cleared. Check the plugins before choosing again.
- 原文：没能保存插件信任设置，请重新打开插件设置核对后再试。
- 英文：Could not save plugin trust. Reopen plugin settings to check it and try again.
- 原因：本机插件信任记录损坏、保存时本机服务暂不可用、设备写入失败，或插件已更新。
- 解决：等应用恢复连接，确认手机存储空间足够，重新打开「设置 → 更多 → 插件」核对。若插件刚更新，请核对新版来源和权限。收回失败时不要假定已生效。

<a id="err-workshop-trust-blocked"></a>

## 工坊来的正则不能信任

- 原文：工坊已将这个文件标记为恶意，不能信任。
- 英文：The workshop marked this file as malicious. It cannot be trusted.
- 原文：工坊把它标为恶意，不能信任：它拼出或改过的界面一直不运行脚本。
- 英文：The workshop marked this as malicious, so it cannot be trusted: the pages it builds or changes never run scripts.
- 原文：没能读到工坊的下架记录，暂时不能信任：它拼出或改过的界面先不运行脚本。
- 英文：The workshop's takedown records could not be read, so this cannot be trusted for now: the pages it builds or changes don't run scripts.
- 原文：安全记录损坏，工坊装的正则集、预设和插件先不能信任：它们拼出或改过的界面先不运行脚本。点「重新整理」按现在能查到的重建记录。
- 英文：The safety record is damaged, so regex sets, presets and plugins from the workshop cannot be trusted for now: the pages they build or change don't run scripts. Click "Rebuild" to rebuild it from what can be checked now.
- 原文：安全记录损坏，工坊装的正则集、预设和插件先不能信任。
- 英文：The safety record is damaged, so regex sets, presets and plugins from the workshop cannot be trusted for now.
- 原文：坏掉的记录没能另存一份（{0}），没有重新整理
- 英文：The damaged record could not be saved aside ({0}), so it was not rebuilt.
- 原文：恶意文件的记录现在读不了（{0}），稍后再试
- 英文：The record of malicious files can't be read right now ({0}). Try again later.
- 原文：没能重新整理，稍后再试
- 英文：Couldn't rebuild it. Try again later.
- 原文：成人内容已关闭：它来自成人源，拼出或改过的界面先不运行脚本。
- 英文：Adult content is turned off: this came from the adult source, so the pages it builds or changes don't run scripts for now.
- 原文：深渊区已关闭：它来自深渊区，拼出或改过的界面先不运行脚本。在「源」里开启深渊区后恢复。
- 英文：The Abyss is turned off: this came from it, so the pages it builds or changes don't run scripts for now. They run again once you turn on the Abyss in Sources.
- 原文：深渊区已关闭：这张卡来自深渊区，它的脚本先不运行。在工坊的「源」里开启深渊区后恢复。
- 英文：The Abyss is turned off: this card comes from it, so its scripts don't run for now. They run again once you turn on the Abyss in the workshop's Sources.
- 原文：成人内容已关闭：这张卡是成人内容，它的脚本先不运行。在工坊的设置里打开成人内容后恢复。
- 英文：Adult content is turned off: this card is adult content, so its scripts don't run for now. They run again once you turn on adult content in the workshop's settings.
- 原文：它来自的源的清单没读到，先关着：读到之前不能信任，它拼出或改过的界面先不运行脚本。
- 英文：The list of the source it came from could not be read, so it stays held: it cannot be trusted until the list is read, and the pages it builds or changes don't run scripts.
- 出现在：设置 → 写作 → 正则里正则集或副本的「工坊」小卡片、预设页、设置 → 更多 → 插件、工坊 → 已安装
- 原因：第一条：这个正则集、预设或插件（或者复制出来的正则所来自的那个文件）被工坊当恶意内容下架了，或者来自被官方标为恶意的源；以前点过的信任在所有设备上都不再算数。第二条：应用一时没读到工坊的下架记录（多半是刚启动、后台还没准备好），为了安全先都按没信任处理。第三条：它来自的那个源的清单现在读不到也验不过（比如清了缓存又连不上，或者那个源已经移除），不知道它有没有被下架，先按没信任处理。
- 解决：第一条不用处理，被标恶意的东西建议在 工坊 → 已安装 里删掉。「安全记录损坏」点提示里的「重新整理」（记录读得出来时不用整理，也整理不了；坏掉的那两份会先另存一份，另存不了就不整理；记录一时读不了（比如被杀毒软件占着）不算坏，稍后再试）；角色卡脚本和插件本身的开关不看这份记录，被标恶意的照样关着；「成人内容已关闭」到 工坊 的设置里打开成人内容，或者就让它关着；「深渊区已关闭」：深渊区暂未开放，开放以后在 工坊 →「源」里开启深渊区就恢复，装着的东西和存的数据都还在。第二、三条关掉窗口再打开，或者切到别的窗口再切回来，读到记录或清单后就恢复；第三条也可以在工坊里点「刷新」。见[工坊](workshop.md#workshop)。

<a id="err-plugin-tidy"></a>

## 插件无法整理记忆

- 原文：当前对话模型不可用，请重新选择对话模型
- 英文：The current chat model is unavailable. Select a chat model again.
- 原文：所选整理模型调用失败，请检查模型设置。未重试或改用其他模型
- 英文：The selected memory model failed. Check its settings. No retry or model switch was attempted.
- 原文：读取插件数据失败，本轮未调用它的请求钩子
- 英文：Could not read plugin data. Its request hook was skipped this turn.
- 原文：内置长期记忆已开启，已暂停插件整理
- 英文：Built-in long-term memory is on. Plugin tidying is paused.
- 原文：整理结果截断，未重试。请提高输出上限或缩小轮次范围
- 英文：The result was cut short. Increase the output limit or select fewer turns. No retry was attempted.
- 原文：整理模型思考耗尽输出上限，未写出正文。请关闭思考或提高输出上限，未重试
- 英文：Reasoning used the entire output allowance. Turn reasoning off or increase the limit. No retry was attempted.
- 原文：整理模型返回空回复，没有返回正文，未重试
- 英文：The memory model returned no text. No retry was attempted.
- 出现在：使用记忆插件整理选定的对话或发送消息时
- 原因：模型不可用、输出达到上限、内置长期记忆仍在运行，或插件暂时读不到数据。
- 解决：先核对模型设置、插件授权和内置长期记忆开关。需要时到记忆簿底部选择整理模型。输出超限可缩小范围或调整上限。核对已保存的条目后再试，以免重复调用。

<a id="err-card-assets"></a>

## 素材包或插画无法载入

- 原文：服务器素材清单无效，请联系作者检查文件。
- 英文：Invalid remote asset manifest. Ask the author to check the file.
- 原文：素材下载失败：{0}
- 英文：Asset download failed: {0}
- 原文：插画暂时无法加载
- 英文：Illustration unavailable
- 出现在：检查或下载角色卡素材、查看共鸣画册时
- 原因：作者的素材清单或文件不完整、网络中断，或当前卡没有相应插画。
- 解决：先检查素材站是否可访问和本机剩余空间，再从卡片菜单重新检查素材。已下载的完整文件可以复用。仍提示清单无效时，请作者核对清单和文件。

<a id="err-extension-install"></a>

## 扩展装不上

- 也叫：.cicaext 装不上、扩展安装失败、没能存下现在的样子、仍然安装
- 原文：这不是扩展文件：里面没有 manifest.json，或者它不是扩展的
- 英文：This is not an extension file: it has no manifest.json, or one that is not an extension's
- 原文：这个文件不能装：里面有一个不能用的路径「{0}」
- 英文：This file cannot be installed: it has a path that cannot be used, "{0}"
- 原文：这个扩展解开后太大（最多 {0} MB、{1} 个文件）
- 英文：This extension is too large once unpacked (at most {0} MB and {1} files)
- 原文：「{0}」要 CicaTavern {1} 或更新的版本，这边是 {2}
- 英文："{0}" needs CicaTavern {1} or newer; this is {2}
- 原文：没能存下现在的样子：{0}
- 英文：Could not save how things are now: {0}
- 原文：{0}。仍然安装的话，以后就不能退回到装它之前。
- 英文：{0}. If you install it anyway, you cannot go back to before it later.
- 原文：「{0}」是扩展，这个版本的应用不能装扩展
- 英文："{0}" is an extension, and this version of the app cannot install extensions
- 原文：它没在这一版上测过，可能有些地方不对。
- 英文：It has not been tested on this version, so something may be off.
- 原文：这个版本的应用不能装扩展
- 英文：This version of the app cannot install extensions
- 原文：{0}。仍然更新的话，以后就不能退回到更新它之前。要继续吗？
- 英文：{0}. If you update anyway, you cannot go back to before the update later. Go on?
- 原文：第三方源里的扩展没有人替你读过代码，不能从工坊安装。信得过作者的话，向他要 .cicaext 文件自己装
- 英文：Nobody has read the code of extensions in third-party sources for you, so they cannot be installed from the Workshop. If you trust the author, ask them for the .cicaext file and install it yourself
- 出现在：把 .cicaext 拖进窗口，在 设置 → 更多 → 扩展 里安装、更新，或者从工坊安装、更新扩展时
- 原因：文件不是扩展、没传完整，或者要更新版本的应用；iPhone 版不能装扩展。第三方源没有人替你审核，那里的扩展不能从工坊装。「没能存下现在的样子」是装之前的快照没存成，多半是磁盘空间不够。
- 解决：文件的问题找作者要一份完整的；要更新版本的先更新应用；快照没存成就腾出磁盘空间再装，也可以点「仍然安装」，但以后不能退回到装它之前。

<a id="err-addon"></a>

## 官方附加包装不上或用不了

- 也叫：.cicaaddon 装不上、补丁装不上、附加包没能启动、附加包停用了
- 原文：这个附加包不是 CicaTavern 官方发布的，或者文件被改过，不能安装。到官方发布页重新下载。
- 英文：This add-on wasn't published by CicaTavern, or the file was changed, so it can't be installed. Download it again from the official releases page.
- 原文：这不是官方附加包的文件，或者没有下载完整
- 英文：This isn't an official add-on file, or it didn't download completely
- 原文：这个附加包要更新版本的 CicaTavern，先更新应用
- 英文：This add-on needs a newer CicaTavern. Update the app first
- 原文：这个附加包是给旧版 CicaTavern 做的，到官方发布页下载新的
- 英文：This add-on was made for an older CicaTavern. Download the new one from the official releases page
- 原文：这个附加包不能在这台电脑的系统上用
- 英文：This add-on doesn't work on this computer's system
- 原文：「{0}」是官方附加包，只有电脑上的 CicaTavern 能装
- 英文："{0}" is an official add-on. Only CicaTavern on a computer can install it
- 原文：附加包只能在运行 CicaTavern 的电脑上安装和改动
- 英文：Add-ons can only be installed or changed on the computer running CicaTavern
- 原文：附加包「{0}」和供应商「{1}」用了同一个编号「{2}」，请在「模型供应商」里给供应商换个名字重新添加，再删除原来的供应商
- 英文：The add-on "{0}" and the provider "{1}" share the ID "{2}". In "Model providers", add the provider again under a different name, then delete the original provider
- 原文：卸载了附加包「{0}」，但它用的程序里还有 {1} 个会话没能删除。
- 英文：Uninstalled the add-on "{0}", but {1} of its sessions couldn't be deleted from the program it uses.
- 原文：附加包「{0}」停用了：到 设置 → 更多 → 官方附加包 里打开它，或者换一个模型
- 英文：The add-on "{0}" is off: turn it on in Settings → More → Official add-ons, or pick another model
- 原文：附加包「{0}」已经卸载，换一个模型再试
- 英文：The add-on "{0}" was uninstalled. Pick another model and try again
- 原文：附加包「{0}」现在用不了：{1}
- 英文：The add-on "{0}" can't be used now: {1}
- 原文：没能启动：{0}
- 英文：It couldn't start: {0}
- 原文：新的这一版没能启动，还用原来的：{0}
- 英文：This new version couldn't start, so the one you had is still in use: {0}
- 原文：你自己添加的一个供应商占用了它的编号「{0}」，先在「模型供应商」里删掉那个，再点「重新检查」
- 英文：A provider you added uses its id "{0}". Delete that one in "Model providers", then press "Check again"
- 原文：附加包的文件不见了，重新安装一次
- 英文：The add-on's file is gone. Install it again
- 原文：附加包的文件不对，重新安装一次
- 英文：The add-on's file isn't the right one. Install it again
- 原文：正在写回复，等它写完再改附加包
- 英文：A reply is being written. Change add-ons once it's done
- 出现在：把 .cicaaddon 拖进窗口，或在 设置 → 更多 → 官方附加包 里安装、开关、卸载时；对话选的是附加包的模型，它却没开着时（4.1.0 起）
- 原因：文件不是从官方发布页下载的、没下完整，或者和你的应用版本、系统对不上；附加包停用、卸载了，或者它要用的程序没准备好。
- 解决：到官方发布页重新下载，和应用版本对不上的按提示更新应用或附加包。对话用不了它的模型时，打开 设置 → 更多 → 官方附加包，照它下面写的补好，点「重新检查」；不想用了就在对话里换一个模型。编号和供应商相同时，只改供应商的显示名没有用：用新名字另加一个，能用了再删掉旧的，回到附加包点「重新检查」。卸载后还有会话没删掉的，到附加包用的那个程序里自己删。

<a id="err-plugin-background-net"></a>

## 插件的后台任务连不上网

- 原文：{0} 指向这台电脑、局域网或保留的地址，或者查不到它实际指向哪里，后台任务不能连
- 英文：{0} leads to this computer, your local network or a reserved address, or where it leads can't be told: background tasks can't connect to it
- 原文：{0} 用了不支持的压缩方式：{1}
- 英文：{0} used an unsupported compression: {1}
- 出现在：插件的后台任务联网时（4.0.1 起）
- 原因：后台任务只能连插件写明的网址，而且要是公网上的；指向你电脑或家里局域网的一律不连。第二条是对方服务器回答的格式应用读不了。
- 解决：不影响聊天。把这句话告诉插件作者，让他换一个网址；网址没错却查不到时，检查这台设备的网络和代理。

<a id="err-plugin-background"></a>

## 错误日志里：插件的后台任务没做完

- 原文：连续计算超过 {0} 秒，被打断了：把活分成几段，中间 await 一下
- 英文：it computed for over {0} s in one go and was cut off: split the work up, with an await in between
- 原文：超过 {0} 分钟没有做完，停下了
- 英文：not done after {0} minutes, so it was stopped
- 原文：剧情已经不在这个任务开始时的那条回复上了，没有改
- 英文：The story is no longer on the reply this task began with. Nothing was changed.
- 原文：后台任务的脚本不能引用别的模块（{0}）
- 英文：A background task's script can't import other modules ({0})
- 原文：后台任务的进度没有存上：{0}
- 英文：How far the background tasks got wasn't saved: {0}
- 出现在：设置 → 更多 → 错误日志，写着「插件「…」的后台任务「…」」；设置 → 更多 → 插件 → 展开插件 →「后台任务」（4.0.1 起）
- 原因：插件在后台做的事没做成。前两条是它算得太久或卡住了；第三条是它做到一半，你换了版本或分支，为了不写错地方就没写；第四条是插件写法不对；最后一条多半是磁盘满了。
- 解决：不影响聊天，回复照常。没做成的不会马上重试，到下一次再接着做；想马上再试，在插件的「后台任务」里点「现在跑一次」。总出现就把这句话告诉插件作者，不想让它在后台运行，就在插件的「权限…」里关掉「后台任务」。磁盘满了先腾出空间。

<a id="err-extension-malicious"></a>

## 扩展被标为恶意

- 也叫：扩展打不开开关、扩展被停用、恶意扩展、不能安装这个扩展
- 原文：「{0}」的这个文件被工坊标为恶意，不能安装。{1}
- 英文：The Workshop named this file of "{0}" malicious. It cannot be installed. {1}
- 原文：「{0}」被工坊标为恶意，不能再打开
- 英文：The Workshop named "{0}" malicious. It cannot be switched on
- 原文：工坊把它标为恶意，已在每台设备上停用，不能再打开。
- 英文：The Workshop named it malicious. It is off on every device and cannot be switched on.
- 原文：因为被标为恶意，已在每台设备上停用，不能再打开。
- 英文：It was named malicious, so it is off on every device and cannot be switched on.
- 原文：它在每台设备上都停用了，不能再打开。
- 英文：It is off on every device and cannot be switched on again.
- 出现在：打开应用、刷新工坊时弹出的提示；设置 → 更多 → 扩展；工坊 → 已安装；安装扩展文件时
- 原因：工坊发现这个扩展是恶意的，把它写进了下架名单。从文件装的，和名单上是同一个文件也算。
- 解决：刷新页面；到供应商的网站换掉 API 密钥，再填新的；需要的话点「退回…」回到装它之前。详见功能里的「被标为恶意的扩展」。

<a id="err-extension-publish"></a>

## 发布扩展时被拦下

- 也叫：扩展投不了稿、access 没写、hosts 没写、release 太小、扩展编号被占用
- 原文：hosts 里有写得不对的地址：{0}。要写成 example.com 这样
- 英文：hosts has addresses that are not written right: {0}. Write them like example.com
- 原文：这个文件的编号是「{0}」，发布过的是「{1}」：更新时编号不能变
- 英文：This file's id is "{0}", and the one published is "{1}": an update must keep the id
- 原文：扩展编号「{0}」已经是工坊里另一个作品的：在 manifest.json 里换一个 id
- 英文：The extension id "{0}" already belongs to another item in the Workshop: use another id in manifest.json
- 原文：从网上加载代码：{0}
- 英文：Loads code from the web: {0}
- 出现在：创意工坊 → 发布 → 扩展，检查、选文件和提交时
- 原因：`manifest.json` 里的内容不合要求，或者代码要从网上加载别的代码。冒号后面写着在哪个文件第几行。
- 解决：地址只写域名，不带 https 和后面的路径；更新时 `id` 不变、`release` 改大；编号被占了就换一个；从网上加载的脚本下载下来放进包里。改好重新打包，再选一次文件。

<a id="err-extension-failed"></a>

## 扩展没能启动或出错

- 也叫：扩展报错、扩展不起作用、上次带扩展启动没成功
- 原文：扩展「{0}」没能启动：{1}
- 英文：The extension "{0}" could not start: {1}
- 原文：扩展「{0}」处理这条消息时出错，照原来的文字发了
- 英文：The extension "{0}" failed on this message, so it was sent as you typed it
- 原文：{0} 出错：{1}
- 英文：Error at {0}: {1}
- 原文：上次带扩展启动没成功，这次先没带。
- 英文：The last start with extensions did not work, so they were left out this time.
- 原文：页面好像被扩展弄坏了，设置点不到。
- 英文：An extension seems to have broken the page: the settings cannot be reached.
- 出现在：打开应用、发送消息时，或 设置 → 更多 → 扩展 里那个扩展的名字下面
- 原因：扩展自己的代码出错，或者应用更新后它找的东西变了。应用和你的对话不受影响。
- 解决：看作者有没有新版，有就把新文件拖进窗口更新；没有就先停用它。把 设置 → 更多 → 错误日志 导出来发给作者，里面标着是哪个扩展。页面打不开时关掉应用再打开，这次不带扩展。

<a id="err-extension-back"></a>

## 扩展没能全部退回

- 也叫：退回失败、退回不完整、仍然退回
- 原文：当时有 {0} 样没能存下，退回时不会动它们：{1}
- 英文：{0} could not be saved then and will be left alone: {1}
- 原文：{0} 样没能退回，还是现在的样子：{1}
- 英文：{0} could not be put back and stay as they are now: {1}
- 原文：{0} 段对话的角色卡已经不在了，没有放回来：{1}
- 英文：{0} chats were not put back because their card is gone: {1}
- 原文：这些供应商的地址变过或者删过，密钥要重新填：{0}
- 英文：These providers had their address changed or were deleted, so enter their keys again: {0}
- 原文：仍然退回（之后不能撤销）
- 英文：Go back anyway (cannot be undone)
- 原文：正在写回复，等它写完再退回
- 英文：A reply is being written. Go back once it is done
- 出现在：设置 → 更多 → 扩展 →「退回…」
- 原因：装扩展时有的对话读不出来或太大，没存进快照；或者退回时那段对话正在写回复；或者磁盘满了，没能先存下现在的样子。
- 解决：等回复写完、腾出磁盘空间，再点一次「退回…」。没退回的保持现在的样子，不会丢。供应商到 设置 → 模型 → 模型供应商 里重新填密钥。
