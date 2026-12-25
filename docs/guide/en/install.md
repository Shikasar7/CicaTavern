# Install and first launch

CicaTavern runs on Windows, Mac and Android, and there is a beta for iPhone and iPad. This chapter covers how to install it, what to do when the system blocks it, and how to remove it completely.

## Do this first

| Your device | What to download | How to install |
| --- | --- | --- |
| Windows 10 or 11 | `CicaTavern-<version>-win-x64.zip` | Extract everything, then double-click `CicaTavern.exe` |
| Mac with Apple silicon (M series) | `CicaTavern-<version>-mac-arm64.dmg` | Open it and drag CicaTavern into "Applications" |
| Mac with an Intel chip | `CicaTavern-<version>-mac-x64.dmg` | Same as above |
| Android 10 or later, 64-bit | `CicaTavern-<version>-android-arm64.apk` | Open it on the phone to install |
| iPhone or iPad, iOS 16 or later | [TestFlight invitation](https://testflight.apple.com/join/wsT7kT4b) | Install TestFlight from the App Store, then open the invitation |

The first four are on the [GitHub releases page](https://github.com/Shikasar7/CicaTavern/releases/latest). If that page won't open or downloads slowly, use the [mirror in mainland China](https://cnb.cool/cicatavern/CicaTavern/-/releases). The files are the same.

The first time you open the app, it lists what it connects to. Read it, then click “OK, let's start”. Next, go to [Connect a model](model.md).

## Windows

You can extract it anywhere, and there is nothing else to install. Don't double-click `CicaTavern.exe` inside the window of your zip program: that extracts only this one file, and it won't start.

`CicaTavern.exe` has no digital signature, so Windows may show "Windows protected your PC" the first time you double-click it. Click "More info", then "Run anyway". It won't ask again.

If it says `runtime\node.exe` can't be found, your antivirus has probably quarantined it. Restore it from quarantine, then add the whole folder to the trusted list. If you can't restore it, extract the zip again. If you are unsure about the download, [check it](../reference/install.md#code-signing) against the SHA-256 on the releases page (instructions in Chinese).

The app window is drawn by Edge or Chrome, without an address bar. To put an icon on the desktop, open **Settings → More → Desktop shortcut**.

## Mac

The Mac version is a beta and needs macOS 13.5 or later. The first time you open it, the system asks whether you want to. Confirm, and that's it.

Always put it in "Applications" before you use it. If you open it straight from the dmg or from "Downloads", it offers to move itself. Let it, or you won't be able to update inside the app later.

## Android and iPhone

The first time you install on Android, the system asks you to allow your browser or file manager to install unknown apps. Allow it, then tap the APK again.

The app on your phone works on its own, with no computer running. That also means it needs its own providers and character cards. If you already play on a computer and want to carry on from your phone, see [Phone and computer together](devices.md).

> **iPhone, iPad:** Each TestFlight beta works for up to 90 days. New versions also come through TestFlight.

## Closing and uninstalling

On a computer, the background server stops by itself about a minute after you close the window. To stop it right away, use **Settings → More → Quit and stop background server**. On Android, swipe the app away from your recent apps and it stops.

On a computer, your cards, chats and settings are not in the program folder. If you delete only the program, your data stays, and you can carry on after installing again. To remove everything, delete the data folder too.

| Platform | Removing the program | Where the data is |
| --- | --- | --- |
| Windows | Stop the background server, then delete the extracted folder and the shortcut. Also delete any older version folders next to it and the folder named `CicaTavern` | `%USERPROFILE%\.cicatavern` |
| Mac | Stop the background server, then move CicaTavern to the Trash. If you ever updated inside the app, also delete `~/Library/Application Support/CicaTavern` | `~/.cicatavern` |
| Android, iPhone, iPad | Uninstall it like any other app | Inside the app: **it is deleted along with it** |

To find the data folder, paste its path into the address bar of File Explorer, or into "Go to Folder" in Finder. Once deleted, it can't be recovered. It also contains your API keys. To keep a copy, export one first in **Settings → More → Backup & moving devices**. Do the same on a phone before you uninstall.

## Common problems

- **Nothing happens when you double-click, or a message says it couldn't start**: run `排查问题（带控制台）.cmd` (the troubleshooting start) in the program folder. The black window shows the reason. [Details, in Chinese](../reference/errors.md#err-launch-failed)
- **It says port 8790 is in use**: the app is probably already running. Open `http://127.0.0.1:8790/` in your browser to check. [Details](../reference/errors.md#err-port-in-use)
- **On a Mac it won't open, or can't reach the server**: if it can't reach the server, press ⌘R. If it won't open, download the dmg and install it again. Your data is not affected. [Details](../reference/errors.md#err-mac-launch)
- **A shortcut you made yourself stopped working after an update**: point it to `CicaTavern.exe` in the `CicaTavern` folder next to the program folder. You won't have to change it again after later updates. [Details](../reference/data.md#update-fixed-folder)

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/install.md)

[Contents](../../guide.en.md) · [Connect a model →](model.md)
