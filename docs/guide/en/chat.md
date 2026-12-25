# Read, write, retry

When a turn goes wrong, there are several ways to fix it, and most of them keep the original version. This chapter explains which one to use when, then covers choices and finding old passages.

## Which fix to use

| What's wrong | What to do |
| --- | --- |
| You don't want any of it and would like another version | Click “Regenerate” under the latest reply |
| Only a few words or a sentence or two are off | Click the pencil, “Edit”, and change the text directly |
| Your own last message wasn't clear | Click “Edit & resend” under that message, change it and send it again |
| The reply stopped halfway | Click “Continue” to go on from where it broke off |
| The story went off track a few turns ago | Go back to the last good reply, click “⋯”, then “Roll back to here”, and write on from there |
| You want to try another direction without folding away what came after | Click “Branch from here” under that reply, then send a message |
| You want to play both lines seriously | Click “⋯”, then “Branch to new chat”, to get a separate chat |

If you're not sure, try “Regenerate” first. If two or three versions in a row come out much the same, the problem is further up. Use “Edit & resend” to say clearly what you want. It costs less than regenerating again and again.

“Edit” doesn't call the model. It overwrites the text, and the model reads your edited version from then on. If a reply shows a bad habit, such as using the same metaphor every time, fix it early. Otherwise the model will copy it from the earlier text.

![A reply with its choices underneath](../img/chat-reply.webp)

> **Phone:** Earlier replies and your own messages show only “⋯”. All these buttons are in there.

## Where the old version went

“Regenerate”, “Continue” and “Edit & resend” all write a new version. `‹ 2 / 2 ›` appears under the message, and you can switch between versions with the arrows on either side. The story goes on from the version you leave showing, and values such as affection and money change with it. Each extra version costs one more turn of usage.

After you roll back, the bottom of the chat says how many turns were folded away, with “Restore” next to it. If you just write on, you start a new branch. You can still go back to the old one with `‹ ›` on the next message.

“Delete this message” is different. You can click “Undo” right after deleting, but once you've played the next turn, the message is gone for good. Deleting also doesn't change any values back. If you want the model to stop reading a turn but want to keep it for yourself, use “Hide this round” under “⋯”.

## Choices

With the app's own presets, each reply ends with four choices. Click the text of a choice to put it in the input box. You can click several, edit them and send them together. Click the arrow on the right to send one straight away.

- You don't like any of them: click “New choices”. Only the choices are rewritten, not the story.
- This turn has no choices: they are usually added automatically. If that didn't work, click “Write choices”.
- You don't want choices: click “Quick toggles” to the left of the input box, set “Choices” to “Off”, then click “Apply”.

Choices are only suggestions. You can always write whatever you like.

## Show the model a picture

Click the picture button to the left of the input box and choose your pictures. On a computer you can also paste a screenshot, or drop pictures on the input box. A message takes up to 4, with or without words.

- You need a model that can see pictures. If the button is grey, this model can't: switch to one that can.
- The model sees the latest 4. Older ones, and those that were compacted away, are marked “No longer seen”. Pictures count towards your usage every turn, so when one is no longer needed, open it and choose “Stop sending it”.
- Dropping a picture anywhere else imports it instead of sending it.

Pictures are made smaller and lose their location data on your device before they are sent. If you switch providers, the new one also gets the pictures still in the context. [Details, in Chinese](../reference/chat.md#chat-pictures)

## While you wait for a reply

You can switch to another chat or close the page. The reply is written in the background and will be there when you come back. On Android, don't swipe the app away from your recent apps, because that stops it. If the reply is going wrong, click the stop button. What has been written so far is kept. If nothing had been written yet, your message goes back into the input box. You are still charged for what was sent before you stopped.

On a computer, Enter sends and Shift+Enter starts a new line. On a phone keyboard, Enter starts a new line.

## Finding old passages

Click the clock icon, “History”, in the top bar. On a computer you can also press Ctrl+K (⌘K on a Mac). Type a word to search, or a number to jump to that turn.

When a chat has more than 50 turns, only the most recent part is shown when you open it. The top says how many earlier rounds are “not shown”. They are all still there: click “Show all” to show them. Until then, your browser's own Ctrl+F can't search the whole chat, so search in “History” instead.

To keep a copy to read outside the app, click ⇩ on the chat's row in the left pane and choose “Text (.txt)” or “Markdown (.md)”.

## Common problems

- **Replies keep getting cut off halfway**: read the note under the reply. If it hit the output limit, raise “Max output tokens” under “Advanced” in the provider's settings. If it says something like “⚠ Cut off upstream, not finished”, the model's side or the network broke off: click “Continue” first. [Hitting the limit (in Chinese)](../reference/errors.md#err-truncated), [cut off upstream (in Chinese)](../reference/errors.md#err-reply-upstream-end)
- **The reply has no text, or was blocked by a content check**: reword your last message and send it again, or switch models. If an earlier turn keeps triggering the check, hide that turn. [Details, in Chinese](../reference/errors.md#err-no-text)
- **You changed a number in a reply, but the state didn't change**: editing the text doesn't recalculate the state. Click “Edit” next to “State” in the right pane and change the value there. [Details](../reference/chat.md#chat-edit-message)
- **You can't delete or hide a very old message**: once the context has been compacted, the model reads only the story archive, so deleting the original text has no effect. Edit the archive instead. [Details](../reference/errors.md#err-delete-message)
- **You want to know which commands you can type**: type `/` in the input box. A list shows what each one does and which card or plugin it comes from. [Details](../reference/chat.md#chat-commands)
- **You want to hide many turns at once**: type `/hideold` in the input box, press Enter, and choose to keep only the latest few messages. [Details](../reference/chat.md#hide-floors)

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/chat.md)

[← Moving from SillyTavern](from-sillytavern.md) · [Contents](../../guide.en.md) · [Your persona, styles and presets →](writing.md)
