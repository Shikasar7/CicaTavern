# Extensions

An extension is a small program that changes the app itself: how messages look, what is sent when you press send, new buttons and commands. A plugin runs in a small window of its own, and the app controls what it may do. An extension runs in the app's own page, and the app cannot hold it back. This chapter covers what to look at first, how to install one or switch it off, and how to get back if something goes wrong.

## Do this first

1. Open the Workshop, click “Extensions” among the types under “Browse”, pick one and click “Install…”.
2. Read what comes up: what it does, what it uses, and which version its author tested it on.
3. Click “Install and switch on”. The app saves your chats, cards and settings as they are now, then installs it. It works at once.
4. If you don't like it, switch it off in **Settings → More → Extensions** and reload the page.

You can also install an extension file (it ends in `.cicaext`) that an author gives you. Drop it on the app window. On a phone, tap “Import” in the left pane and pick it.

## What to look at before installing

An extension can do anything you can do in this app: read all your chats, change any setting, and use up or take your API keys. The app cannot hold it back, so look at where it comes from:

- **From the Workshop**: someone has read the code of every version before it is listed. “What it uses” on its page says what it touches and which addresses it connects to, and the review checked that against the code. This is not a guarantee, and it does not hold the extension to that list.
- **A file someone gave you**: nobody has reviewed it for you. Only one thing matters: do you trust the person who wrote it? If you are not sure, don't install it.

“Uses your API keys”, “Goes online” and “Exports or restores all of the app's data” are listed first. If you can't think why it needs one of them, hold off and ask whether there is a plugin that does something similar.

Extensions in third-party sources cannot be installed from the Workshop: nobody has read their code for you.

## The switch is for this device only

An extension installed on your computer does not run on a phone that connects to it. Switch it on there yourself. Another browser counts as another device.

Extensions are not part of device sync. A full backup can include them; after an import they are off.

## Installed the wrong one, or it broke something

Before installing, and before every update, the app saves how everything is. Go to **Settings → More → Extensions** and click “Go back…” under the extension:

- Chats, the words of your cards, lorebooks, presets and settings return to how they were before it. Story written since is lost.
- Pictures, music and keys are left alone. Cards and chats made since stay too, and ones deleted into the recycle bin since come back.
- Going back saves another copy first, so if it was a mistake you can “Undo the last time you went back”.

If you just don't want it any more, switch it off or delete it. There is no need to go back. If you do want to go back, click “Go back…” before you delete it: the saved copy goes away with the extension.

## It says an extension “was named malicious and switched off”

The Workshop found out later that something is wrong with it. The app has already switched it off on every device, and it cannot be switched on again. What you should do:

1. Click “Reload the page” to clear what it left on the page.
2. **Replace your API keys.** It may have read them. Revoke the old ones on your providers' websites, make new ones, and enter them in “Model providers”.
3. If your chats, cards or settings look tampered with, click “Go back…” to return to before it was installed.

This works for extensions installed from a file too: if it is the same file as the one named, it is switched off as well.

## The page does not open, or nothing responds

A badly written extension can freeze the page or leave it blank. Your chats are safe. Do this:

1. Close the app and open it again. If the last start with extensions did not work, this one leaves them out, and a line at the top says so.
2. Click “Switch off … only” for the one installed last and keep the rest. If you are not sure, click “Manage extensions”, switch off the ones you suspect, then load the others.

If the page was emptied or covered, “Reopen without extensions” appears after a few seconds. That works too. In a browser you can also add `?extensions=off` to the address.

## After the app is updated

Extensions depend on the app's interface, so a new major version of the app may break one. One that its author has not tested on the new major version is switched off first, and you are told once. You can switch it on anyway, or wait for a new version.

Update one from the Workshop under “Installed” there. If the new version uses more than the old one, you see what was added and are asked first. For one installed from a file, drop the new file on the window. Updating leaves your switches as they are.

## Common cases

- **It says the extension could not start**: the extension itself failed; the app is fine. Send the error log to its author. The log names the extension. [Details, in Chinese](../reference/errors.md#err-extension-failed)
- **“Could not save how things are now”**: most likely the disk is full. Free some space and try again. “Install anyway” works too, but then you cannot go back later. [Details, in Chinese](../reference/errors.md#err-extension-install)
- **A provider stops working after going back**: its address had changed, so its key has to be entered again.
- **No “Extensions” on iPhone**: the iPhone app cannot install extensions for now, and its Workshop does not list them. Plugins work as usual.
- **You want to write one, or publish it in the Workshop**: see [Making extensions, in Chinese](../reference/extensions.md#extensions-make) in the creator kit.

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/extensions.md)

[← Workshop, plugins and mods](workshop.md) · [Contents](../../guide.en.md) · [Phone and computer together →](devices.md)
