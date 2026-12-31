# Updates, data and privacy

Your cards, chats and settings are on your own device, stored apart from the program. Updating or switching versions doesn't lose them. This chapter covers where things are kept, how to update and go back, and what the app connects to.

## Where to go

| What you want | Where |
| --- | --- |
| Update, or go back to the previous version | **Settings → More → Update** |
| See what the app connects to | **Settings → More → Privacy & network** |
| See which card takes up the most space | **Settings → More → Storage** |
| Bring back a card, preset or lorebook you deleted, or undo what a plugin changed | **Settings → More → Changes and recycle bin** |
| Make a backup | **Settings → More → Backup & moving devices** |
| Close the program completely | **Settings → More → Quit and stop background server** |

## Which folder your data is in

| Platform | Location |
| --- | --- |
| Windows | `%USERPROFILE%\.cicatavern`. Paste it into the File Explorer address bar and press Enter |
| Mac | `~/.cicatavern`. In Finder, press ⌘⇧G and paste it |
| Android, iPhone and iPad apps | In the app's own space, which you can't see from outside |
| Phone browser connected to a computer | The copy on the computer |

On a computer you can copy this folder as a backup. Close the program completely before you copy it. You can also move the folder to another drive or a USB stick. [Details, in Chinese](../reference/data.md#data-location)

> **Android and iPhone:** uninstalling the app deletes its data too. Export a backup before you change phones or reinstall. See [Phone and computer together](devices.md).

## How to update

Open **Settings → More → Update** and click “Check for updates”. If there is a new version, a button appears below:

| Platform | What to do |
| --- | --- |
| Windows | Click “Download update”. When it is done, click “Restart and update to …”. The page refreshes by itself |
| Mac | If you see “Download update”, do the same as on Windows. If you only see “Open release page”, download the dmg and drag CicaTavern into "Applications" to replace the old one |
| Android | Tap “Download and install”. The first time, you have to allow "Install unknown apps": turn the switch on, then go back |
| iPhone, iPad | Update in TestFlight |
| Phone browser connected to a computer | Update on the computer |

If GitHub is slow, as it can be from mainland China, click “Download from the mirror in China” next to it. The file is the same.

## Go back after a bad update

On a computer:

1. If the new version can't start, the program goes back to the old one by itself. You don't need to do anything.
2. If it opens but something is wrong, click “Go back to previous version” at the bottom of the “Update” page. Your cards and chats aren't affected.
3. If that button is missing, the old version's folder has probably been deleted, or you updated by hand. Close the program completely, then download the old version from the release page and use that.

So when you are asked about “Clean up old versions” after an update, choose “Keep them for now”. Clean up once you have played for a few days without trouble.

> **Android:** there is no button to go back, and the system doesn't let an older version install over a newer one. If you have a problem, [tell the author](trouble.md) before you think about uninstalling.

## What the app connects to

| Where | When | How to turn it off |
| --- | --- | --- |
| The model, picture and read-aloud services you added | When you use them. They receive the chat and the settings that go with it | Don't add them, and nothing connects |
| GitHub, or cnb.cool, its mirror in mainland China | To check for updates. Only the version number is sent | Untick “Check for updates automatically” on the “Update” page |
| Public sites such as jsDelivr | Some cards load parts of their interface and scripts from there | Untick “Load the Tavern Helper libraries” under “Privacy & network”. Those cards may then not show in full |
| The Workshop's server | After you open the Workshop and agree | **Settings → Workshop → Workshop switches** |
| Addresses written by a card's author | When the card's interface loads pictures or fonts | There is no single switch. Don't install cards you don't trust |

If your version has “Small fixes” on the “Update” page, it also downloads small changes to the interface and its text from the sites listed there. You can turn that off in the same place.

![The “Privacy & network” page lists what the app connects to, with the switch for the script libraries below](../img/privacy.webp)

CicaTavern doesn't collect usage data.

## Where your API key is kept

Model keys are in `providers.json` in the data folder. Keys for read-aloud and other services are in the same folder. They are all plain text, so anyone who opens the folder can read them:

- Don't send the whole data folder to anyone, and don't put it in a shared cloud drive.
- Use a file made with “Export (with keys)” only between your own devices. It asks for a passphrase first, which encrypts the keys.
- Backups and sync leave keys out unless you tick them yourself. If you tick them in a backup, you can set a passphrase to encrypt them.

## Running out of space

**Settings → More → Storage** lists every card and chat by size. You can only look here, not delete. This is the usual way to clean up:

1. Chats with many pictures take up the most space. Delete chats you don't need in the chat list, and delete pictures in batches in “Gallery” in the left pane.
2. Earlier pictures kept after a redraw add up too. Click × on them in the “Earlier pictures” strip where you draw.
3. On Windows, the program folders of old versions aren't counted here. Open “Old version folders” on the “Update” page to clean them up.

## Common problems

- **Checking for updates can't connect**: try again in a while, or download the update by hand from the release page. [Details](../reference/errors.md#err-update-github)
- **After an update the app opens empty, or says “The page could not start”**: the old version is most likely still running in the background. Click “Restart server”. If there is no such button, close the program completely and open it again. [Details](../reference/errors.md#err-boot-modules)
- **A shortcut you made yourself stopped working after an update**: point it to the CicaTavern folder next to it that has no version number in its name. [Details](../reference/data.md#update-fixed-folder)
- **You closed the window, but the server is still running**: with no page open, it quits by itself after about a minute. It doesn't if phone access or “Let other devices connect to sync” is on; then you have to quit it yourself. [Details](../reference/data.md#stop-server)

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/data.md)

[← Phone and computer together](devices.md) · [Contents](../../guide.en.md) · [When something goes wrong →](trouble.md)
