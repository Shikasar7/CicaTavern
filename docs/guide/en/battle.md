# Game rules and battles

Give a card dice rolls, an inventory and quests, and beyond those, turn-based battles and levels. This chapter covers which cards need them, how a check and a battle go, and what to change when it feels too hard or gets in the way.

## Do this first

1. Find the card in the left sidebar, click “⋯” and choose “Game rules…”.
2. Under “Basics”, set “Rules” to “Light”. If you want to fight and level up, choose “Full”.
3. If the card has no numbers of its own, go to “Quick setup” and click “Read the card”. The helper model drafts a setup from the card. Look it over, then click “Take it”.
4. To get a feel for it first, go to “Try a fight” under “Start” and click “Start”. Nothing from this fight is kept.
5. Click “Done”, go back to the chat and play on.

The rules apply to this card only. You can set them back to “Off” at any time.

## Does this card need them?

| What kind of card | Choose |
| --- | --- |
| Romance, everyday life, just talking | “Off” |
| Detective work, adventure, sneaking around: things can go wrong, but there is little fighting | “Light”: checks, inventory, quests and a map |
| Martial arts, cultivation, fantasy, post-apocalypse: you fight and grow stronger | “Full”: adds battles and levels |
| The card has its own battle screen or its own full set of numbers | “Light” or “Off”, so the two systems don't clash |

If you aren't sure, start with “Light” and move to “Full” once you are comfortable.

With the rules on, a “Game menu” button appears next to the input box. It shows your status, inventory, quests and map. When you use medicine, change gear or spend points there, it takes effect with the next message you send.

## How a check goes

A check is a roll of a twenty-sided die plus one of your attributes. Reach the number needed and you succeed.

1. The choices at the end of a reply show their risk. Those marked “Safe” need no roll. The others show which attribute they use and how likely you are to succeed.
2. Click the send arrow to the right of a choice and the die is rolled on the spot. When the story itself stops for a roll, a card appears below the reply. Click “Roll” on it.
3. The result is “Critical success”, “Success”, “Success at a cost” or “Failure”. It is sent along with your action, and the model writes on from it.

The app rolls the die, and the model cannot change the result. If you regenerate the same moment, the roll stays the same, so there is no point in retrying for a better one. Clicking the text of a choice puts it in the input box first. If you edit it before sending, there is no roll, and the model decides how it turns out.

Failure is not a dead end. Usually the story goes on with a new complication, so don't be afraid of the risky choices.

## How a battle goes

1. A choice marked “Fight” shows the enemy's level and your odds. Clicking it first brings up an encounter card. Click “Fight” there to begin.
2. On your turn, choose “Attack”, “Skills”, “Items”, “Guard” or “Flee”. On a computer you can also press 1 to 5.
3. When it is over, click “Resume”. Experience, loot and injuries are recorded, and the model writes on from the outcome.

![A turn-based battle, three against three](../img/play-fight.webp)

Battles are worked out on your device without calling the model, so they cost nothing however many rounds they take. If they feel slow, switch to double speed or click “Auto”.

If you lose, you have three options:

- “Fight again”: start the battle over, at no cost.
- “Fight on”: continue with only part of your health back. Your attributes are lower for the next few days, and you can do this once per battle.
- “Accept defeat”: the story goes on from your loss. Nobody dies, but you carry injuries for a few days.

You don't have to fight at all. When a battle comes from a choice, the encounter card also has “Leave it to the story”, which lets the model write it, and “Choose something else”, which takes you back to the choices. To stop halfway, click “Leave it to the story” at the top of the battle screen. Against a much weaker enemy you also get “Settle it now”.

## Getting stronger: levels, gear and companions

- **Levels**: both checks and battles give experience. When you level up, a notice appears below the reply. Click it and spend your points. If you aren't sure, raise the attribute you use most.
- **Gear and skills**: change them in the “Game menu”. Gear can be strengthened and skills improved, but there is no hurry. Come back to it when you start losing.
- **Companions**: up to three can fight beside you. Arrange them under “Party” in the “Game menu”. The closer you are, the more they help in battle.
- **Taming**: to take beaten enemies into your party, first turn on “Taming” under “Play modules”. After you beat an enemy that can be tamed, “Try taming” appears with your chance of success, which depends on your Charm.

If you also want class changes, talents and the like, set “Growth” to “Rich”. If you don't want to deal with points at all, set it to “Off”.

There is more on [growth (in Chinese)](../reference/battle.md#game-growth) and [taming](../reference/battle.md#game-tame).

## Too hard, or too much bother

These are all in “Game rules…”, except the one for key presses:

| What bothers you | What to change |
| --- | --- |
| Checks keep failing | Set “Roll difficulty” to “Easy” |
| Battles are too hard | Set “Fight difficulty” to “Easy” |
| There is a fight every few turns | Set “How often fights come” to “Rarely”, so they come only when the story needs them |
| Levelling is too slow | Set “Levelling pace” to “Fast” |
| The story keeps stopping for a roll | Set “Pause the story” to “Off” |
| The timed key presses in battle are too fast | Open “Theme” at the bottom of the left sidebar and set “Hold QTE” to “Slower” or “Judge automatically” |
| You don't want to fight in person | Set “Who fights” to “Lead only” |

## Common problems

- **The choices show no risk**: check that “Rules” isn't still off. If it is on, play one more turn. The model writes the marks along with each new reply. [Details, in Chinese](../reference/battle.md#game-rules)
- **You start out weak, which doesn't fit your character**: under “Start”, set “Starting values” to “From my character”. It applies from the next new story. [Details](../reference/battle.md#game-start-persona)
- **The terms don't fit the world**: change them under “Names”, for example from skills to martial arts, or apply a whole “Genre pack”. [Details](../reference/battle.md#game-packs)
- **An injury has healed in the story but still shows**: open “Character” in the “Game menu” and click “Better now” on it. [Details](../reference/battle.md#game-conditions)

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/battle.md)

[← Pictures for the visual novel](stage.md) · [Contents](../../guide.en.md) · [Venue simulation →](sim.md)
