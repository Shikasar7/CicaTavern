# Keeping long stories in order

Once a story runs to dozens or hundreds of turns, this chapter helps you keep the cost from climbing and the model from forgetting. It also shows how to find out why one turn suddenly cost more.

## Start here

You can keep writing without setting anything: when the context is nearly full, it is compacted automatically. Here is where to go when you want to do it yourself. The context is everything sent to the model each turn. It is billed in tokens, and a token is about four letters of English, or one Chinese character.

| What you want | Where to go |
| --- | --- |
| See how long this chat is now | The numbers in “Compact context” in the top bar, for example `86K/1M`: how much is used, then this model's limit |
| Shorten the earlier story now | Click “Compact context” in the top bar (“Compact” on a phone), then “Compact” |
| Change when it compacts automatically | **Settings → Model → Context compaction** |
| Help the model remember details from long ago | “Memory” in the top bar, then tick “Turn on long-term memory (all chats)” |
| See where the last turn's tokens went | “Last turn” in the right pane |
| See what each turn and each model used | “Usage” at the bottom of the left pane |

## When to compact

Compacting has the model write the earlier story up as a story archive. After that, each turn sends only the fixed parts such as the card, the archive, and the last two turns word for word, not the whole history. Writing the archive uses about as much quota as one turn.

- **Normally you can leave it alone.** By default it compacts once when 70% of the model's limit is used.
- **Each turn costs too much**: compact by hand first. If this keeps happening, lower “Compact at what percentage of the context”. With a model limit of 1 million, it waits until a turn reaches 700,000 tokens. Setting it to 30% saves a lot.
- **You are about to switch models**: compact first, then switch. If you have written 6 or more turns since the last compaction, the app asks “Compact before switching models?”. Choose “Compact, then switch”.
- **A long part of the story has just ended**: this is a better moment than the middle of a fight. The archive won't contain a half-finished scene.

Don't compact too often. Each time, the next turn has to write the cache again, and another layer of detail is lost.

## What compacting loses

| Kept | Blurred or lost |
| --- | --- |
| All the text you can see. Scroll up and it is there | The exact words of early dialogue, apart from a few important lines |
| Variables and the values in the status bar | Where small items came from, casual promises, names of passers-by |
| The card, lorebooks and preset | How scenes from long ago were written |

The text is still there. The model just no longer reads it. So take a minute after compacting to look over the archive: click “View / edit” under that reply, add what was missed, correct any wrong names, and click “Save changes”. From then on the model goes by this archive, so a correction here works better than a reminder in the chat. How to edit the archive or undo it: [Details, in Chinese](../reference/memory.md#context-recap)

## Should you turn on long-term memory?

It is off by default and still experimental. When it is on, each compaction also notes down people, events, items and promises one by one in the “Memory book”. When a later turn mentions one of them, the related entries are sent to the model, and “Recalled” appears under the reply with the names of those entries.

- **Turn it on** if the story has already been compacted, or is sure to be long, and you care about old promises and old items. It adds almost no cost day to day, just a little more writing at each compaction.
- **Leave it off** if the story ends within a few dozen turns, or the model's limit is so large that you have never compacted. Until you compact, all the text is still being sent, so the memory book is written but not used.

To have things noted down without waiting for a compaction, also turn on “Tidy while playing” in **Settings → Model → Long-term memory (Beta)**. It makes one extra model call every few turns, 10 by default.

If something never gets recalled, its keywords are probably incomplete. Find the entry in the memory book, click “Edit”, and add the names the story really uses for it.

## Why this turn suddenly cost more

The model service remembers what the last turn sent. This is called the cache. If the next turn begins the same way, that part is billed at a much lower price. CicaTavern only adds new text at the end each turn, so most of it normally hits the cache. When the beginning changes, everything after the change is billed at full price once.

![Fixed content stays at the beginning, and each turn only adds to the end](../img/cache.webp)

| What you just did | What to do |
| --- | --- |
| Switched models | Each model has its own cache. Compact before you switch, and don't switch back and forth |
| Edited the card, a constant lorebook entry (one sent every turn) or the preset, and clicked “Apply to this chat” | Save up your changes and apply them once |
| Edited or hid a very early message | Everything from that message on is billed again, so think before you edit |
| Came back after a long break | The cache has expired. With the Anthropic API, you can set “Cache lifetime (Anthropic API)” to “1 hour” under “Advanced” in the provider's settings |
| Just compacted, or turned web search on or off | This is normal. Only this turn costs more |

Each of these affects one turn, and the next is back to normal. If every turn has a low hit rate, the cause is the provider. Which providers can hit the cache: [Details](../reference/model.md#prompt-cache-providers)

## See what each turn costs

- **The last turn**: “Last turn” in the right pane. The higher “Cache hit” is, the more you save. Below 80% it turns a warning color. If you use a relay, keep an eye on “Model returned”: when the relay changes routes, the cache breaks, and this is where it shows.
- **Over time**: “Usage” at the bottom of the left pane, then “Today”, “7 days” or “30 days”. In “Input per call” each bar is one call to a model. A bar where “Uncached input” or “Cache write” suddenly jumps is an expensive turn. Click “Show per-call table” for the exact numbers.

“Equivalent cost” is an estimate for Claude only, based on Anthropic's public prices. Other models show “—”. What you really paid is on your provider's bill. Everything in the usage window: [Details](../reference/memory.md#usage-dashboard)

> **Phone:** open the right pane with the icon at the far right of the top bar, and the left pane with the one at the far left.

## Common problems

- **You just compacted, and a few turns later it is full again**: the card, constant lorebook entries and preset are sent every turn, and compacting can't shrink them. Change long constant entries to trigger on keywords, or raise the compaction percentage. [Details](../reference/memory.md#context-meter)
- **“The compaction didn't work” pops up**: click “Try again” first. If that fails, pick a model with a larger context below it and click “Compact with it”. [Details](../reference/errors.md#err-compaction-too-long)
- **Sending a message says the chat is too long**: click “Compact and retry” on that notice. After compacting, your message is sent again automatically. [Details](../reference/errors.md#err-context-full)
- **The archive is poor and you want to redo it**: if you haven't written on yet, click “Compact context” again. You can pick another model to rewrite it. Or click “Undo compaction” in the archive window.
- **You edited the card or preset, but the chat hasn't changed**: an old chat still uses the version it started with. Click “Apply to this chat”, or use **Settings → More → Rebuild this chat's prefix**. [Details](../reference/memory.md#prefix-rebuild)

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/memory.md)

[← Your persona, styles and presets](writing.md) · [Contents](../../guide.en.md) · [Steer the story →](steer.md)
