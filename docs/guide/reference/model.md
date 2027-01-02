# 接上模型：功能详解

[← 全部功能](README.md) · [更新公告](updates.md) · [GitHub 仓库](https://github.com/Shikasar7/CicaTavern)

选哪一家，Key 怎么填，连不上怎么查。

- [添加模型供应商](#provider-add)
- [供应商模板一览](#provider-templates)
- [填 API Key](#provider-api-key)
- [从接口获取模型列表（测试连接）](#provider-model-list)
- [哪些模型能看图](#provider-model-pictures)
- [默认模型](#model-default)
- [思考和努力程度](#model-thinking)
- [接口类型和 Base URL](#provider-api-type)
- [供应商的网络：直连还是走代理](#provider-network)
- [最大输出 token（回复被截断）](#provider-max-tokens)
- [供应商的高级选项](#provider-advanced)
- [传输方式：不用流式](#provider-stream)
- [缓存保留时长（Anthropic 接口）](#provider-cache-ttl)
- [导出供应商（含密钥）](#provider-export)
- [导入供应商](#provider-import)
- [DeepSeek](#provider-deepseek)
- [OpenRouter](#provider-openrouter)
- [Anthropic（Claude 官方 API）](#provider-anthropic)
- [OpenAI](#provider-openai)
- [用 ChatGPT 会员登录聊天](#provider-chatgpt-plan)
- [ChatGPT 会员额度的三个开关](#chatgpt-plan-switches)
- [ChatGPT 会员额度不能做什么](#chatgpt-plan-limits)
- [退出 ChatGPT 登录、换账号、断开](#chatgpt-plan-sign-out)
- [官方附加包](#official-addons)
- [Gemini API（AI Studio）](#provider-gemini)
- [Gemini Agent Platform（原 Vertex AI）](#provider-gemini-agent-platform)
- [Kimi（月之暗面）](#provider-kimi)
- [智谱 GLM](#provider-zhipu)
- [通义千问](#provider-qwen)
- [硅基流动](#provider-siliconflow)
- [火山方舟 Agent Plan](#provider-volcengine)
- [xAI Grok](#provider-grok)
- [本机 Ollama 和 LM Studio](#provider-ollama)
- [中转站（第三方 API）](#provider-relay)
- [能不能用 Claude 订阅（Pro / Max）](#provider-claude-subscription)
- [哪些供应商能命中缓存](#prompt-cache-providers)
- [网络代理](#proxy-settings)
- [「现在走 …」是什么意思](#proxy-status)
- [哪些请求走代理](#proxy-scope)
- [安卓版怎么用代理](#proxy-android)

<a id="provider-add"></a>

## 添加模型供应商

- 也叫：接 API、填 API、加 API Key、配置模型、添加接口、新建供应商、provider、第一次用
- 在哪：设置 → 模型 → 模型供应商 → 添加；对话顶栏的模型选择 → 管理模型供应商…；设置 → 模型 → 默认模型 → 供应商
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

![「新供应商」：在「从模板开始」里选一家，地址和模型就填好了](../../../docs/guide/img/provider-templates.webp)

CicaTavern 用你自己的模型 API 跑剧情，第一次用要先加一个供应商：

1. 打开「模型供应商」窗口，点右上角「添加」。
2. 在「从模板开始」里点一家（DeepSeek、OpenRouter、Anthropic 等）：地址、接口类型、网络和常用模型自动填好，只差 API Key。没有模板的服务（比如中转站）自己填名称、接口类型、Base URL 和模型。
3. 把 Key 粘贴进「API Key」，点「从接口获取模型列表」检查连接，顺便挑模型。
4. 点「添加」，提示「已添加，模型选择里出现了「…」这一组」。
5. 到「设置 → 模型 → 默认模型」选一个模型，就能开始对话了。

有 ChatGPT 会员、在电脑上玩的，也可以不填 Key：点左边的「ChatGPT 会员」登录，见「用 ChatGPT 会员登录聊天」（4.0.0 起）。

以后点列表里的供应商就能修改（Key 留空表示不改；换了地址要重新填），「删除」前会问一句：用它的对话会提示换模型，已经写好的剧情不受影响。列表上标「缺密钥」的是还没填 Key 的。顶栏的模型选择要打开一个对话后才出现，还没有对话时从「设置」进。

<a id="provider-templates"></a>

## 供应商模板一览

- 也叫：支持哪些模型、支持哪些 API、能接哪些、模板、内置供应商、注册账号、创建 API Key
- 在哪：设置 → 模型 → 模型供应商 → 添加 → 从模板开始
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

模板有：Anthropic、OpenAI、DeepSeek、Gemini API、Gemini Agent Platform、OpenRouter、OpenRouter · Claude、Kimi、智谱 GLM、通义千问、硅基流动、火山方舟 Agent Plan、xAI Grok、本机 Ollama。第一个「自定义」是空表。点一个就填好名称、接口类型、Base URL、网络（国内服务直连，海外服务跟随代理）和几个常用模型，下面有一段说明。

API Key 下面有「注册账号 ↗」「创建 API Key ↗」（本地工具是「下载 ↗」），直接跳到这家的官网和密钥页，还没有 API 的人可以先去注册（1.7.0 起）。已经添加的供应商只要地址和模板一样，也会显示这些链接。

模型 ID 更新得很快，填好 Key 后点「从接口获取模型列表」核对一遍。不在模板里的服务，只要是 OpenAI 兼容、OpenAI Responses 或 Anthropic Messages 三种接口之一，都能手动添加，比如中转站、LM Studio：点「自定义」清空成一张空表（接口类型默认 OpenAI 兼容），名称自己起，下面写着每一项怎么填。

<a id="provider-api-key"></a>

## 填 API Key

- 也叫：密钥、key、令牌、sk-、API 密钥、换 key、删 key、缺密钥、环境变量
- 在哪：设置 → 模型 → 模型供应商 → API Key
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

把服务商控制台里创建的 Key 粘贴进「API Key」，中间不能有空格或换行。保存后页面上只看得到末四位（「已保存（…），留空不改」）；要换就粘贴新的，要删就勾「清除已保存的密钥」。改了 Base URL 的域名、端口或 http / https 时，原来的 Key 不会带到新地址，输入框下面会提示重新填：不填就保存，原来的 Key 会删掉；还没保存时改回原来的地址，就照旧用它。只改后面的路径不受影响。也可以不填 Key，在「或者读取环境变量」里写一个变量名（例如 DEEPSEEK_API_KEY）；酒馆进程里没有这个变量时会提示。

密钥只存在这台设备数据目录的 providers.json 里（明文），不会传回页面，也不会发给开发者。本机或局域网里的模型服务（Ollama、LM Studio 等）可以不填。列表里标「缺密钥」的供应商还不能用。

Gemini Agent Platform 还可以用 JSON 凭据代替 Key，见那个模板的说明。

<a id="provider-model-list"></a>

## 从接口获取模型列表（测试连接）

- 也叫：测试连接、测试 API、测 key、检查 key、拉取模型、获取模型、模型列表、fetch models、连通性、模型 ID
- 在哪：设置 → 模型 → 模型供应商 → 从接口获取模型列表
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

![填好的供应商；「从接口获取模型列表」在模型框的右上角](../../../docs/guide/img/provider-form.webp)

供应商窗口没有单独的「测试」按钮：「从接口获取模型列表」就是检查连接。它向对方要模型列表，不调用模型、不花钱，用的是表单里还没保存的地址和 Key。成功时提示「连接正常，拿到 N 个模型」，下面列出所有模型，可以筛选，点一下加入或移出；「全选」「全不选」（4.0.0 起）一次加入或移出筛选出来的全部；对方不列模型时提示手动填写 ID。失败时会说是 Key 无效或没权限、地址不对（404）、限流，还是连不上（检查 Base URL、网络和代理）。

修改「模型」框后点「保存」，当前页面里已打开的模型下拉框会一起更新，不用重开窗口。旧草稿或对话原来选中的模型如果被移除了，会标为「不可用」，请手动换一个；重新加回同一个供应商下的同一 ID 就能恢复显示。「从接口获取模型列表」只供挑选，不会用接口返回的列表覆盖本地配置。

「模型」框每行一个模型 ID，要换显示名写成「ID = 显示名」，至少填一个。火山方舟 Agent Plan 的地址不提供模型列表，照控制台写的 ID 填。能列出模型只说明地址和 Key 没问题，某个模型能不能用，选它发一轮试试。列表里写了上下文长度的，会记下来给上下文压缩用。

<a id="provider-model-pictures"></a>

## 哪些模型能看图

- 也叫：能看图、看不了图、识图、多模态、视觉模型、自动、vision
- 在哪：设置 → 模型 → 模型供应商 → 「模型」框下面的「哪些模型能看图」
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：4.0.0 起

每个模型一行，选「自动」「能看图」或「看不了图」，改完点「保存」。发图片的按钮按它决定能不能点。

- 「自动」：供应商的模型列表里写了就照它的（OpenRouter、Mistral 会写），没写就在第一次发图时试一次。对方说不收图片，就记住这个模型看不了图，之后不再白发。
- 记错了（比如供应商后来支持了，或者中转换了线路），在这里改成「能看图」。
- 记住的结果每台设备各记各的，你自己选的跟着供应商设置走。

<a id="model-default"></a>

## 默认模型

- 也叫：选模型、换模型、默认 API、用哪个模型、没选模型、model
- 在哪：设置 → 模型 → 默认模型
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

![设置里的「默认模型」](../../../docs/guide/img/default-model.webp)

「默认模型（新对话和没单独选模型的对话用它）」：下拉框按供应商分组，列出你在「模型供应商」里添加的所有模型。还没添加供应商时是空的，旁边的「供应商」按钮可以直接去添加；没选的话，设置菜单这一行标着「没选模型」。

改了随时生效，下一轮就用新模型。对话顶栏的模型选择写着「默认（…）」的对话也会跟着换；缓存按模型区分，这些对话下一轮要重新写一次缓存，那一轮慢一点、贵一点。只想让某一个对话用别的模型，在对话顶栏的模型选择里换，见「给这个对话换模型」。

同一页还有「思考」「努力程度」和「显示模型的思考过程」，分别见「思考和努力程度」「显示模型的思考过程」。

<a id="model-thinking"></a>

## 思考和努力程度

- 也叫：thinking、推理、reasoning、effort、深度思考、关掉思考、关不掉思考、强制思考、本地模型思考、推理强度、思考档位
- 在哪：设置 → 模型 → 默认模型 → 思考 / 努力程度
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

「思考」有「关闭（最快）」和「自适应」两档，默认关闭。它只管 Anthropic 接口的 Claude 模型；Opus 5.5、Fable 5.1 关不掉，选关闭也会思考。

「努力程度」从 low 到 max（默认 low；max 最慢最贵）：Anthropic 接口发 effort，OpenAI 兼容和 OpenAI Responses 接口发 reasoning effort（max 按 xhigh 发）。它和「思考」是两个设置：思考关着也照发，Claude 这时最高按 high 发。有的模型不看这一项，选了也没有变化；模型或中转报错不认这些字段时，自动去掉重发，之后这个模型就不再带。

只想让某一个对话临时换（比如这段剧情想快一点），用对话顶栏的「思考：…」，见「给这个对话单独选思考」，它优先于这里和供应商的设置。

DeepSeek、GLM、Qwen 和本地模型这类默认先思考的模型，开关不在这里：在「设置 → 模型 → 模型供应商」打开这个供应商，「高级」里把「思考」选成「关闭」（2.4.0 起），这个供应商的模型就都不思考，努力程度也不再发。各家的写法不一样，应用按地址判断；服务不认时自动去掉重发，模型还是会思考，这时在「额外请求参数」里按服务的文档写。思考也算在输出上限里，回复常被截断时把「最大输出 token」调大。

<a id="provider-api-type"></a>

## 接口类型和 Base URL

- 也叫：base url、接口地址、API 地址、endpoint、端点、协议、OpenAI 格式、Claude 格式、Gemini 原生、generateContent、/v1
- 在哪：设置 → 模型 → 模型供应商 → 接口类型 / Base URL
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

「接口类型」有四种：

- 「OpenAI 兼容（Chat Completions）」：最常见，DeepSeek、Kimi、智谱、OpenRouter、多数中转和本机服务都是。Base URL 写到 /v1 为止，请求发到 …/chat/completions。
- 「OpenAI Responses」：OpenAI 官方和火山方舟 Agent Plan 用。写到 /v1 为止，请求发到 …/responses，不在对方服务器保存对话。
- 「Anthropic Messages」：Anthropic 官方、OpenRouter · Claude 和支持 Claude 格式的中转。可以省略 /v1，请求发到 …/v1/messages，自动加缓存断点。
- 「Gemini 原生（generateContent）」（2.3.2 起）：Google AI Studio 的 Gemini API、Agent Platform（Vertex AI）和照搬它格式的中转。写到 /v1beta 为止（写成 OpenAI 兼容的 …/v1beta/openai 也行）；Agent Platform 写到 …/locations/global/publishers/google，接口类型在两种之间切换时地址会跟着换。请求发到 …/models/模型:streamGenerateContent。安全过滤设为最宽松，「联网」用 Google 搜索。这种供应商没有 OpenAI 那套生图、朗读和转写接口，「配图与声音」里只在 Gemini 生图和 Gemini 朗读中列出。

Base URL 只能是 http 或 https 地址，里面不要带账号密码（密钥填在 API Key 里）。地址或接口类型填错时，获取模型列表或发消息多半报 404。用 Claude 时尽量选 Anthropic 接口：能打缓存断点，长对话便宜很多。

<a id="provider-network"></a>

## 供应商的网络：直连还是走代理

- 也叫：直连、走代理、国内直连、跟随代理、不走代理、代理开了还是连不上
- 在哪：设置 → 模型 → 模型供应商 → 网络
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

每个供应商的「网络」有两种：「跟随酒馆的代理设置」和「直连（国内服务、本机中转）」。选跟随时，它的请求按「设置 → 连接 → 网络代理」走；选直连就永远不走代理。模板已经分好：DeepSeek、Kimi、智谱、通义、硅基流动、火山方舟、本机 Ollama 是直连；Anthropic、OpenAI、Gemini、OpenRouter、xAI 跟随代理。

国内中转一般选直连。海外服务开了代理还是连不上，先看这一项是不是被设成了直连。本机地址（127.0.0.1）本来就不走代理。安卓应用没有代理设置，这一项不起作用，要用手机上加速器的 VPN 模式。

<a id="provider-max-tokens"></a>

## 最大输出 token（回复被截断）

- 也叫：回复被截断、回复不完整、写一半停了、输出长度、max tokens、最大回复长度、输出上限
- 在哪：设置 → 模型 → 模型供应商 → 高级 → 最大输出 token
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

每轮回复最多能写多少 token，思考（推理）也算在里面。留空（显示「自动」）时，写正文按 64000 发（4.0.1 起；以前是 32000，而且只有预设写了最大回复长度的和 Anthropic 接口才发）。模型不认，或者剧情太长、余额不够放不下，就按它报的数重发，没报数的先退到 32000，再退到服务自己的默认值（Anthropic 接口是 8192）。Gemini 原生接口、Responses 接口、这台电脑和局域网里的模型服务，在预设没写最大回复长度时用服务自己的默认值，它们本来就按模型的上限写。额外请求参数里自己写了上限的，按你写的。这里填了数就是硬上限，写到就会断。

预设里的「最大回复长度」只是告诉模型大约写多长，不是上限：超过了也不会截断。

回复写到一半断掉，多半是输出上限不够。在这里填大一点（比如 64000），保存后重新生成。填得超过模型允许的上限也没关系：模型的报错里写了它最多能写多少的，自动按那个数重发，之后都按它来；没写的才会报错，改小一点。

填大了还在同样的地方断，是模型或中转站自己压低了上限：换一个单次能写更多的模型，或者把思考调低、正文写短些。有的中转站按上限预扣费用，余额不够扣时自动改小，再不行就去掉上限重发（只在这一项留空时）。

插件和卡片界面调用模型时，自己没写上限的按 32000 发（4.0.1 起；以前是 8192，这里填大了也不管用）。这里填的比 32000 大，就按这里的；填得小，也按这里的。记忆插件整理对话时也是这样；插件自己写了上限的，按它写的，但不会超过这里填的数。

这里的数也用在创作角色卡上：比创作默认的上限（方案 32000，选了玩法积木或规模的 64000）大时用这里的；小的话不影响创作。

这和「设置 → 写作 → 语言与字数」的「每轮回复字数」不是一回事：那个是写给模型的字数要求，这里是硬上限。

<a id="provider-advanced"></a>

## 供应商的高级选项

- 也叫：温度、temperature、额外参数、extra body、自定义参数、请求头、header、top_p、top-p、频率惩罚、存在惩罚、重复惩罚、frequency_penalty、presence_penalty、采样参数、超时、请求时间、timeout、等多久、传输方式
- 在哪：设置 → 模型 → 模型供应商 → 高级
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

「高级」折叠里有这几项（思考见「关掉思考」）：

- 「最大输出 token」：见「最大输出 token（回复被截断）」。
- 「温度」：0 到 2，留空用服务默认。CicaTavern 只用这里填的采样参数，预设里的温度等不生效。
- 「top-p」「频率惩罚」「存在惩罚」（3.1.0 以后的版本）：top-p 填 0 到 1，两个惩罚填 -2 到 2，留空用服务默认。温度和 top-p 一般只调一个。惩罚能少些重复用词，太高会把状态栏、变量这类固定格式写乱，从 0.3 左右试起。Anthropic Messages 和 OpenAI Responses 接口没有这两个惩罚，选了它们就不显示、也不发。有的模型不接受其中几项，报 400 就清空。「额外请求参数」里写了同名的，以那里为准（Gemini 原生接口在那里写了 generationConfig 的，整组以那里为准）。
- 「超时（秒）」（2.6.0 起）：连上以后多久一个字都没收到，就算这次请求失败。空着是 600 秒（十分钟），可以填 10 到 3600。本机模型、慢的中转常要等很久才开始回答，可以调长；不想干等、想早点看到报错可以调短。模型还在一个字一个字地输出就不会断；有的服务在模型思考时什么都不发，调得太短会把还在思考的请求掐掉。管这个供应商的对话、配图和朗读请求。
- 「传输方式」：流式（默认）或不用流式，见「传输方式：不用流式」。
- 「额外请求参数（JSON，合并进请求体）」：写一个 JSON 对象，原样合并进每次请求，比如关掉思考、指定 reasoning_effort、top_k，写法看服务商文档。和酒馆自己发的字段同名时，以这里为准。
- 「额外请求头（JSON）」：例如 {"HTTP-Referer": "http://localhost"}。

JSON 写错时，保存会提示不是合法的 JSON 或必须是 JSON 对象。填过任何一项，下次打开时「高级」自动展开。

<a id="provider-stream"></a>

## 传输方式：不用流式

- 也叫：关闭流式、关流式、非流式、不要流式、stream false、stream: false、一次性返回、整段返回、流式截断、流式乱码、中转站流式出问题
- 在哪：设置 → 模型 → 模型供应商 → 高级 → 传输方式

默认是「流式」：模型边写边发，页面上字一点点出来。选「不用流式（写完一次返回）」后，酒馆向这个供应商要的是整段回复：模型写完才一次发回来。四种接口类型都能用（OpenAI 兼容、OpenAI Responses、Anthropic Messages、Gemini 原生）。

什么时候用：有的中转站流式传输有毛病，回复写到一半断掉、出乱码、少字，或者流式的用量算得不对。这时把这个供应商改成不用流式试试。

要知道的：

1. 写的过程中回复的位置只有加载动效，看不到写到哪了。
2. 「停止」会放弃这一整段：不用流式时没有写到一半的内容可以留下。
3. 「超时（秒）」这时管的是整段回复：模型思考加写完要多久，就得等多久才有第一个字。回复很长、模型会思考很久时，把超时调长，不然会报「请求超时」。

只是不想看字一个一个蹦出来，不用改这里：用「主题 → 出字效果 → 写完再显示」，见「出字效果」。那个只改页面显示，模型照样是流式发的。

<a id="provider-cache-ttl"></a>

## 缓存保留时长（Anthropic 接口）

- 也叫：1 小时缓存、5 分钟缓存、cache ttl、缓存过期、缓存时间、隔久了不命中
- 在哪：设置 → 模型 → 模型供应商 → 缓存保留时长（Anthropic 接口）
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

只在接口类型是「Anthropic Messages」时出现。Anthropic 的缓存默认只保留 5 分钟：两轮之间隔得久（看完再打字、生成本身也要几分钟），缓存就过期了，下一轮又要重新写。选「1 小时」后隔久了也能命中，代价是写缓存贵一点（2 倍，5 分钟档是 1.25 倍）。Anthropic 和 OpenRouter · Claude 模板默认就是 1 小时。

中转不认这个字段时，会自动按 5 分钟重发。DeepSeek、OpenAI 这类接口的缓存由服务商自己管，没有这个选项。

<a id="provider-export"></a>

## 导出供应商（含密钥）

- 也叫：备份 API、导出 key、搬到手机、迁移供应商、导出配置、换设备
- 在哪：设置 → 模型 → 模型供应商 → 导出（含密钥）
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

把所有供应商连同 API Key 存成一个 JSON 文件，搬到另一台设备（比如安卓版）时不用再一个个填。4.0.1 起，点了会先让你给文件里的 API Key 设一个口令：填了，Key、自己填的请求头和额外请求参数里的密钥就加密，导入时要输同一个口令；留空，文件里就是明文，只在自己的设备之间传，导入后删掉，不要发给别人。点「取消」就不导出。4.0.0 和更早的版本不能设口令，导出的都是明文。

忘了口令没法找回，在这台设备上重新导一份就行。用口令加密的文件，4.0.0 和更早的版本也能导入，但不带 Key。

文件名类似「供应商-密钥已加密-日期.json」，没设口令的叫「供应商-含密钥-日期.json」（2.2.3 及以前叫「Agent酒馆-供应商-含密钥-日期.json」）。指向本机 127.0.0.1 的供应商（Ollama、本机中转）不导出，提示里列出跳过了哪些：换了设备，127.0.0.1 就成了那台设备自己。默认模型所在的供应商导出时，默认模型也一起带上。安卓上文件存到「下载」文件夹。

<a id="provider-import"></a>

## 导入供应商

- 也叫：导入 API、导入 key、导入配置、恢复供应商
- 在哪：设置 → 模型 → 模型供应商 → 导入
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

选另一台设备用「导出（含密钥）」存的文件。新的供应商加进来；同一个供应商用文件里的覆盖，文件里没有 Key 就保留这边已存的。文件把某个供应商换到了别的地址时，原来的 Key 不会跟过去，提示要重新填（免得 Key 被发到别处）。这边还没在用这些供应商时，文件里的默认模型也会设上。

文件里的 Key 加了口令的话（4.0.1 起），会先问你口令。输错了会再问一次，什么都不会变。想不起来就留空，供应商照常导入，只是不带 Key；这边已经存着的 Key 不动。

完成后提示新增、更新了几个，哪些没导入、为什么。没加口令的文件，导入完就删掉，里面有明文密钥。别的文件会提示「这不是酒馆导出的供应商文件」。

<a id="provider-deepseek"></a>

## DeepSeek

- 也叫：深度求索、ds、deepseek-flash、V4、官方 DeepSeek
- 在哪：设置 → 模型 → 模型供应商 → 添加 → 从模板开始 → DeepSeek
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

密钥在 platform.deepseek.com 创建，国内直连，不用代理。模板用 OpenAI 兼容接口，地址 https://api.deepseek.com/v1，预填 deepseek-flash 和 deepseek-v4-pro。前缀不变时自动命中缓存，很便宜，长对话也省。

deepseek-flash 默认先思考，思考算在输出里：回复被截断就调大「高级 → 最大输出 token」；想关掉它的思考，在「额外请求参数」里按 DeepSeek 文档写。打开「显示模型的思考过程」能看到它的思考。

<a id="provider-openrouter"></a>

## OpenRouter

- 也叫：OR、openrouter.ai、一个 key 用所有模型、OpenRouter · Claude、OpenRouter Claude
- 在哪：设置 → 模型 → 模型供应商 → 添加 → 从模板开始 → OpenRouter / OpenRouter · Claude
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

一个密钥用各家模型，密钥在 openrouter.ai 创建，需要走代理。有两个模板：

- 「OpenRouter」：OpenAI 兼容接口，模型 ID 写成「厂商/模型」，例如 google/gemini-4-carbon、deepseek/deepseek-v4.1-flash。
- 「OpenRouter · Claude」：走 OpenRouter 的 Anthropic 接口，酒馆会打缓存断点，缓存默认保留 1 小时。主要跑 Claude 的话用这个，长对话便宜很多。

OpenRouter 的模型都能用输入框左边的「联网搜索」（它的联网插件，每轮约另收 0.02 美元）。「配图与声音」里的 OpenAI 兼容图片接口选 OpenRouter 时，用它的出图模型。

<a id="provider-anthropic"></a>

## Anthropic（Claude 官方 API）

- 也叫：Claude、Claude API、Opus、Sonnet、Haiku、Fable、console.anthropic.com、官方 Claude
- 在哪：设置 → 模型 → 模型供应商 → 添加 → 从模板开始 → Anthropic
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

Claude 的官方 API，按量计费，密钥在 console.anthropic.com 创建，需要走代理。模板用 Anthropic Messages 接口，预填 Opus 5.5、Sonnet 5.5、Haiku 5.5、Fable 5.2，缓存保留时长默认 1 小时。

酒馆自动打缓存断点，长对话大部分按缓存价计费。「设置 → 模型 → 默认模型」的「思考」「努力程度」按 Claude 各型号的规则发送（Opus 5.5、Fable 5.1 一直思考）。可以用「联网搜索」（Anthropic 的网页搜索，按次另外收费）。

Claude.ai 的订阅（Pro / Max）不能当 API Key 用，见「能不能用 Claude 订阅」。直连不了海外时，可以改用 OpenRouter · Claude 或支持 Anthropic 接口的中转。

<a id="provider-openai"></a>

## OpenAI

- 也叫：GPT、ChatGPT API、platform.openai.com、Responses、gpt
- 在哪：设置 → 模型 → 模型供应商 → 添加 → 从模板开始 → OpenAI
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

ChatGPT 的官方 API，密钥在 platform.openai.com 创建，按量计费，和 ChatGPT 会员是两份钱。有 ChatGPT 会员、在电脑上玩的，可以不用 Key，见「用 ChatGPT 会员登录聊天」。需要走代理。模板用 OpenAI Responses 接口（不在 OpenAI 服务器保存对话），预填 gpt-6.3-astra、gpt-6.2-sol，缓存由 OpenAI 自动处理。gpt-5、gpt-5-mini、o3 等已在 2026 年 12 月 11 日停用，gpt-4o、gpt-4.1 系 2027 年 1 月 14 日停用，还在用的换成新模型。

「努力程度」按 reasoning effort 发送。能用「联网搜索」（OpenAI 的网页搜索）。打开「显示模型的思考过程」后会向它要思考摘要，账号不给时自动退回普通请求。这个供应商在「配图与声音」里也能用来画图、朗读和做语音输入的转写。

<a id="provider-chatgpt-plan"></a>

## 用 ChatGPT 会员登录聊天

- 也叫：ChatGPT 会员、ChatGPT Plus、ChatGPT Pro、Plus、Pro、ChatGPT 订阅、用 ChatGPT 登录、GPT 账号登录、会员额度、不用 API Key、没有 API Key、Sign in with ChatGPT、Continue with ChatGPT
- 在哪：设置 → 模型 → 模型供应商 → ChatGPT 会员
- 平台：Windows、Mac（手机浏览器打开电脑上的酒馆时也能用，但登录要在电脑上）
- 版本：4.0.0 起

有 ChatGPT 会员的，在电脑上登录后就能用会员额度聊天，不用 API Key。

1. 在运行 CicaTavern 的电脑上打开「模型供应商」，点左边的「ChatGPT 会员」。
2. 点「Continue with ChatGPT」，浏览器会打开 OpenAI 的页面。在那里登录，并同意 CicaTavern 使用会员额度。浏览器没打开，就点「没打开？点这里 ↗」。
3. 回到 CicaTavern，这里会变成「已登录」，模型列表自动取好。
4. 在对话顶栏或「设置 → 模型 → 默认模型」里，选「ChatGPT 会员」下面的模型。

要知道的：

- 聊天、写卡、辅助模型，选的是它的模型就都算会员额度，CicaTavern 不另外收费。用了多少、给 CicaTavern 设上限，点「管理用量 ↗」到 ChatGPT 的网页上看。
- 哪些账号能用、有哪些模型和多少额度，由 OpenAI 定。后来有了新模型，点「重新获取」。
- 登录在 OpenAI 的页面上完成，CicaTavern 看不到你的密码。登录凭据只存在这台电脑的数据文件夹里，不进备份、多端同步和供应商导出。不要把数据文件夹发给别人。
- OpenAI 的使用政策照样有效。哪些内容能写由 OpenAI 判断，CicaTavern 不能保证；违反政策可能影响你的 ChatGPT 账号。
- 会员额度只能你自己用，不要给别人用，这是 OpenAI 的条款。

<a id="chatgpt-plan-switches"></a>

## ChatGPT 会员额度的三个开关

- 也叫：自动做的小活也用会员额度、从我的其他设备打开时也能用、卡片脚本和插件也能用、手机上用会员额度、后台用会员额度、自动补写不动
- 在哪：设置 → 模型 → 模型供应商 → ChatGPT 会员（登录后）
- 平台：Windows、Mac
- 版本：4.0.0 起

登录后默认只有你自己在这台电脑上发起的事用会员额度。下面三种情况各有一个开关，默认都关着，只能在运行 CicaTavern 的电脑上改：

- 「自动做的小活也用会员额度」：自动补写变量和选项、边玩边整理、自动配图写提示词、辅助模型判断表情和剧本进度、读小说时提前整理下一章这类没有点过、应用自己做的事。关着时会跳过，多数可以手动点，比如「补写变量」「换一组选项」「配图」。第一次登录成功的说明里也能勾。
- 「从我的其他设备打开时也能用」：用手机打开这台电脑上的酒馆时。只给你自己用。
- 「卡片、脚本和插件也能用」：它们自己调用模型时。卡片替你发出一句话算正常的一轮，不用开。

这三个开关只管「ChatGPT 会员」的模型。给辅助模型选了别的供应商，那些小活照常做；「边玩边整理」看它自己选的整理模型。自动续写和自动压缩算在你发的这一轮里，不受开关影响，也用会员额度。

<a id="chatgpt-plan-limits"></a>

## ChatGPT 会员额度不能做什么

- 也叫：会员额度不能画图、会员额度调不了温度、ChatGPT 会员手机应用登录、安卓登录 ChatGPT、iPhone 登录 ChatGPT、第一轮很慢、第一轮费额度、会员额度没有缓存
- 在哪：设置 → 模型 → 模型供应商 → ChatGPT 会员
- 平台：Windows、Mac、手机浏览器
- 版本：4.0.0 起

用会员额度时，有几样东西用不了：

- 不能设温度和输出长度。想让回复长一点或短一点，用「设置 → 写作 → 语言与字数」里的每轮回复字数。
- 不能画图，也不能用来朗读和做语音输入。有 ChatGPT 会员又想画图，见「用 Codex 画图」。
- 不能用「联网搜索」。
- 安卓、iPhone 和 iPad 的应用里不能登录。手机上想用，就用「手机访问」打开电脑上的酒馆，再在电脑上勾上「从我的其他设备打开时也能用」。同步到手机应用里的对话要另选一个模型。

可以用的：发图片给模型看，调「努力程度」。

为什么隔一阵再聊，第一轮会慢一点、多用一些额度：同一条连接里，OpenAI 会记住前面发过的内容，后面几轮大部分走缓存。连接断开后，整段设定和剧情要从头读一遍，下一轮又好了。常见的断开原因：半个多小时没聊、关掉过 CicaTavern、断过网、电脑睡眠过、点过「停止」。换模型后的第一轮也一样。

<a id="chatgpt-plan-sign-out"></a>

## 退出 ChatGPT 登录、换账号、断开

- 也叫：退出登录、注销 ChatGPT、取消授权、撤销授权、断开 CicaTavern、换 ChatGPT 账号
- 在哪：设置 → 模型 → 模型供应商 → ChatGPT 会员 → 退出登录
- 平台：Windows、Mac
- 版本：4.0.0 起

点「退出登录」，CicaTavern 会请 OpenAI 撤销这次授权，并删掉这台电脑上的登录凭据。选着它的对话要换个模型才能继续，写好的剧情不受影响。

提示「OpenAI 没有确认撤销」时，电脑上已经退出了，但授权可能还在 OpenAI 那边：到 ChatGPT 的设置里断开 CicaTavern。平时想断开，也可以直接在那里操作，之后 CicaTavern 会要你重新登录。

换账号：先退出，再用另一个账号登录。头一次会提示「这次登录的是另一个 ChatGPT 账号，还没有换过去」，再登录一次就换好了。一次只能用一个账号。

<a id="official-addons"></a>

## 官方附加包

- 也叫：官方补丁、附加包、补丁包、.cicaaddon、附加功能、装补丁、addon
- 在哪：设置 → 更多 → 官方附加包；把 .cicaaddon 文件拖进窗口，或点左栏的「导入」
- 平台：Windows、Mac（安卓和 iPhone 版没有）
- 版本：4.1.0 起

CicaTavern 官方另外发布的功能，不是每个人都用得上，所以不放在应用里，要用的人自己下载安装。它们多半要用到你电脑上装的别的程序。

- 安装：从官方发布页下载 `.cicaaddon` 文件，点「从文件安装…」选它，或者直接拖进窗口。窗口里先写着它做什么、用之前要知道什么，勾上「我看过了，知道会这样」再点「安装」。装好马上能用，不用重启。
- 只能装官方签过名的文件，别人做的、被改过的都装不上。想装别人写的东西，用[插件](workshop.md#plugins)或[扩展](extensions.md#extensions)。
- 每个附加包下面写着它现在能不能用、还差什么。照着补好以后点「重新检查」。
- 停用：关掉开关，它的模型就从列表里收走，存的东西还在，再打开照旧。用它的模型写的对话，要换一个模型才能接着写。
- 更新：下载新版文件，照样装一次就行，不用先卸载。应用自己不会查附加包有没有新版。
- 卸载：点「卸载」，连它存的东西一起删掉，你的对话都在。
- 更新 CicaTavern 以后附加包还在。它不进备份，也不随多端同步，换一台电脑要重新装。
- 手机连着电脑玩时，能用附加包带来的模型，但安装、开关和卸载要在电脑上做。
- 正在写回复时不能改，等写完再动。

<a id="provider-gemini"></a>

## Gemini API（AI Studio）

- 也叫：Gemini、谷歌、Google、Google AI Studio、aistudio、Gemini key
- 在哪：设置 → 模型 → 模型供应商 → 添加 → 从模板开始 → Gemini API
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起（2.2.2 起叫「Gemini API」，2.3.2 起用原生接口）

Google AI Studio 的 Gemini API，密钥在 aistudio.google.com 创建，需要走代理。预填 gemini-4-carbon、gemini-3.8-flash。gemini-4-argon 在这里已经停用（Google 把它的请求转给 gemini-4-carbon），gemini-2.5-pro / flash 也已停用。

2.3.2 起模板用 Gemini 的原生接口（和 SillyTavern 选「Google AI Studio」时一样），以前用的是它的 OpenAI 兼容接口。两者用同一个密钥、同一份额度，但原生接口能把安全过滤设到最宽松，联网用 Google 搜索；有人用兼容接口一直报 503（模型繁忙）而别的酒馆正常，也可以换原生接口试试。以前建的供应商在编辑里把「接口类型」改成「Gemini 原生（generateContent）」就行，Base URL 不用动。

打开「显示模型的思考过程」后会向 Gemini 要思考，这时「努力程度」换成它自己的思考档位。Gemini 回复被拦下、报 PROHIBITED_CONTENT 时，是 Google 服务端的审查，设置里关不掉，换 Key 也一样。这个供应商也能用在「配图与声音」的 Gemini 原生生图和 Gemini 朗读里。

Google Cloud 新账号的赠金用不到 AI Studio 的密钥上，要用「Gemini Agent Platform」模板。

<a id="provider-gemini-agent-platform"></a>

## Gemini Agent Platform（原 Vertex AI）

- 也叫：Vertex AI、Vertex、Google Cloud、GCP、谷歌云、300 美元赠金、服务账号、JSON 凭据、PROJECT_ID、Vertex 原生、Agent Platform 原生、Vertex 思考过程、Vertex 联网
- 在哪：设置 → 模型 → 模型供应商 → 添加 → 从模板开始 → Gemini Agent Platform
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：2.2.0 起（2.2.2 起能填 API Key）

![Gemini Agent Platform 的模板，和两种接口类型](../../../docs/guide/img/vertex.webp)

Google Cloud 的 Agent Platform（原 Vertex AI）。新账号的 300 美元赠金能用在这里，AI Studio 的密钥不行。需要走代理，模型 ID 直接写「gemini-…」。先在控制台启用 Agent Platform API，再二选一：

1. API Key（推荐）：在「API 和服务 → 凭据」创建，粘贴进 API Key；把地址里的 PROJECT_ID 换成项目 ID（项目选择器里的「ID」，不是项目名称），没换或填成项目名称都会提示。
2. JSON 凭据（组织不让建 API Key 时）：点「选择 JSON 凭据文件」。服务账号的 JSON 密钥（角色选「Vertex AI 用户」）会自动读出项目 ID；gcloud auth application-default login 生成的 application_default_credentials.json 要手动换 PROJECT_ID。

模板预填 gemini-4-carbon、gemini-4-argon（Agent Platform 上 Argon 还能用）。用 API Key 时，「从接口获取模型列表」会把已填的和常见的 Gemini 模型逐个试一遍（不花钱），列出这个项目能用的；更新的模型手动填。繁忙（429）时自动等几秒重试，最多 2 次，对话里有提示，可以随时停止。它也能用于 Gemini 生图和朗读。

模板走 Gemini 的原生接口（接口类型「Gemini 原生（generateContent）」），和「Gemini API」一样能显示思考过程、「联网」用 Google 搜索、安全过滤设为最宽松；模型 ID 写成「google/模型」也认。要用 Model Garden 里 Gemini 以外的开放模型（Llama、DeepSeek 等），把「接口类型」改成「OpenAI 兼容」，地址自动换成 …/endpoints/openapi，模型 ID 写成「厂商/模型」。以前用 OpenAI 兼容地址建的供应商照常能用，想要思考过程和 Google 搜索，在编辑里把接口类型改成「Gemini 原生」就行，地址自动换，模型不用改。

<a id="provider-kimi"></a>

## Kimi（月之暗面）

- 也叫：moonshot、月之暗面、kimi-k3、Kimi API
- 在哪：设置 → 模型 → 模型供应商 → 添加 → 从模板开始 → Kimi
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

密钥在 platform.moonshot.cn 创建，国内直连。模板用 OpenAI 兼容接口，地址 https://api.moonshot.cn/v1，预填 kimi-k3.1-pro、kimi-k3（都是 1M 上下文）。K2 系列 2026 年 10 月 31 日起不再对新用户开放，月之暗面计划 12 月底全部下线，还在用 K2 的换成 K3。

国际站的密钥要把地址换成 https://api.moonshot.ai/v1，两边的密钥不通用，地址和 Key 对不上会报 Key 无效。Kimi 会单独发回思考，打开「显示模型的思考过程」就能看到。

<a id="provider-zhipu"></a>

## 智谱 GLM

- 也叫：GLM、智谱、智谱清言、bigmodel、z.ai、glm-5.4、glm-5.1
- 在哪：设置 → 模型 → 模型供应商 → 添加 → 从模板开始 → 智谱 GLM
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

密钥在 bigmodel.cn 创建，国内直连。模板用 OpenAI 兼容接口，地址 https://open.bigmodel.cn/api/paas/v4（注意结尾是 /v4，不是 /v1），预填 glm-5.4（最新旗舰，1M 上下文）、glm-5.3-flash。国际站（z.ai）把地址换成 https://api.z.ai/api/paas/v4。

GLM 会单独发回思考；努力程度是 low 时，遇到简单的回合可能不思考。

<a id="provider-qwen"></a>

## 通义千问

- 也叫：Qwen、千问、阿里云、百炼、dashscope、qwen4-max、qwen-max
- 在哪：设置 → 模型 → 模型供应商 → 添加 → 从模板开始 → 通义千问
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

阿里云百炼，密钥在 bailian.console.aliyun.com 创建，国内直连。模板用 OpenAI 兼容接口，地址 https://dashscope.aliyuncs.com/compatible-mode/v1，预填 qwen4-max、qwen3.7-plus（都是 1M 上下文）。qwen-max、qwen-plus 百炼已经标成旧版，qwen-max 只有 32K 上下文，长对话很快就满。别的模型照百炼控制台里的 ID 填，或点「从接口获取模型列表」挑。

<a id="provider-siliconflow"></a>

## 硅基流动

- 也叫：SiliconFlow、siliconflow.cn、硅基、SenseVoice、CosyVoice
- 在哪：设置 → 模型 → 模型供应商 → 添加 → 从模板开始 → 硅基流动
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.9.3 起

国内直连，密钥在 cloud.siliconflow.cn 创建。模板用 OpenAI 兼容接口，地址 https://api.siliconflow.cn/v1，模型 ID 写成「厂商/模型」，预填 deepseek-ai/DeepSeek-V4-Flash、Qwen/Qwen3.6-35B-A3B。Qwen/Qwen3-235B-A22B 硅基流动已标成停用。

同一个供应商还能在「配图与声音」里当朗读来源（CosyVoice）和语音输入的转写（SenseVoice，免费）用，不用另外加。

<a id="provider-volcengine"></a>

## 火山方舟 Agent Plan

- 也叫：火山引擎、火山方舟、方舟、豆包、ark、volcengine、字节、Agent Plan、按量付费、Coding Plan
- 在哪：设置 → 模型 → 模型供应商 → 添加 → 从模板开始 → 火山方舟 Agent Plan
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起（1.4.0 起模板是 Agent Plan）

字节火山引擎的 Agent Plan 包月套餐（DeepSeek、GLM、豆包、Kimi 等），国内直连。模板用 OpenAI Responses 接口，地址 https://ark.cn-beijing.volces.com/api/plan/v3，预填 deepseek-v4.1-flash-1214、glm-5.3-flash、kimi-k3.1-pro。专属 API Key 在方舟控制台的 Agent Plan 页面创建，和按量付费、Coding Plan 的 Key 不通用。

这个地址不提供模型列表，「从接口获取模型列表」用不了，模型 ID 照控制台里写的填，一行一个。

用按量付费的方舟：把地址换成 https://ark.cn-beijing.volces.com/api/v3，接口类型选「OpenAI 兼容（Chat Completions）」，Key 用按量付费的。

<a id="provider-grok"></a>

## xAI Grok

- 也叫：Grok、xAI、马斯克、grok-4.7
- 在哪：设置 → 模型 → 模型供应商 → 添加 → 从模板开始 → xAI Grok
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

密钥在 console.x.ai 创建，需要走代理。模板用 OpenAI 兼容接口，地址 https://api.x.ai/v1，预填 grok-4.7；别的型号点「从接口获取模型列表」挑。

<a id="provider-ollama"></a>

## 本机 Ollama 和 LM Studio

- 也叫：本地模型、离线模型、本地部署、开源模型、Ollama、LM Studio、局域网模型、不用 key
- 在哪：设置 → 模型 → 模型供应商 → 添加 → 从模板开始 → 本机 Ollama
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

跑在自己电脑上的开源模型，不用密钥。模板地址 http://127.0.0.1:11434/v1（OpenAI 兼容），预填 qwen3.5:9b（先 ollama pull qwen3.5:9b），直接点「从接口获取模型列表」，选你已经 pull 下来的模型。LM Studio 把端口换成 1234。模型服务在局域网的另一台电脑上时，地址写那台电脑的局域网 IP，同样不用 Key。

127.0.0.1 指的是「运行酒馆服务的那台设备」：手机浏览器用「手机访问」打开电脑的链接时，请求由电脑发出，127.0.0.1 就是电脑；安卓应用里，127.0.0.1 是手机自己，要连电脑上的模型就填电脑的局域网 IP。「导出（含密钥）」不导出指向 127.0.0.1 的供应商。

<a id="provider-relay"></a>

## 中转站（第三方 API）

- 也叫：中转、API 中转、转发站、反代、第三方 key、one-api、new-api、拼车、便宜 Claude
- 在哪：设置 → 模型 → 模型供应商 → 添加
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

中转站没有模板，点「添加」后手动填：名称随意；接口类型看中转的说明，一般是「OpenAI 兼容（Chat Completions）」，Base URL 写到 /v1 为止；中转提供 Claude 格式（/v1/messages）的话，用 Claude 时选「Anthropic Messages」更省（能打缓存断点）。国内中转「网络」选直连。填 Key，点「从接口获取模型列表」挑模型。

几种常见情况酒馆会自己处理：中转不认 1 小时缓存、思考或努力程度字段时，自动去掉重发；有的中转会把系统提示（角色卡、预设）丢掉，发现后把它放进第一条消息重发；用 Anthropic 接口接 DeepSeek、Kimi 这类非 Claude 模型时不加缓存标记。

中转算缓存的方式各不相同，命中可能比官方低；同一个模型被中转换到别的上游时缓存会断，右栏「上一轮」会显示「返回的模型」并提示。

<a id="provider-claude-subscription"></a>

## 能不能用 Claude 订阅（Pro / Max）

- 也叫：Claude Pro、Claude Max、Claude 会员、claude.ai 账号登录、订阅额度、Claude Code 登录
- 在哪：设置 → 模型 → 模型供应商 → 添加 → 从模板开始 → Anthropic / OpenRouter · Claude
- 平台：Windows、Mac、安卓、手机浏览器

不能。CicaTavern 只接模型的 API，没有用 Claude 账号登录的入口；Claude.ai 的订阅（Pro / Max）也不能当 API Key 用。

想用 Claude 模型：在供应商里添加 Anthropic（官方 API Key，在 console.anthropic.com 创建，按量计费），或 OpenRouter（推荐「OpenRouter · Claude」模板，能打缓存断点），也可以用支持 Claude 的中转站。

ChatGPT 会员不一样：4.0.0 起，在电脑上登录后就能用会员额度聊天，见「用 ChatGPT 会员登录聊天」。

<a id="prompt-cache-providers"></a>

## 哪些供应商能命中缓存

- 也叫：缓存命中低、怎么省钱、哪个便宜、缓存断点、prompt caching、cache、命中率、中转缓存
- 在哪：设置 → 模型 → 模型供应商 → 接口类型 / 缓存保留时长（Anthropic 接口）；右栏「上一轮」；左栏底部「用量」
- 平台：Windows、Mac、安卓、手机浏览器
- 版本：1.0.0 起

CicaTavern 每轮把固定前缀和整段对话记录按原样发过去，前缀不变，支持缓存的服务就能命中（原理见「固定前缀和缓存命中」）。不用另外开关，各家的情况：

- Anthropic 接口（Anthropic 官方、OpenRouter · Claude、支持 Claude 格式的中转）：酒馆自动打缓存断点。缓存默认只留 5 分钟，两轮常隔得久就把「缓存保留时长」改成 1 小时。
- DeepSeek、OpenAI、Kimi、火山方舟等：服务商自动缓存相同的前缀。
- OpenAI 的 GPT-6.2 和更新的模型：4.0.0 起，用 OpenAI 官方地址（api.openai.com）时，固定前缀放在能走缓存的位置。用「OpenAI Responses」接口接中转站时没有改，这些模型的固定前缀可能每轮都按全价算，命中会偏低。
- ChatGPT 会员（4.0.0 起）：同一条连接里自动缓存，断开重连后的第一轮没有，见「ChatGPT 会员额度不能做什么」。
- 用「OpenRouter」通用模板（OpenAI 兼容接口）跑 Claude 时打不了断点，长对话贵很多，改用「OpenRouter · Claude」。
- 中转站：各家算缓存的方式不同，命中可能偏低；中转把模型换到别的上游时缓存会断。

每轮的命中看右栏「上一轮」，按天汇总看「用量」。命中突然掉了，多半是刚换了模型、重建了前缀、隔太久过期，或中转换了上游。

<a id="proxy-settings"></a>

## 网络代理

- 也叫：代理、proxy、VPN、梯子、翻墙、科学上网、Clash、v2rayN、7890、海外接口连不上
- 在哪：设置 → 连接 → 网络代理 → 访问海外接口
- 平台：Windows、Mac、手机浏览器
- 版本：1.0.0 起

![设置里的「网络代理」](../../../docs/guide/img/network.webp)

访问 OpenRouter、Anthropic、OpenAI、Gemini 这类海外接口需要代理时，在这里选：

- 「不用代理」（默认）。
- 「跟随系统代理」：读 Windows 或 macOS 的代理设置，Clash、v2rayN、ClashX 开了「系统代理」时就是它。每分钟更新一次，开关代理软件不用重启酒馆。
- 「指定代理地址」：填代理软件的 HTTP 端口，例如 http://127.0.0.1:7890。只支持 HTTP 代理，SOCKS 不行（多数代理软件的混合端口两种都认）。

保存后立刻生效，下面一行写着「现在走 …」，见「「现在走 …」是什么意思」。供应商的「网络」设成「直连」的（DeepSeek 等国内服务）不走代理。手机浏览器打开电脑的链接时，这里改的是电脑上的设置，请求也由电脑发出。安卓应用没有这一项，见「安卓版怎么用代理」。

<a id="proxy-status"></a>

## 「现在走 …」是什么意思

- 也叫：现在走、现在不走代理、系统代理没开、代理有没有生效、启动参数指定、代理没用上
- 在哪：设置 → 连接 → 网络代理（选项下面那一行）
- 平台：Windows、Mac、手机浏览器
- 版本：1.0.0 起

选项下面那一行说的是酒馆此刻实际用的代理，海外接口连不上时先看它：

- 「现在走 http://127.0.0.1:7890。」：请求经这个地址发出。确认代理软件开着、端口对得上。
- 「现在走 …（Windows 系统代理）。」「现在走 …（macOS 系统代理）。」：从系统的代理设置里读到的。
- 「现在走 …（环境变量 HTTPS_PROXY）。」：系统设置里没有，用了环境变量里的。
- 「现在不走代理：系统代理没开。」：选了跟随系统，但代理软件没开「系统代理」，设置菜单这一行也标「系统代理没开」。打开系统代理，或改用「指定代理地址」。
- 「现在不走代理。」：选的是不用代理。
- 「…启动时用 --proxy 或 AGENT_TAVERN_PROXY 指定了代理，这里改不了。」：启动参数优先，菜单这一行标「启动参数指定」。

<a id="proxy-scope"></a>

## 哪些请求走代理

- 也叫：代理范围、哪些走代理、分流、代理对谁生效、国内直连
- 在哪：设置 → 连接 → 网络代理；设置 → 模型 → 模型供应商 → 网络
- 平台：Windows、Mac、手机浏览器
- 版本：1.0.0 起

「网络代理」管的是酒馆后台服务自己发出的请求：

- 走代理：「网络」选了「跟随酒馆的代理设置」的模型供应商（包括用它们画图、朗读、语音转写）；ChatGPT 会员的登录和聊天；NovelAI；Fish Audio、MiniMax 国际站；检查更新和下载更新；卡片界面经 CicaTavern 代为连接的请求。
- 不走代理：「网络」选了「直连」的供应商；MiniMax 国内站；本机地址（127.0.0.1、localhost，比如 Ollama、本机的 ComfyUI）。

页面自己加载的东西（外部脚本、卡片里的外链图片）由应用窗口（浏览器）直接加载，跟着浏览器和系统的网络走，不看这个设置。

<a id="proxy-android"></a>

## 安卓版怎么用代理

- 也叫：手机翻墙、安卓代理、手机连不上海外、加速器、VPN 模式、手机梯子
- 在哪：安卓应用里没有「网络代理」，用手机上的代理应用
- 平台：安卓
- 版本：1.1.0 起

安卓应用里没有「网络代理」设置，应用本身不经过代理。要用 OpenRouter、Anthropic、Gemini 这类海外服务，在手机的代理应用（加速器）里开 VPN 模式：用全局模式，或者把这些网站加进规则；按应用分流的要勾上 CicaTavern。应用连网时先用 IPv4，只接管 IPv4 的加速器也管得到（2.0.2 起）。

不想开加速器，就用国内能直连的：DeepSeek、Kimi、智谱、通义、硅基流动、火山方舟，朗读用 MiniMax 国内站。手机浏览器打开电脑的链接时，请求由电脑发出，按电脑上的「网络代理」走。

[← 全部功能](README.md) · [更新公告](updates.md) · [GitHub 仓库](https://github.com/Shikasar7/CicaTavern)
