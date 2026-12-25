# Steer the story

Which tool to use when the story drifts off course, moves too slowly, or you want to try a different choice.

## Start here

Decide what you want, then go to the matching place. If you aren't sure, start with the story guide. It needs no preparation, and you can stop at any time.

| What you want | What to use | Where to go |
| --- | --- | --- |
| Make something happen next, or just talk it over | Story guide | “Story guide” below the input box |
| A whole story with a main line, forks and several endings | Script | “Script” in the top bar. If the card has no script yet, the “Script” tab in the “Story guide” window |
| A smaller story woven in beside the main line | Side line | “Side lines” in the script editor |
| Say that last line differently and see what happens | Branch from here | “Branch from here” under an earlier reply |
| Play both paths properly | Branch to new chat | “⋯” on that reply → “Branch to new chat” |

The first three shape what is written next. The last two go back and take another path. You can use them together, with one conflict: while a script is running, the guide's direction has no effect.

## Push the story in a direction

1. Click “Story guide” and ask something, such as "What could happen next?". What it says does not go into the story.
2. It offers a few plans. Pick one and choose the pace on its card: “Hint only”, “Steady” or “Soon”.
3. Click “Follow this” and go back to playing as usual.
4. When it has happened, click “Done” above the input box. If you no longer want it, click “Stop”.

The direction is quietly passed to the model writing the story each turn. Your own actions still come first. You can have only one direction at a time.

Each question to the guide is one more model call. You can switch models at the top of the window: “Chat model” reads the whole story and is more accurate. “Helper model” reads only the summary and the last 20 turns and is cheaper. Once a direction is running, it adds only 100 to 200 characters per turn. Everything the story guide can do: [Details, in Chinese](../reference/steer.md#chat-story-guide)

## Do you need a script?

A script is a route written in advance. It goes scene by scene, with forks along the way, and leads to one of its endings.

- **Good for you if** you want a story with a beginning and an end, want to collect several endings, or the model keeps going in circles and never moves on.
- **Not for you if** you like to go wherever the story takes you. The story guide and an occasional push are enough.

If the card already has scripts, you can pick one under “Choose a greeting” when you start a new chat. Partway through a chat, click “Script” in the top bar to attach one, then choose which scene to start from.

If the card has none, have the guide write one:

1. Click “Story guide”, switch to the “Script” tab and click “Have the guide write one”.
2. Write an idea in a sentence, choose roughly how many scenes and endings, and click “Outline first”.
3. If you don't like the outline, say so in “Change it some more”. When you are happy with it, click “Write it in full”.
4. Click “Add to scripts”. It is saved in this card, and “Use a script in this chat” opens.
5. Choose which scene to start from and click “Use this script”.

A complete script is a long reply, so it costs much more than a question. If you already have an outline, use “Paste an outline”. If a chat has already gone wonderfully, “Make a script” turns it into one you can replay. Having the guide write scripts: [Details](../reference/steer.md#card-plot-guide)

![A script's route map: the main line, forks, side lines and endings](../img/plot-map.webp)

## When the script is too fast, too slow or off course

There is a script bar above the input box. Click it to see what this scene is about.

| What you see | What to do |
| --- | --- |
| It never moves on | Click “One step on” to play the next point, or “Wrap it up” |
| This scene is over, but the script hasn't noticed | Click “Scene done” |
| It is always too fast or too slow | Drag “Pace” in “Script settings” |
| You wandered off and want to come back | When it says “The story has wandered”, click “Bring it back” |
| You like where you wandered to | Click “Go this way”. The guide writes it as a new scene and joins it back to the script |
| It holds you too tightly or too loosely | Change “Script hold” in “Script settings”: “Easy”, “Medium” or “Strict” |

At a fork, what you do decides which way the story goes. To choose for yourself, tick “Ask me at forks” in “Script settings”.

Side lines are written inside a script and can't run on their own. They run alongside the main line and only come up when you head that way. Finishing one does not end the whole story. A script can have at most 3. How side lines start: [Details](../reference/steer.md#chat-plot-sides)

## Go back and take another path

- **You just want to see how else it could go**: click “Branch from here”, then send a message. Both lines stay in this chat. Switch between them with ‹ › on the message where they split.
- **You want to play both for a long time**: use “Branch to new chat”. The new chat takes only the story up to that reply, and the original is untouched.
- **You don't want the last few turns**: use “Roll back to here”. The later turns are folded away, and you can restore them at any time.
- **You want to choose again at a script's fork**: open “Route map”, click a fork you have passed, and pick the way you didn't take. Going back to a fork: [Details](../reference/steer.md#chat-plot-fork-back)

If only the last reply is wrong, you don't need a branch. Click “Regenerate”, as described in [Read, write, retry](chat.md).

> **Phone:** “Branch from here” is in the reply's “⋯” menu.

## Common problems

- **There is no “Script” in the top bar**: this card has no script yet. Write or import one from the “Script” tab in “Story guide”, and it will appear.
- **The direction bar says “A script is running: the direction rests for now”**: a script and a direction can't both be in effect. To use the direction, click “Pause the script” in the script bar first.
- **The script bar says “The model hasn't written its progress for a few turns, so the script can't move on”**: some models won't write the progress marker. Click “Have the helper model judge”. This adds one small call every few turns. [Details](../reference/steer.md#chat-plot-judge)
- **You don't want to see the endings early**: set “Route map shows” on the route map to “Only the way walked”.
- **You edited the script in the card, but the chat you are playing hasn't changed**: each chat uses the copy it started with. When the script bar says the one in the card has changed, click “Use the new version”. Your progress is kept.

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/steer.md)

[← Keeping long stories in order](memory.md) · [Contents](../../guide.en.md) · [Visual novel →](visual-novel.md)
