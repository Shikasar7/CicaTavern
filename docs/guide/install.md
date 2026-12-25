# 安装和第一次打开

CicaTavern 有 Windows、Mac、安卓版，iPhone 和 iPad 有测试版。这一章讲怎么装、系统拦下来怎么办，以及不想要了怎么删干净。

## 先这样做

| 你的设备 | 下载哪个 | 怎么装 |
| --- | --- | --- |
| Windows 10、11 | `CicaTavern-版本号-win-x64.zip` | 全部解压，双击 `CicaTavern.exe` |
| Mac，M 系列芯片 | `CicaTavern-版本号-mac-arm64.dmg` | 打开后把 CicaTavern 拖进“应用程序” |
| Mac，Intel 芯片 | `CicaTavern-版本号-mac-x64.dmg` | 同上 |
| 安卓 10 以上，64 位 | `CicaTavern-版本号-android-arm64.apk` | 在手机上点开安装 |
| iPhone、iPad，iOS 16 以上 | [TestFlight 邀请](https://testflight.apple.com/join/wsT7kT4b) | 先从 App Store 装 TestFlight，再打开邀请 |

前四种都在 [GitHub 发布页](https://github.com/Shikasar7/CicaTavern/releases/latest)。打不开或者下载慢，就用[国内镜像](https://cnb.cool/cicatavern/CicaTavern/-/releases)，文件一样。

第一次打开会先列出应用要连哪些地方，看过点「好的，开始用」。接下来去[接上模型](model.md)。

## Windows

解压到哪里都行，不用另外装别的东西。不要在压缩软件的窗口里直接双击 `CicaTavern.exe`，那样只解出它一个文件，打不开。

`CicaTavern.exe` 没有数字签名，第一次双击时 Windows 可能会弹出“Windows 已保护你的电脑”。点“更多信息”，再点“仍要运行”，以后不会再问。

提示找不到 `runtime\node.exe`，多半是杀毒软件把它隔离了。从隔离区里恢复，再把整个文件夹加进信任；恢复不了就重新解压一遍。不放心安装包，可以拿发布页上的 SHA-256 [核对](reference/install.md#code-signing)。

应用窗口借用 Edge 或 Chrome 来显示，没有地址栏。想在桌面放一个图标，打开 **设置 → 更多 → 桌面快捷方式**。

## Mac

Mac 版是测试版，要 macOS 13.5 以上。第一次打开时系统会问一句要不要打开，确认就行。

一定要放进“应用程序”再用。直接在 dmg 或“下载”里打开时，它会问你要不要移过去，选移动，不然以后不能在应用里更新。

## 安卓和 iPhone

安卓第一次装时，系统会要你允许浏览器或文件管理器安装未知应用，允许后再点一次 APK。

手机上的应用是独立的，不用开电脑，供应商和角色卡也要在手机上另外准备。已经在电脑上玩了，想在手机上接着玩，看[手机和电脑一起用](devices.md)。

> **iPhone、iPad**：TestFlight 的每个测试版最长用 90 天，新版本也在 TestFlight 里更新。

## 关掉和卸载

电脑上关掉窗口后，后台服务大约一分钟后自己退出。要马上停，用 **设置 → 更多 → 退出应用并停止后台服务**。安卓上从最近任务里划掉就停了。

电脑上的角色卡、对话和设置不在程序文件夹里。只删程序，数据还在，以后重新装上能接着玩；想删干净，再删数据文件夹。

| 平台 | 删程序 | 数据在哪 |
| --- | --- | --- |
| Windows | 先停止后台服务，再删掉解压出来的文件夹和快捷方式。旁边的旧版本文件夹、名叫 `CicaTavern` 的文件夹也一起删 | `%USERPROFILE%\.cicatavern` |
| Mac | 先停止后台服务，再把 CicaTavern 移到废纸篓。在应用里更新过的，还要删 `~/Library/Application Support/CicaTavern` | `~/.cicatavern` |
| 安卓、iPhone、iPad | 和别的应用一样卸载 | 在应用里，**会跟着一起删掉** |

把数据文件夹的路径粘进资源管理器的地址栏，或者访达的“前往文件夹”，就能找到它。删了找不回来，里面还有你的 API Key。想留一份，先用 **设置 → 更多 → 备份与换设备** 导出，手机上卸载之前也一样。

## 常见情况

- **双击没反应，或者弹窗说没能启动**：运行程序文件夹里的 `排查问题（带控制台）.cmd`，黑色窗口里会写出原因。[详细](reference/errors.md#err-launch-failed)
- **提示端口 8790 被占用**：多半是已经开着一个了，用浏览器打开 `http://127.0.0.1:8790/` 看看。[详细](reference/errors.md#err-port-in-use)
- **Mac 上打不开，或者连不上服务**：连不上就按 ⌘R；打不开就重新下载 dmg 装一遍，数据不受影响。[详细](reference/errors.md#err-mac-launch)
- **更新以后，自己建的快捷方式打不开了**：让它指向程序文件夹旁边 `CicaTavern` 文件夹里的 `CicaTavern.exe`，以后更新不用再改。[详细](reference/data.md#update-fixed-folder)

<!-- nav -->

---

[这一章的功能详解](reference/install.md)

[目录](../guide.md) · [接上模型 →](model.md)
