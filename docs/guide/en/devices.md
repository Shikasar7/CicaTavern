# Phone and computer together

Your phone and computer can share the same data, keep a copy each that stays in sync, or you can move everything once. Choose one of the three, then follow its section.

## Which one to choose

| What you want | Use | Where the data is | What it needs |
| --- | --- | --- | --- |
| Carry on a chat from your computer on your phone | Phone access | Only on the computer | The computer stays on |
| Play on the phone without the computer, with the same content on both | Device sync | A copy on each | CicaTavern installed on both, and both on the same local network while syncing |
| Move to a new computer or phone, or keep a backup | Backup & moving devices | One zip file | You export and import by hand |

If your computer is usually on, start with phone access. There is nothing to install on the phone and no API key to enter again. If you are often away from the computer, install the app on the phone and pair the two for sync.

## Use your computer's CicaTavern from your phone

1. On the computer, open **Settings → Connection → Phone access**, set “Who can open it” to “Same Wi-Fi or Tailscale”, and click “Save”.
2. Click **Settings → More → Quit and stop background server**, then open the app again from its desktop icon. You must restart this once after changing the setting.
3. Go back to “Phone access”, click “QR code” on the “Same Wi-Fi” line, and scan it with your phone's camera. If the computer uses a network cable, use the “Wired LAN” line instead.
4. If you plan to keep using it, choose "Add to Home Screen" in the phone browser's menu and open it from that icon from then on. On an iPhone, use Safari.

![The “Phone access” page, with a “QR code” button next to each link](../img/access.webp)

The link and the QR code contain an access code. Anyone who has it can use your model quota, so don't post it in group chats, and don't forward the port to the internet.

To play away from home, install Tailscale on both the computer and the phone, sign in to the same account, and use the “Tailscale (away from home)” link. The computer has to be on and must not go to sleep.

## The phone can't open the link

Check these in order. The first three are the most common:

1. “Phone access” says “Set to LAN. After the server restarts, links for your phone appear here.” This means you haven't restarted yet. Do step 2 above.
2. The phone and the computer must be on the same Wi-Fi. Guest networks usually don't let devices reach each other.
3. Windows treats this Wi-Fi as a "Public network", or the firewall is blocking Node.js. Change the network to "Private network", and allow inbound connections for Node.js in Windows Firewall. On a Mac, go to "Network → Firewall" in System Settings and allow incoming connections for CicaTavern.
4. Don't use the links under “Other addresses (N), rarely useful for phones”.
5. If the page opens but asks for the access code, paste the whole link.

## Keep two devices in sync automatically

1. On the computer, open **Settings → More → Device sync** and tick “Let other devices connect to sync”. If a Windows firewall prompt appears, allow "Private networks".
2. On the computer, click “Add a device…”. A 6-digit pairing code appears and is valid for 5 minutes.
3. In the app on the phone, open the same page and tap “Connect to another device”. Once it finds the computer, enter the pairing code and tap “Pair”.

If the phone can't find the computer, type in the address shown on the computer's page, such as `192.168.1.20:8797`. Its port is not the one phone access uses.

> **iPhone and iPad:** the first time, the system asks whether the app may use the local network. Tap Allow.

Once paired, the two sync by themselves whenever both are open. Two things to know:

- Providers and keys are not synced by default, so you need to [connect a model](model.md) on the phone yourself. To bring them along, tick them under “What to sync…” on both devices.
- You don't need a computer: phones and tablets can sync with each other directly (since 4.0.1). On one, tap “Let another device connect”; on the other, tap “Connect to another device” and enter the pairing code. They sync only while the app is open on both.

## Move once

1. On the old device, open **Settings → More → Backup & moving devices**, click “Export a backup…”, tick what to bring, and click “Export”.
2. Copy the zip to the new device. On the same page there, click “Import from a backup…” and choose it.
3. Look over what is inside and click “Import”. When it finishes, click “Reload the page”.

Importing merges. It doesn't erase what is on the new device. Where both have the same thing, you choose which to keep. “Keys” is not ticked by default, and the safest way is to enter your key again on the new device. If you do take the keys along, set a passphrase: they are encrypted, and importing them asks for it. Without one, delete the zip once you are done. If you forget the passphrase, only the keys are lost.

To move a single chat, click “⇩” on its row and choose “Chat package (.tavernchat)”. On the other device, use “Import archive”. That device needs to have the card first.

## Get notified when a reply is ready

Open **Settings → More → Reply alerts**, turn on **Notify me when a reply is ready**, allow notifications and send a test. This preference applies to this device only. Once you switch away, you get an alert when the full reply has been saved. Alerts never include character names or chat text. Click the alert to return to the chat.

The Android app can also show progress while in the background. Phones with Live Updates may show elapsed time in the status bar. If you only see a progress notification, check **Live Update settings**. Some OPPO phones have a separate Fluid Cloud switch. Leave progress off for completion alerts alone. For banners, check your phone's settings for both the app and the Reply ready notification category.

On a computer, keep the tab you sent the message from open. The tab title changes even if the browser blocks notifications. To enable system notifications, use localhost or HTTPS and allow notifications in the site settings next to the address bar.

## Common problems

- **Replies stop when you switch away from the app on your phone**: the phone's system paused the app. On the phone, open **Settings → More → Background** and go through the four items there once. This doesn't affect a phone browser connected to your computer, because the reply is written on the computer. [Details, in Chinese](../reference/devices.md#phone-background)
- **Sync can't reach the other device**: first see whether CicaTavern is open on the computer, then whether both are on the same Wi-Fi. [Details](../reference/errors.md#err-sync-unreachable)
- **The pairing code is wrong**: one wrong try makes it invalid. Click “Get a new pairing code” on the computer. [Details](../reference/errors.md#err-sync-pair-code)
- **“Waiting for you (N)” appears after a sync**: the same thing was changed on both sides. If you aren't sure, click “Save a copy” where it is offered, and both versions are kept. [Details](../reference/devices.md#lan-sync-conflicts)
- **Something disappeared after a sync**: open “Sync history and sync recycle bin” and click “Undo this”, or click “Restore” in the recycle bin. Deleted things are kept for 30 days.

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/devices.md)

[← Extensions](extensions.md) · [Contents](../../guide.en.md) · [Updates, data and privacy →](data.md)
