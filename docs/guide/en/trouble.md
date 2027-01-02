# When something goes wrong

Start by pasting the message you see into the “Search, or paste an error message” box at the top of the guide. For most errors it finds the cause and the fix, and it works offline.

If the message has gone, find it in **Settings → More → Error log**. If the search finds nothing, there is “Ask the assistant” below the results. It puts your question into a new direct chat for you to send, and uses your model quota.

If there was no message, look for what you see below.

## Messages won't send

Look at what the message says:

| The message mentions | Do this first |
| --- | --- |
| “the API key is invalid or lacks permission” | Copy the key again, paste it, and click “Fetch model list”. [Details, in Chinese](../reference/errors.md#err-provider-key-rejected) |
| “can't be reached”, “check the Base URL, your network and the proxy settings” | If you are in mainland China and the service is abroad, look at **Settings → Connection → Network proxy** first. The proxy is in use only if the line below says “Now using …”. [Details](../reference/errors.md#err-provider-unreachable) |
| 429, rate limit, quota used up | If you sent too many in a minute, wait a little. If today's quota or your balance is used up, use another key or top up. [Details](../reference/errors.md#err-provider-rate-limit) |
| 404, or “answered with a web page” | The address or the model ID is wrong. Create a new provider from a template and choose the model from the list. [Details](../reference/errors.md#err-provider-404) |
| Overloaded, server error | The problem is on their side. Try again in a few minutes, or switch models. [Details](../reference/errors.md#err-provider-server-error) |
| “This chat is longer than the model can read at once” | Click “Compact and retry”. [Details](../reference/errors.md#err-context-full) |
| “returned no text”, moderation, content filter | Try once more. If it still fails, reword your latest input or switch models. [Details](../reference/errors.md#err-no-text) |

If you can't tell which it is, send one message with a model from another provider. If that works, the problem is with the first provider.

## A reply stops halfway

Look at the small label below the reply. What was written is kept, and you can click “Continue”.

1. “⚠ Cut off at the output limit”: if this happens often, open “Advanced” for that provider and raise “Max output tokens” (the most it can write at once), for example to 64000. Thinking counts toward this number too. [Details](../reference/errors.md#err-truncated)
2. “⚠ Cut off upstream, not finished” or “⚠ Upstream stopped mid-sentence”: the provider, or the network in between, broke the connection. If it keeps happening, switch to another proxy node or another model. [Details](../reference/errors.md#err-reply-cut-upstream)
3. “⚠ Cut by upstream's content check”: continuing often stops at the same place. Reword your latest input or switch models, then click “Regenerate”.

If replies on your phone stop whenever you switch to another app, the system is pausing the app in the background. See [Phone and computer together](devices.md).

## The card's interface or status bar is wrong

1. It is blank or part of it is missing: tick “Load the Tavern Helper libraries” in **Settings → More → Privacy & network**, click “Save”, and open the chat again. If it was already ticked, your network most likely can't reach the site that hosts the components.
2. Buttons do nothing: you may have refused permission earlier. Open “⋯” on the card, choose “Card UI permissions…”, and change it back.
3. The values don't follow the story: click “Fix” or “Write variables” below the latest reply. If neither is there, click “⋯” and choose “Check this round's variables”. [Details](../reference/cards.md#mvu-turn-issues)
4. If it is none of these, open “⋯” on the card and choose “Check this card”. It lists what is written wrong and which scripts won't work here.

If you changed the card, writing style or preset, older chats don't pick it up by themselves. You have to apply the change. [Details](../reference/faq.md#faq-settings-not-applied)

If the whole page freezes after you open a certain chat, close the app and open it again. It looks for the cause by itself. [Details](../reference/errors.md#err-chat-froze)

## Slow or expensive

1. The first word takes a long time: the model is most likely thinking. See [Connect a model](model.md) for where to turn thinking off.
2. The chat gets slower and more expensive as it goes on: click “Compact context” in the top bar. It turns the story so far into an archive, and you play on from there.
3. It suddenly costs more: look at “Cache hit” under “Last turn” in the right column. The cache is the earlier text the provider remembers, and it is much cheaper. Switching models, editing settings or a long break means it has to be stored again, and the turn after that is back to normal. If it is always low, check which providers support caching. [Details](../reference/model.md#prompt-cache-providers)

If the text arrives quickly but the page itself lags, tick “Record” in **Settings → More → Performance log**, play as usual for a bit, and send the result to the author.

## The phone can't connect

1. It used to work and suddenly doesn't: the computer has most likely gone to sleep, or CicaTavern was closed on it. Wake the computer or open the app again.
2. It is your first time: after changing “Who can open it” you have to restart the server, and the phone and computer must be on the same Wi-Fi.
3. If all of that is right, the firewall is blocking it. Follow the steps in [Phone and computer together](devices.md) to allow it.

## It won't install or open

- **Windows shows "Windows protected your PC"**: click "More info", then "Run anyway".
- **Nothing happens when you double-click on Windows**: extract the whole zip before running it, then check whether your antivirus has quarantined any files. If it still won't start, double-click "排查问题（带控制台）.cmd" in the folder and read the error in the black window. [Details](../reference/errors.md#err-launch-failed)
- **It won't open on a Mac**: click "Try Again" in the message first. If that doesn't help, download the dmg again and reinstall. [Details](../reference/errors.md#err-mac-launch)
- **On Android it opens, but nothing responds to taps**: update Android System WebView in the app store. [Details](../reference/errors.md#err-page-cannot-start)

## Report a problem to the author

1. Open **Settings → More → Error log**, or click “Error log” after the message.
2. If the problem is in what the reply says, such as broken formatting or the wrong speaker, open that chat first. Then tick “Include the open chat's last turn (your input and the model's output as written)”.
3. Click “Copy” or “Save as a file”, and post it on the Discord server (linked in the Error log window), in the QQ group or as a GitHub issue. Say which platform you are on, what you did and what you saw.

The log is never sent by itself. What is in the box is everything you will be sending. Read it before you post:

- Already removed: API keys, tokens, passwords, and your user name on the computer.
- Still there: provider names and addresses, model names, system and browser versions, the names of scripts or files that failed, and the provider's own error text. If you don't want people to know which relay you use, delete that first.
- If you ticked “Include …”, what you wrote in that turn, the model's reply, the chat title, and the names of the card and preset are included unchanged. On Discord and GitHub, everyone can see them.

You can't edit the text in the box. To remove something, paste it somewhere else first.

Screenshots of the black troubleshooting window and the file `server.log` don't have any of this removed. When phone access is on, they contain phone links with the access code. Cover everything after `#k=`.

<!-- nav -->

---

[← Updates, data and privacy](data.md) · [Contents](../../guide.en.md)
