# Edit and check a card

You can change anything on a character card: its text, its greetings and its status bar. Edit it by hand, or say what you want and let the model do it. If you aren't sure a card is sound, the app can check it, or the model can play a few rounds for you.

## Do this first

Click “⋯” next to the card in the left pane and choose “Edit card”.

| What you want | How to do it |
| --- | --- |
| Change the name, tags or a few words | Edit on the left. Click anywhere else and it is saved |
| Change the tone or add a character, so that several places change together | Use “Edit by chat” on the right and say what you want |
| Rewrite just one passage | Click “Change with feedback” next to it |
| Change only how the status bar looks | Click “Adjust style” under “Status bar” |
| Find out whether anything is wrong with the card | Choose “Check this card” in “⋯” |

![Edit each part of the card on the left, or say what to change on the right; old and new text are marked side by side](../img/card-edit.webp)

Editing by hand is free. Editing by chat sends one request per message. Before a big change, click “Export PNG” to keep a copy (“Export JSON” if the card has no avatar). If the edit goes wrong, you can import it again.

## Edit by chat

1. Say what to change in the box on the right and click “Send”. Be specific, for example "Make her speak more coldly, and change the greeting to match".
2. Compare the old and new text of each change. Untick the ones you don't want.
3. Click “Apply N ticked changes”. Until you do, nothing on the card has changed.
4. If you don't like the result, click “Undo this change”. Do it soon: once you ask for something else or edit the card elsewhere, it can no longer be undone.

To give the model reference material, click “Attach file”. To have it work from a story you have played, click “Read a chat”. [Details, in Chinese](../reference/edit.md#card-edit-talk)

> **Phone:** the two sides become two tabs at the top, “Card” and “Edit by chat”.

## Do existing chats change?

What has already been written stays as it is, and nothing is lost. Whether later replies use the new text depends on what you changed:

| What you changed | New chats | The chat you are playing |
| --- | --- | --- |
| Anything marked “Fixed prefix”, such as the description or personality | Use it right away | Uses it only after you click “Apply to this chat” |
| Lorebook entries that are always on | Use it right away | Same as above |
| Lorebook entries that appear when a keyword comes up | Use it right away | Uses it from the next turn |
| Greetings | Use it right away | No change |
| Status bar look, cover page | Use it right away | Switches to the new look at once |

The “Fixed prefix” is the opening part that goes to the model unchanged every turn. While it stays the same, the provider can reuse its cache and charge you the lower price, so the app never swaps it without telling you. After you click “Apply to this chat”, the next turn has to write the cache again and costs a little more. It's best to finish all your edits, then click it once.

If you didn't click it at the time, open that chat later and go to **Settings → More → Rebuild this chat's prefix**. [Details](../reference/cards.md#card-edit-prefix)

## Change how the status bar looks

The status bar sits below a reply and shows things like affection or the time of day. These values change with the story and are called variables. A card without variables has no status bar. To add one, click “Change with feedback” under “Status bar” and say what it should keep track of.

Click “Adjust style” under “Status bar”, then:

- **Try “Theme” first.** It's free, and the preview changes as soon as you pick one. “Layout”, “Motion”, and the name and display of each item are here too.
- **If no theme suits you, use “Custom look”.** Describe the feel you want in a sentence and click “Have the model design”. This sends requests. If you like the result, click “Use this look”.

Either way, finish by clicking “Save”. The look is only for you. It isn't sent to the model and doesn't affect the story, so change it as often as you like.

![Twelve status bar themes showing the same values in different styles](../img/bar-themes.webp)

On some cards the author built the status bar's interface. It can't be adjusted here, and the window will say so. [Details](../reference/edit.md#status-bar-skin)

## Check and test play

| | Check this card | Trial run |
| --- | --- | --- |
| What it does | Checks how the card is written: format, missing parts, obvious mistakes | The model takes the player's part, really plays a few rounds, then looks for problems |
| Cost | Free. Only “Ask a model” sends requests | 2 requests per round, plus 1 for the final review |
| When to use it | Right after you import or edit a card | For a card you wrote yourself, or after big changes |

**The check** sorts what it finds into “Won't work”, “May be a problem” and “Could be better”. Fix the first group first. You can ignore the last group and still play. For each item you can choose “Take it” or “Ignore”. Items marked “Look first” change how the card plays, so read them before you decide. Anything you have taken can be undone under “Applied”.

**To start a trial run**, click “Trial run…” in the check window. It plays 6 rounds by default, which is 13 requests. You see the approximate cost beforehand, and nothing is sent until you click “Start”. The trial doesn't appear in your chat list. For problems in the report, click “Fix in Check”, then run it again. [Details](../reference/edit.md#card-trial)

## Common problems

- **You changed the character, but the replies are the same**: most likely you didn't click “Apply to this chat”. Look up what you changed in the table above. [Details](../reference/faq.md#faq-settings-not-applied)
- **You asked the model for changes, and it only talked, with nothing to tick**: ask again and be more specific about where to change and what it should say. If that doesn't help, switch to a stronger model.
- **You can't undo a suggestion you took from the check**: that passage was changed again later. Undo the later change first, then this one. [Details](../reference/errors.md#err-check-undo)
- **The custom look says some things aren't right**: if they are minor, use it as it is. To fix them, click “Have the model fix these”. Each click sends a request. [Details](../reference/errors.md#err-status-skin)
- **You imported the card again and your edits are gone**: if you chose to update the existing card, the whole card is replaced by the one in the file. Export a card you have edited before you import a new version.

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/edit.md)

[← Create a card](create.md) · [Contents](../../guide.en.md) · [Workshop, plugins and mods →](workshop.md)
