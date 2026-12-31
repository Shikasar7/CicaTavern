# Workshop, plugins and mods

The Workshop is where people share cards, plugins, writing styles, lorebooks and more. Installing one takes a few clicks. This chapter covers how to install things, how to go back, what to look at first, and how to publish your own work.

## Do this first

1. Click “Workshop” at the top of the left pane. The first time, it tells you what it connects to. Click “Agree and open the Workshop”.
2. Pick something under “Browse”. Open it and read the description and the “Scripts” section.
3. Click “Install…”, read what will change, then click “Install”.
4. If you installed the wrong thing, click “Undo this install” right away. Everything this install added is removed.

You don't need to sign in to browse or install. You do need to sign in to like, comment, follow or publish.

![The Workshop list, an item's page, and the summary before installing: what will change and which cards it goes on](../img/workshop.webp)

## Where to find it after installing

| What you installed | What to do next |
| --- | --- |
| Card | Find it among the cards in the left pane and start playing |
| Lorebook, regex set | It does nothing until it is on a card. Tick the cards when you install, or click “Put on cards…” later under “Installed” |
| Plugin | It is off after installing. Turn it on in **Settings → More → Plugins** |
| Extension | It is on at once, on this device only. Switch it on yourself on the others. See [Extensions](extensions.md) |
| Mod | An add-on for one particular card, and it stays with that card. If you don't have the card, it is installed too |
| Preset, writing style, theme | Choose it in the settings for that feature |

Under “Installed”, mods are listed below their card. You can turn them on or off and change their order. [Details, in Chinese](../reference/workshop.md#workshop-mods)

## Update, go back, uninstall

All of this is under “Installed” in the Workshop. Click an item's row to open it:

- **Update**: click “Update” there, or “Update all (N)” at the top. The app only tells you about updates; it never installs them by itself. If you don't want one, click “Ignore this version”.
- **Go back**: if the new version doesn't work well, click “Roll back to …” to reinstall the previous one. The button is missing when the Workshop has no earlier version.
- **Uninstall**: click “Delete”, or “Uninstall” for a mod. To clear out several at once, click “Select” above the list, tick them and click “Uninstall…”. The next window says what uses each one; those in use are not ticked for you.

An update stops to ask you in two cases:

- **You have edited the item**: the default is “Don't update”. If you want the new version and your own edits, choose “Install as a new card and keep my changed one”.
- **The new version can do more than the old one**: look at what was added. If you can't see why it needs that, choose “Stay on this version”. After an update your earlier choices stay as they are.

Cards, presets, lorebooks and styles you delete go to the recycle bin. Restore them within 30 days in **Settings → More → Changes and recycle bin**. A restored copy is your own and gets no more workshop updates. Deleting a plugin deletes the data it stored, so export anything you want to keep from the plugin's window first.

## What to check before installing

Cards and plugins can contain scripts, which are small programs that run by themselves. The “Scripts” section on an item's page lists what they can do and which addresses they connect to. The app blocks any connection that isn't listed.

Extensions are different: they change the app itself, and the app cannot hold them back. “What it uses” on an extension's page was checked against its code at the review. Read [Extensions](extensions.md) before you install one.

Look at the badge first. “Reviewed” means someone looked at it and found no problem at the time. It is not a guarantee. “Third-party · not reviewed” means nobody has checked it for you.

Then look at what it can do:

| It says | Should you worry? |
| --- | --- |
| Add a panel in the right column, play sounds, add buttons above the input box | Usually not |
| Read and edit the latest few messages | It can see your story. If it can also go online, consider whether the story might be sent somewhere |
| Send messages for you by itself, call the model by itself | It spends your money: every call is billed |
| Connect to the internet | Look at the address and ask whether it fits what the item is for |
| Change the requests to the model and the replies | Be most careful with this one. Everything passes through it, and it can also break caching and send extra requests |
| Load code from the web and run it | The code that runs may not be the code you installed. Install it only if you trust the author |

## What to choose when it asks for permission

- **It wants to send messages or call the model by itself**: you are asked the first time it tries. If you can't think of a reason for it, don't allow it. The other features usually still work. A card's interface also asks before going online. A plugin's addresses are listed before you install it, so it doesn't ask again when it uses them.
- **“A plugin wants to change requests”**: you are asked before the first message is sent. Click “Allow” only if this is what you installed the plugin for. It can't get at your API key.
- **Changing your presets, personas, cards and lorebooks**: you aren't asked. A notice at the bottom says what was changed; click “Undo” there to take it back, or do it later in **Settings → More → Changes and recycle bin**.
- **“Trust this plugin”**: this is separate from turning the plugin on. Only after you click it can the interface the plugin writes into your chats run scripts. If you don't, that interface still shows, but its buttons may do nothing.

You can change your mind later. For a plugin, go to **Settings → More → Plugins** and click its name, then “Permissions…”. Everything it can do is there. It asks before it sends messages, calls the model or changes requests; the rest are on once the plugin is installed: turn off what you don't want, one by one. Updating the plugin doesn't touch your choices, and anything it adds is marked “New”. For a card, use “Card UI permissions…” in the card's “⋯”, where you can also turn off all of the card's scripts. [Details](../reference/workshop.md#plugins)

![The plugin window with its switch, abilities and permissions; on the right, a panel the plugin added to the right column](../img/plugins.webp)

## Publish your own work

1. Click “Publish” in the Workshop, pick something of yours, and click “Publish…”. For a card, you can also choose “Publish to Workshop…” in its “⋯”.
2. Follow the pages. First comes a check. If there are scripts, explain why they are needed. Then fill in the description, rating and license, and read the declaration.
3. Sign in, set your author handle, and click “Submit for review”. The handle can't be changed once set, so think it over first.
4. See the result under “My submissions”, usually within a few days. Your work is listed only after it is approved.

To update a work later, publish it again with a new version number and a note on what changed. To take it down, click “Withdraw from Workshop” under “My submissions”. [Details](../reference/workshop.md#workshop-publish)

The first time you publish, the app creates an author key. You need it to update your work. It exists only on this device, and backups don't include it. Before you change devices, click “Export key” and keep the file somewhere safe.

You can't publish a card you installed from the Workshop as your own work, but you can turn your changes into a mod: choose “Make a mod…” in the card's “⋯”. To write a plugin, see the developer tutorial on the publishing page, or the plugin reference. [Details](../reference/workshop.md#plugins-make) You can publish extensions too. Someone reads all of the code at the review, so it takes longer: see [Making extensions, in Chinese](../reference/extensions.md#extensions-make).

## Common problems

- **The Workshop won't open, or the list doesn't load**: it is most likely your network. Look at **Settings → Connection → Network proxy** first. [Details](../reference/errors.md#err-workshop-unreachable)
- **You installed a plugin and nothing appeared**: plugins are off after installing. Turn it on in the plugin window.
- **You installed a lorebook or regex set and it does nothing**: it isn't on a card yet. Click “Put on cards…” under “Installed”. [Details](../reference/errors.md#err-workshop-attach)
- **The sign-in code never arrives**: there is a list of things to check. [Details](../reference/errors.md#err-workshop-login-email)
- **You can't find a certain item**: it may have been taken down, or its rating may be hidden. For 15+, look in **Settings → Workshop → Workshop switches**. 18+ is hidden by default: turn it on under “Sources” in the Workshop and confirm that you are an adult.

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/workshop.md)

[← Edit and check a card](edit.md) · [Contents](../../guide.en.md) · [Extensions →](extensions.md)
