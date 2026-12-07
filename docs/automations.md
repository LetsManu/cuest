# House automations

Cuest ships Home Assistant blueprints for everyday house routines: bins,
laundry, fresh air, heating, the robot vacuum and more. Each one works in plain
Home Assistant (notifications, lights, heating). If Cuest is installed, it can
also turn the chore into a Cuest quest.

## How to use a blueprint

1. **Import it.** Click the blue *Import blueprint* button in the blueprint's
   section below, or open **Settings → Automations & scenes → Blueprints →
   Import blueprint** and paste the import URL from that section.
2. **Create an automation from it.** Open the blueprint and click
   **Create automation**.
3. **Fill in the inputs.** Pick your entities and phones in the selectors.
   Everything marked optional can stay empty. Save.

You can create several automations from one blueprint, for example one per
room or one per calendar.

### Without Cuest and with Cuest

Without Cuest, a blueprint does its plain Home Assistant job: it sends the
reminder, dims the lights or pauses the heating.

With Cuest, the same automation also adds a small quest (for example "Carry out
Biotonne") so the chore earns XP. Each quest has a key, so a reminder that
fires twice never makes two quests, and quests that no longer matter (bins day
is over) quietly go away. In blueprints that have a plain part, the Cuest
steps come after it, so if Cuest cannot be reached the plain part still runs
and Home Assistant only writes a note to its log. The two blueprints that
finish quests (NFC tag, button) only talk to Cuest.

### The Cuest sensor input

To switch the Cuest part on, pick **Cuest open quests sensor**
(`sensor.cuest_open_quests`) in the input of that name. Leave it empty and the
automation never calls Cuest. The blueprints also read this sensor, for
example to skip a reminder when its quest is already done.

### Quiet hours and gentle reminders

Every blueprint that sends notifications has **Quiet hours start** (default
22:00) and **Quiet hours end** (default 07:00). A reminder that falls inside
them either waits until the morning (laundry, fresh air) or is skipped. The
smoke alarm always sounds.

Reminders that repeat stop after a set number of times (**Max reminders**)
and get friendlier each time, never stricter. All notifications are optional:
with no phone picked, the rest of the automation still runs. Notifications go
to the Home Assistant Companion app on your phone.

All texts are inputs in the collapsed **Wording** section, so you can write
them in your own language. Placeholders like `{types}` or `{room}` are filled
in for you.

### Finishing a quest

The quickest way to finish a chore is the **Done** button on its reminder in
the Companion app (for example the laundry reminder): one tap ends the
reminders and, with Cuest, completes the quest. You can also finish quests in
the Cuest card, with an NFC tag, or with a button (both below).

## Finish a quest with an NFC tag

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fnfc_complete_quest.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/nfc_complete_quest.yaml`

Stick an NFC tag where the chore ends, for example on the dishwasher or by the
bins. Scan it once with the Home Assistant app so it is registered
(**Settings → Tags**), then create an automation with the tag's ID.

**Without Cuest:** nothing to do; this blueprint only finishes Cuest quests.

**With Cuest:** scanning the tag completes the newest open quest with that key
or title. Quests made by the house automations have keys, so `waste:*` finishes
the bins quest whatever its date, and `laundry:*` the laundry quest. A key wins
over a title. If no such quest is open, nothing happens.

| Input | What it does | Default |
|---|---|---|
| NFC tag | The tag ID to listen for. | required |
| Quest title | The quest's exact title, for example "Empty the dishwasher". Used when no key is set. | empty |
| Quest key (optional) | A house automation's quest key. End it with `*` to match the start, for example `waste:*`. | empty |
| Credit to (optional) | The person who gets the XP. | the first Cuest player |

Example inputs: NFC tag `dishwasher-tag`, quest key `waste:*`, credit to
`person.you`.

Automations made from the earlier version of this blueprint (tag and title
only) keep working unchanged.

## Finish a quest with a button

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fbutton_complete_quest.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/button_complete_quest.yaml`

Use a button instead of a tag: a **Button** helper (**Settings → Devices &
services → Helpers → Create helper → Button**) on a dashboard, a button
entity, or a wireless switch that shows up as an event entity.

**Without Cuest:** nothing to do; this blueprint only finishes Cuest quests.

**With Cuest:** each press completes the newest open quest with that key or
title, like the NFC tag. A button coming back after a restart is not a press.

| Input | What it does | Default |
|---|---|---|
| Button | A button helper, button entity or event entity. | required |
| Quest title | The quest's exact title. Used when no key is set. | empty |
| Quest key (optional) | A house automation's quest key, `*` at the end matches the start. | empty |
| Credit to (optional) | The person who gets the XP. | the first Cuest player |

Example inputs: button `input_button.bins_out`, quest key `waste:*`, credit to
`person.you`.
