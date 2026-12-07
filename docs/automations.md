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

## Bins: waste pickup reminder

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fwaste_pickup_reminder.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/waste_pickup_reminder.yaml`

The evening before a pickup, this blueprint reads your waste calendar and
names the bins: "Tomorrow: Biotonne and Papiertonne. Tonight is a good time to
put them out." If you like, a second reminder follows on pickup day.

**The waste calendar.** Each pickup is a calendar event whose summary is the
bin type ("Restmüll", "Biotonne", "Papiertonne", "Gelber Sack"). Two common
ways to get one:

- **Local Calendar with an ICS file.** Many towns and waste companies offer
  the pickup dates as an `.ics` file. Add the **Local Calendar** integration
  (**Settings → Devices & services → Add integration → Local Calendar**), give
  it a name like "Müll" and import the file when Home Assistant offers it.
  Import the new file once a year.
- **Waste Collection Schedule** (a custom integration from HACS) reads many
  waste companies directly and creates a calendar for them.

Use **Bin types** to pick which summaries count and in which order they are
named. Upper and lower case and extra spaces do not matter. Other events in
the same calendar are then ignored. Left empty, every event of the day counts,
sorted alphabetically. Only events that *start* on pickup day count, so a
week-long event that started earlier is not read as a pickup.

**Without Cuest:** the evening reminder goes to your phones. With **Morning
reminder** on, a second one ("Biotonne today. If they're out already, all
done.") follows on pickup day. On days without a pickup nothing is sent. A
reminder that falls in quiet hours is skipped. With Cuest, the evening quest is
still added then; only the message is left out.

**With Cuest:** the evening reminder also adds the quest "Carry out Biotonne
and Papiertonne" (5 minutes, 15 XP). Its key is
`waste:<calendar>:<pickup date>`, so the quest is only made once per pickup.
It quietly goes away **Keep the quest** days after pickup if nobody did it.
The morning reminder is only sent while a bins quest of this calendar is still
open: once someone has done it, the morning stays quiet. (With a long Keep
the quest, last week's open quest may stand in for this week's, so any open
quest of this calendar counts.) Finish the quest in the Cuest card, or with
an NFC tag or button set to the key `waste:*`. If your bins come from two
calendars, make one automation per calendar; each keeps its own quests.

| Input | What it does | Default |
|---|---|---|
| Waste calendar | The calendar with your pickup days. | required |
| Bin types (optional) | Event summaries that count, in this order. | all, alphabetical |
| Evening reminder | Time of the evening reminder. | 18:00 |
| Morning reminder | Also remind on pickup day. | off |
| Morning reminder time | Time of the morning reminder. | 07:30 |
| Keep the quest (days) | Days after pickup until the quest goes away (0 to 7). | 2 |
| Phones (optional) | Phones that get the reminders. | none |
| Quiet hours start / end | No reminders in between. | 22:00 / 07:00 |
| Cuest open quests sensor (optional) | Turns on the Cuest quest. | empty |
| Wording | Word for "and", titles, messages and the quest title. `{types}` is the bin list. | English texts |

Example inputs in German (Wording section):

```yaml
calendar: calendar.muell
include_types: [Restmüll, Biotonne, Papiertonne, Gelber Sack]
and_word: und
evening_title: Mülltonnen morgen
evening_message: "Morgen: {types}. Heute Abend rausstellen."
morning_title: Abholung heute
morning_message: "Heute: {types}. Falls sie schon draußen sind, passt alles."
quest_title: "{types} rausstellen"
cuest_sensor: sensor.cuest_open_quests
```

This gives "Morgen: Biotonne und Papiertonne. Heute Abend rausstellen." and
the quest "Biotonne und Papiertonne rausstellen".

## Laundry: done reminder

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Flaundry_done_reminder.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/laundry_done_reminder.yaml`

When the washer (or dryer) is done, this blueprint sends "The washer
finished. Hanging it up now keeps it fresh." and then every **Repeat every**
minutes "The laundry is still waiting. Even 2 minutes counts.", at most **Max
reminders** times in all.

**The done sensor.** Pick the sensor that says the wash is complete:

- **Recommended:** a binary sensor that turns on at the end of a wash.
  Washers in the LG ThinQ integration (smartthinq_sensors), for example, have
  a "run completed" binary sensor. It stays on when the washer switches itself
  off and only turns off when the next wash starts, so it says exactly what
  the reminders need. The done state is `on`, which is in the default list.
