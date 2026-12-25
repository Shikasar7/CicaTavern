# Extensions

An extension is a small program that changes the app itself: how messages look, what is sent when you press send, new buttons and commands. A plugin runs in a small window of its own, and the app controls what it may do. An extension runs in the app's own page, and the app cannot hold it back. This chapter covers what to look at first, how to install one or switch it off, and how to get back if something goes wrong.

## Do this first

1. Get the extension file (it ends in `.cicaext`) and drop it on the app window. On a phone, tap “Import” in the left pane and pick it.
2. Read what comes up: what it does, and which version its author tested it on.
3. Click “Install and switch on”. The app saves your chats, cards and settings as they are now, then installs it. It works at once.
4. If you don't like it, switch it off in **Settings → More → Extensions** and reload the page.

## What to look at before installing

An extension can do anything you can do in this app: read all your chats, change any setting, and use up or take your API keys. Nobody has reviewed it for you. The Workshop has no extensions; they come straight from their authors.

So only one thing matters: **do you trust the person who wrote it?** If you are not sure, don't install it. Ask whether there is a plugin that does something similar.

## The switch is for this device only

An extension installed on your computer does not run on a phone that connects to it. Switch it on there yourself. Another browser counts as another device.

Extensions are not part of device sync. A full backup can include them; after an import they are off.

## Installed the wrong one, or it broke something

Before installing, and before every update, the app saves how everything is. Go to **Settings → More → Extensions** and click “Go back…” under the extension:

- Chats, the words of your cards, lorebooks, presets and settings return to how they were before it. Story written since is lost.
- Pictures, music and keys are left alone. Cards and chats made since stay too, and ones deleted into the recycle bin since come back.
- Going back saves another copy first, so if it was a mistake you can “Undo the last time you went back”.

If you just don't want it any more, switch it off or delete it. There is no need to go back. If you do want to go back, click “Go back…” before you delete it: the saved copy goes away with the extension.

## The page does not open, or nothing responds

A badly written extension can freeze the page or leave it blank. Your chats are safe. Do this:

1. Close the app and open it again. If the last start with extensions did not work, this one leaves them out, and a line at the top says so.
2. Click “Switch off … only” for the one installed last and keep the rest. If you are not sure, click “Manage extensions”, switch off the ones you suspect, then load the others.

If the page was emptied or covered, “Reopen without extensions” appears after a few seconds. That works too. In a browser you can also add `?extensions=off` to the address.

## After the app is updated

Extensions depend on the app's interface, so a new major version of the app may break one. One that its author has not tested on the new major version is switched off first, and you are told once. You can switch it on anyway, or wait for a new version: drop the new file on the window to update.

## Common cases

- **It says the extension could not start**: the extension itself failed; the app is fine. Send the error log to its author. The log names the extension. [Details, in Chinese](../reference/errors.md#err-extension-failed)
- **“Could not save how things are now”**: most likely the disk is full. Free some space and try again. “Install anyway” works too, but then you cannot go back later. [Details, in Chinese](../reference/errors.md#err-extension-install)
- **A provider stops working after going back**: its address had changed, so its key has to be entered again.
- **No “Extensions” on iPhone**: the iPhone app cannot install extensions for now. Plugins work as usual.
- **You want to write one**: see [Making extensions, in Chinese](../reference/extensions.md#extensions-make) in the creator kit.

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/extensions.md)

[← Workshop, plugins and mods](workshop.md) · [Contents](../../guide.en.md) · [Phone and computer together →](devices.md)