- Or a sensor whose state turns into a word like "Ende" or "Finished", such as
  a run state sensor. Add your washer's word to **Done states** if it is not
  in the list (`on`, `end`, `finished`, `complete`, `ende`, `fertig`). Upper
  and lower case do not matter, and spaces count as `_`. Such sensors often
  change to `-` or `off` when the washer switches itself off a few minutes
  after the wash. The blueprint does not read that as "the laundry is out":
  only a new wash (a state like "Waschen") ends the reminders.

Cloud washers often update only every few minutes, so the reminders start a
little later. If the door was opened (or opened and closed again) shortly
before Home Assistant saw the finish, the laundry counts as taken care of and
no reminder is sent.

**After a restart:** the done sensor coming back as done does not start a new
round of reminders. The other side of this: a finish that Home Assistant first
sees right after the sensor was unavailable is not reminded either, and a
restart while reminders are running ends that round (the Done button on a
reminder already on your phone still works).

**What ends the reminders:**

- the **Done** button on a reminder in the Companion app. This is the main
  way. It also works on the last reminder after the series has ended.
- the Cuest quest being completed (Cuest card, NFC tag or button with the key
  `laundry:*`),
- a door contact sensor on the washer opening (optional),
- the done sensor leaving its done state, for example because the next wash
  starts,
- the optional stop entity changing to one of its stop states, for example a
  helper "laundry hung up" turning `on`.

Do not use the washer's power as the stop signal. Many washers switch off on
their own after a wash (LG washers do, and then stop sending updates), so the
reminders would end before anyone touched the laundry.

After **Max reminders**, the last reminder stays on your phone until you tap
Done or the next wash's reminder replaces it. Opening the door or finishing
the quest after that point does not remove it.

**Quiet hours:** a reminder that falls in quiet hours waits until they end. A
wash that finishes at 23:30 gets its first reminder at 07:00. If the laundry
is taken care of during the night (door, Done on an earlier reminder, the
quest), no reminder comes in the morning. With Cuest, the quest comes with the
first reminder, so after a night finish it appears at 07:00; if the laundry
was handled during the night, no quest is added.

**Without Cuest:** only the reminders. Done clears them from your phones.

**With Cuest:** the first reminder also adds the quest "Hang up the laundry"
(5 minutes, 30 XP) with the key `laundry:<done sensor>:<finish time>`. It has
no end date; if nobody gets to it, it waits in Cuest's whenever pool. Tapping
Done completes it. The door, the next wash or the stop entity only end the
reminders and leave the quest for you to finish in Cuest.

If you also ticked the washer in Cuest's *Devices found*, both create the same
quest 'Hang up the laundry' and Cuest keeps one. Cuest would then also send its
own reminders. Use either Cuest's washer reminder or this blueprint's
notifications, not both. (Cuest only merges the two when the quest title is
"Hang up the laundry"; with your own title they would stay two quests.)

| Input | What it does | Default |
|---|---|---|
| Done sensor | Binary sensor or sensor that shows the wash is complete. | required |
| Done states | States that mean "complete". | `on`, `end`, `finished`, `complete`, `ende`, `fertig` |
| Door sensor (optional) | Contact sensor on the washer door; opening it ends the reminders. | empty |
| Stop entity (optional) | Another entity that ends the reminders. | empty |
| Stop states (optional) | States of the stop entity that end the reminders. | none |
| Repeat every (minutes) | Minutes between reminders. | 30 |
| Max reminders | Most reminders per wash, the first included. | 3 |
| Phones (optional) | Phones that get the reminders with the Done button. | none |
| Quiet hours start / end | Reminders wait until the end. | 22:00 / 07:00 |
| Cuest open quests sensor (optional) | Turns on the Cuest quest. | empty |
| Wording | Appliance name, title, messages, quest title and the Done button label. | English texts |

Example inputs in German (Wording section):

```yaml
done_entity: binary_sensor.washer_run_completed
door_sensor: binary_sensor.washer_door
appliance_name: Waschmaschine
title: Wäsche ist fertig
first_message: "Die {appliance} ist fertig. Jetzt aufhängen hält sie frisch."
repeat_message: "Die Wäsche wartet noch. Schon 2 Minuten zählen."
quest_title: Wäsche aufhängen
done_button: Erledigt
cuest_sensor: sensor.cuest_open_quests
```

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
