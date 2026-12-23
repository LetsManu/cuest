# House automations

Cuest ships Home Assistant blueprints for everyday house routines: bins,
laundry, fresh air, heating, the robot vacuum and more. Most of them work in
plain Home Assistant (notifications, lights, heating). If Cuest is installed,
they can also turn the chore into a Cuest quest. Four are for Cuest only: the
daily quest nudge and the weekly recap, and the two that finish quests (NFC
tag, button).

Before you use the Cuest part, update both the Cuest server and the Cuest
integration (HACS), then check that `sensor.cuest_open_quests` shows a
`stats_day` attribute (**Developer tools → States**); with an older Cuest the
blueprints skip their Cuest steps and only do the plain part.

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
and Home Assistant only writes a note to its log.

**Cuest only.** Four blueprints need Cuest and do nothing without it. The
daily quest nudge and the weekly recap read Cuest's sensors and send notes
to your phones; the two that finish quests (NFC tag, button) only talk to
Cuest.

### The Cuest sensor input

To switch the Cuest part on, pick **Cuest open quests sensor**
(`sensor.cuest_open_quests`) in the input of that name. Leave it empty and the
automation never calls Cuest. The blueprints also read this sensor, for
example to skip a reminder when its quest is already done. In the daily
quest nudge and the weekly recap this input is required. While the sensor is
`unavailable` or has no `stats_day` attribute (an older Cuest server or
integration), the Cuest steps are skipped.

### Quiet hours and gentle reminders

Blueprints that send reminders have **Quiet hours start** (default
22:00) and **Quiet hours end** (default 07:00). A reminder that falls inside
them either waits until the morning (laundry, fresh air) or is skipped. Two
blueprints have no quiet hours: the smoke alarm always sounds, and leaving
home tells you about open windows as you leave.

Reminders that repeat stop after a set number of times (**Max reminders**)
and get friendlier each time, never stricter. All notifications are optional:
with no phone picked, the rest of the automation still runs. Notifications go
to the Home Assistant Companion app on your phone. When you replace a phone,
remove the old one from **Phones**: a phone whose Companion app is no longer
set up is skipped, so it gets nothing.

All texts are inputs in the collapsed **Wording** section, so you can write
them in your own language. Placeholders like `{types}` or `{room}` are filled
in for you.

### Finishing a quest

The laundry reminder has a **Done** button in the Companion app: one tap ends
the reminders and, with Cuest, completes the quest. The other reminders have
no button; finish their quests in the Cuest app or card, with an NFC tag, or
with a button (both below).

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
Done completes it and credits the person whose phone tapped (the Home
Assistant user of that phone, linked to a person). Pick **Credit person** to
always credit one person instead; a phone whose user is not a person credits
Cuest's first player. Link everyone who may tap Done to a Cuest player first
(Cuest integration → **Configure** → **People**): a tap from a person who is
not linked yet ends the reminders but leaves the quest open in Cuest. The door, the next wash or the stop entity only end the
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
| Credit person (optional) | Who gets the XP when Done completes the quest. | the person who tapped Done |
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

## Heating: pause while a window is open

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fwindow_open_pause_heating.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/window_open_pause_heating.yaml`

When a window of the room stays open for **Open for** (1 minute), the room's
thermostats rest: they switch off, or with **While open** set to *Frost
temperature* they go down to 7 °C (or to the thermostat's own minimum, if
that is higher; many radiator thermostats stop at 8 °C). When all windows of
the room have been closed for **Closed for** (30 seconds), each thermostat
goes back to the mode it had before and, in Frost mode, to its old target
temperature. If a thermostat has not taken it after 2 minutes (a sleepy
radiator thermostat can miss a message), it gets one more try. Thermostats
that were already off are left alone, so in summer nothing happens at all.
Only heating modes (heat, auto, heat_cool) are paused: an air conditioner
that is cooling is never touched. If you changed a thermostat by hand while
the window was open, your change stays.

Pick the room's window contact sensors and its thermostats (climate
entities). The automation only talks to these thermostats and never to
anything else on the radiators, such as heat cost allocators.

A window sensor that Home Assistant shows as unavailable counts as closed, so
the heating does not stay off because of it. This only works if the
integration marks a silent sensor as unavailable. Zigbee2MQTT does not do this
by default: a sensor with an empty battery can stay "open" for good, and the
heating then stays off. Turn on availability in Zigbee2MQTT (its settings,
*Availability*), and set **Tell me after** (for example 30 to 60 minutes) so a
window that seems open for a long time sends you a message.

Thermostats with their own window detection can keep it on; switch it off if they fight.

**Optional message:** with **Tell me after** set (for example 20 minutes)
and a phone picked, you get one message if the window is still open after
that time: "The Schlafzimmer window is open, so its heating is resting. It
picks up again when the window closes." It is removed from the phone when the
heating comes back. In quiet hours it is skipped.

**After a restart or a reload:** a Home Assistant restart cuts off a pause
that is running, and so does saving this automation (or reloading
automations after a blueprint update). The pause is not lost:

- **After a restart**, the automation finishes the pause if it last ran less
  than **Restart recovery** hours (6) ago and no thermostat of the room is
  heating. It waits up to 5 minutes for the sensors to report back, then until
  all windows are closed.
- **After a reload or an edit of automations**, it only does this if a window
  of the room is open right now or the pause started in the last 10 minutes.
  Editing some other automation later in the day changes nothing.

Thermostats that are still resting then get **Mode after a restart** (heat),
or in Frost mode **Temperature after a restart** (20 °C). A pause that ended
normally leaves the room heating, so a later restart changes nothing.

One limit remains: after a restart within **Restart recovery** hours of a
pause, a room whose thermostats are all off by hand is set to **Mode after a
restart**. Set **Restart recovery** to 0 to turn recovery off. In Frost mode
only thermostats at the frost temperature count as resting, so a thermostat
switched off by hand is never switched on. In summer recovery never runs,
because the automation has not run for months. Switching the automation off
during a pause leaves the heating as it is.

**Without Cuest and with Cuest:** this blueprint has no quest; it is the same
either way.

| Input | What it does | Default |
|---|---|---|
| Windows | Window contact sensors of the room. | required |
| Thermostats | Heating thermostats (climate entities) of the room. | required |
| Room name | Fills `{room}` in the message. | required |
| Open for | How long a window must be open before the heating rests. | 1 minute |
| Closed for | How long all windows must be closed before it comes back. | 30 seconds |
| While open | Off, or Frost temperature. | Off |
| Frost temperature | Target while a window is open (Frost); a higher thermostat minimum wins. | 7 °C |
| Mode after a restart | Mode for resting thermostats after a restart or reload (Off). | heat |
| Temperature after a restart | Target for resting thermostats after a restart or reload (Frost). | 20 °C |
| Tell me after (minutes) | One message while still open, 0 = never. | 0 |
| Restart recovery (hours) | Bring resting heating back after a restart or reload within this time, 0 = never. | 6 |
| Phones (optional) | Phones that get the message. | none |
| Quiet hours start / end | No message in between. | 22:00 / 07:00 |
| Wording | Title and message. `{room}` is the room name. | English texts |

Example inputs in German (Wording section):

```yaml
windows: [binary_sensor.schlafzimmer_fenster]
climates: [climate.schlafzimmer]
room_name: Schlafzimmer
pause_mode: frost
still_open_notify_after: 20
title: Fenster offen
message: "Im {room} ist das Fenster offen, die Heizung ruht. Sie heizt wieder, sobald es zu ist."
```

## Heating: keep a room at its temperature

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Froom_climate.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/room_climate.yaml`

The room follows one **number helper** (Settings, Devices and services,
Helpers, Number; for example 5 to 28 °C in steps of 0.5). Put the helper on a
dashboard: changing it changes the room. Turning the thermostat by hand is set
back to the helper's value while the automation is on. To let the dial lead
for a while, switch the automation off (a toggle on the dashboard is handy).

Thermostats that are off are left alone, so this works together with
[Heating: pause while a window is open](#heating-pause-while-a-window-is-open)
(use **While open** = Off there): when the window closes and the thermostat
heats again, it gets the room's target.

**Rest band (saves heating):** with a band above 0 (for example 1 °C), the
heating rests once the room reaches its target: the thermostat's target goes
to the **Rest temperature** (5 °C), so the valve stays shut. It heats again
only when the room is the band below the target (19 °C for a 20 °C target).
The room then swings between the two instead of being held at the top, which
uses a little less energy. A radiator thermostat measures next to the hot
radiator, so a room sensor (below) makes the band much more accurate.
Raising the target ends a rest at once if the room is below the new target.
The rest temperature is sent within the thermostat's own range and step (a
thermostat with a 7 °C minimum rests at 7 °C).

**Bedtime hold (optional):** pick a second number helper as memory (its
minimum must be below any target you use, it means "no value"). From
**Bedtime** (22:00) to **Morning** (05:30) the room keeps the target it had at
bedtime: the dial is set back to it, and a change on the dashboard waits until
the morning. The rest band still works overnight.

**Eco (optional):** pick a toggle helper as **Eco switch**. While it is on
the room is kept **Eco drop** (3 °C) cooler, also overnight. The
[eco while away](#heating-eco-while-away) blueprint switches it for you.

**Vacation (optional):** pick a toggle helper as **Vacation switch**. While
it is on, the room is heated to at most the **Vacation temperature** (16 °C);
a room set cooler stays cooler. A second
[eco while away](#heating-eco-while-away) automation with **Away for** set to
a day (and a larger **Near home**, since warming up takes longer) switches
it.

**Room sensor (optional):** a temperature sensor somewhere in the room (not
on the radiator). Its reading decides the rest band, and it is sent to the
thermostats' **external temperature inputs** every 10 minutes and on every
change. The **sensor choice** selects (Aqara E1: "sensor") are set to
*external* while the sensor reports and back to *internal* when it does not
(also when no room sensor is picked, so you can fill in the selects ahead of
time and add the sensor later).

**Without Cuest and with Cuest:** this blueprint has no quest; it is the same
either way.

| Input | What it does | Default |
|---|---|---|
| Thermostats | Heating thermostats (climate entities) of the room. | required |
| Target helper | Number helper with the room's target. | required |
| Rest band | 0 = hold the target. Above 0: rest when warm, heat again this much below. | 0 |
| Rest temperature | Thermostat target while resting. | 5 °C |
| Room sensor | Temperature sensor in the room. | none |
| Thermostat external temperature inputs | Number entities that get the room sensor's reading. | none |
| Thermostat sensor choice | Select entities set to external / internal. | none |
| Eco switch | Toggle helper(s); while on, the room is cooler by the eco drop. | none |
| Eco drop | How much cooler with eco on. | 3 °C |
| Vacation switch | Toggle helper(s); while on, the room is heated to at most the vacation temperature. | none |
| Vacation temperature | Most the room is heated to on vacation. | 16 °C |
| Bedtime hold helper | Second number helper; turns the bedtime hold on. | none |
| Bedtime / Morning | The bedtime hold's hours. | 22:00 / 05:30 |

Example inputs (Aqara E1 in Zigbee2MQTT):

```yaml
climates: [climate.thermostat_schlafzimmer]
target: input_number.heizung_schlafzimmer
rest_band: 1
room_sensor: [sensor.schlafzimmer_temperatur]
external_inputs: [number.thermostat_schlafzimmer_external_temperature_input]
sensor_selects: [select.thermostat_schlafzimmer_sensor]
night_hold: input_number.heizung_schlafzimmer_nacht
```

## Heating: eco while away

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fheating_away.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/heating_away.yaml`

Turns an **eco switch** (a toggle helper) on when everyone has been away for
**Away for** (15 minutes), and off when someone comes home. Pick the same
switch as **Eco switch** in each room's
[keep a room at its temperature](#heating-keep-a-room-at-its-temperature)
automation: the rooms then drop by their **Eco drop** (3 °C) while it is on.
You can also flip the switch by hand on a dashboard.

**Warm up on the way home (optional):** add the
[Proximity](https://www.home-assistant.io/integrations/proximity/) integration
for the Home zone and pick its "nearest direction of travel" and "nearest
distance" sensors. Eco then ends as soon as someone moves towards home and is
closer than **Warm up from** (25 km), so the rooms are warm when you arrive.
After that, eco starts again only once nobody has moved towards home for
**Settled for** (20 minutes), so a red light or a quick stop does not cool
the rooms again.

Presence comes from the people's phones (the Home Assistant Companion app
with location access set to *Always*). Make the Home zone at least 100 m wide.

**Without Cuest and with Cuest:** this blueprint has no quest; it is the same
either way.

| Input | What it does | Default |
|---|---|---|
| People | Everyone who lives here. | required |
| Eco switch | Toggle helper the rooms follow. | required |
| Away for | How long everyone must be away before eco starts. | 15 minutes |
| Direction of travel | Proximity direction sensor(s). | none |
| Distance | Proximity distance sensor(s). | none |
| Warm up from | Eco ends when someone heads home and is this close. | 25 km |
| Settled for | Time without "towards" before eco starts again. | 20 minutes |

## Fresh air: airing reminder

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fairing_reminder.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/airing_reminder.yaml`

When the humidity or the CO2 of a room stays above its threshold for 10
minutes, this blueprint sends "The Schlafzimmer air is a bit heavy (68 %). 5
minutes with the window open helps." If nothing changes, "Fresh air for the
Schlafzimmer whenever it suits you." follows after **Repeat after** minutes, at
most **Max reminders** times in all. A new round starts at most every **Hours
between rounds** (6).

**Sensors.** Pick a humidity sensor, a CO2 sensor, or both; each one is
optional, but without either nothing ever happens. A reading that is
`unavailable` or `unknown` never counts, and when a sensor comes back the 10
minutes start afresh. The reading in the message is the one that fired:
humidity in % (whole numbers), CO2 in ppm.

**What ends the reminders:**

- a window of the room open for **Airing time** (5 minutes), also if it was
  opened shortly before a reminder. A shorter airing does not count. With
  Cuest, this completes the quest.
- the reading dropping 5 below its threshold for 10 minutes (below 60 % with
  the default 65 %), or already being that low when a repeat is due.

No round starts while a window of the room is open. Without window sensors,
only the reminders are sent and the quest stays for you to finish in Cuest.

**Quiet hours:** a reminder that falls in quiet hours waits until they end. A
bedroom that gets stuffy at 02:00 gets its reminder at 07:00. If the room was
aired or the air got fresh during the night, no reminder and no quest come in
the morning.

**Only when (optional):** sensors or toggles that say airing helps right now.
A good one is a template binary sensor that is on while the outside dew
point is lower than inside (the outside air is drier, whatever the
temperature):

```yaml
{{ state_attr('weather.home', 'dew_point') | float(99) < states('sensor.inside_dew_point') | float(-99) - 1 }}
```

While all of them are off, no round starts; when one turns on while the room
is still stuffy, the round starts then. A round already running sends no
repeat once all are off.

**Without Cuest:** only the reminders. Airing clears them from your phones.

**With Cuest:** the first reminder also adds the quest "Air the Schlafzimmer
for 5 minutes" (5 minutes, 10 XP) with the key `airing:<room>:<hour>`, for
example `airing:schlafzimmer:2026-12-08T09`. It quietly goes away after 6
hours. When the window has been open long enough while the reminders run,
the newest airing quest of the room completes itself (also an older one
Cuest joined by title), credited to **Credit person** (or Cuest's first
player).

| Input | What it does | Default |
|---|---|---|
| Room name | Fills `{room}` and names the quest key. | required |
| Humidity sensor (optional) | The room's humidity sensor. | empty |
| Humidity threshold | Remind above this for 10 minutes. | 65 % |
| CO2 sensor (optional) | The room's CO2 sensor. | empty |
| CO2 threshold | Remind above this for 10 minutes. | 1200 ppm |
| Windows (optional) | Window contact sensors of the room. | none |
| Only when (optional) | Binary sensors / toggles; remind only while one is on. | none |
| Airing time (minutes) | How long a window must be open to count. | 5 |
| Repeat after (minutes) | Minutes between reminders. | 45 |
| Max reminders | Most reminders per round, the first included. | 2 |
| Hours between rounds | A new round starts at most this often. | 6 |
| Phones (optional) | Phones that get the reminders. | none |
| Quiet hours start / end | Reminders wait until the end. | 22:00 / 07:00 |
| Cuest open quests sensor (optional) | Turns on the Cuest quest. | empty |
| Credit person (optional) | Who gets the XP for a self-completed quest. | first Cuest player |
| Wording | Title, messages and quest title. `{room}` is the room name, `{reading}` the reading. | English texts |

Example inputs in German (Wording section):

```yaml
room_name: Schlafzimmer
co2_sensor: sensor.schlafzimmer_co2
windows: [binary_sensor.schlafzimmer_fenster]
title: Frische Luft
first_message: "Die Luft im {room} ist dick ({reading}). 5 Minuten lüften hilft."
repeat_message: "Frische Luft fürs {room}, wann es passt."
quest_title: "{room} 5 Minuten lüften"
cuest_sensor: sensor.cuest_open_quests
```

## Robot vacuum: clean while everyone is away

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fvacuum_when_away.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/vacuum_when_away.yaml`

When everyone in **People** has been away for **Away for** (10 minutes), the
robot vacuum starts, so it never cleans around your feet. A person in a zone
such as "Work" counts as away; a person whose state is `unknown` does not.

The robot only starts when:

- it is on its dock (`docked`) or `idle`, not while it is cleaning, on its way
  back or unavailable;
- today is one of the **Days**;
- it is outside quiet hours (default 22:00 to 07:00);
- on Saturday and Sunday it is **Weekend start** (10:00) or later;
- it has not been started by this automation in the last **Hours between
  runs** (20).

If everyone leaves too early (during quiet hours, or on a weekend morning),
the robot starts when that time ends, as long as everyone is still away. If
someone came back in between, nothing happens until the next time everyone
leaves. A long absence gives one clean per leave, not one a day.

With **Send home on arrival** on, the robot goes back to its dock when someone
comes home while it is still cleaning (up to 3 hours after the start). A robot
that has finished and is docked again is left alone.

**Without Cuest and with Cuest:** this blueprint does the same either way. If
you pick phones, they get "The robot is cleaning while you're out."

| Input | What it does | Default |
|---|---|---|
| Robot vacuum | The robot to start. | required |
| People | Everyone who lives here. | required |
| Away for | How long everyone must be away first. | 10 minutes |
| Days | Days on which the robot may start. | every day |
| Weekend start | Earliest start on Saturday and Sunday. | 10:00 |
| Hours between runs | The robot is started at most this often. | 20 |
| Send home on arrival | Back to the dock when someone comes home. | off |
| Phones (optional) | Phones that hear when the robot starts. | none |
| Quiet hours start / end | No start in between. | 22:00 / 07:00 |
| Wording | Title and message. | English texts |

Example inputs in German (Wording section):

```yaml
vacuum: vacuum.saugroboter
persons: [person.you, person.partner]
weekend_start: "10:00:00"
return_on_arrival: true
title: Saugroboter
message: "Der Saugroboter putzt, während ihr weg seid."
```

## Robot vacuum: care reminders

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fvacuum_care.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/vacuum_care.yaml`

This blueprint tells you when the robot vacuum or its dock needs a hand:

- a **needs-a-hand sensor** (a binary sensor such as "Water shortage") stays
  on for 5 minutes: "Water shortage needs a hand.";
- a **wear sensor** (time left of a filter or brush) drops below **Wear
  threshold**: "Filter time left needs a hand.";
- the robot itself is stuck (its state is `error`) for 5 minutes: "The robot
  vacuum is stuck and would like some help."

The name in the message is the sensor's name without the device name, so
"Saros 20 Water shortage" on the device "Saros 20" becomes "Water shortage".
If you renamed the device, your name is the one that is left out. Short blips
(a tank that is back in place within 5 minutes, the robot freeing itself) are
ignored. A wear sensor that is `unavailable` or `unknown` never counts.

**Which Roborock entities to pick.** The core **Roborock** integration
creates these entities; some only appear after the robot's first full clean.
Look on the robot's and the dock's device pages, under *Diagnostic*:

- Needs-a-hand sensors, from the robot: *Water shortage*; from the dock
  (its own device, named `<robot name> Dock`): *Dirty water box*, *Clean
  water box* and, if your dock has one, *Cleaning fluid*. Each one is on
  when it needs you.
- Wear sensors, from the robot: *Filter time left*, *Main brush time left*,
  *Side brush time left*, *Sensor time left*; from the dock: *Maintenance
  brush time left* and *Strainer time left*. Home Assistant shows all of
  them in **hours**, so the default threshold of 10 means "10 hours of
  cleaning left". A new filter starts at about 150 hours, a main brush at
  about 300.
- Leave out *Mop attached*, *Water box attached*, *Mop drying* and
  *Cleaning*: they are on in normal use. Also leave out the text sensors
  `Vacuum error` and `Dock error` (they are not on or off); a stuck robot is
  already covered by the robot itself.

If you changed a wear sensor's unit in Home Assistant, set the threshold in
that unit. Other robot brands work the same way with their own sensors.

A message can come again after a Home Assistant restart, or when the robot
was `unavailable` for a moment and comes back with the same tank or part
still needing a hand. For a worn part this goes on until you replace it and
reset its counter in the Roborock app. With Cuest there is still only one
quest per item and week. Roborock also reports a robot it cannot reach, or
one with a charging problem, as `error`, so 5 minutes of that read as
"stuck" too.

**Quiet hours:** a message that falls in quiet hours is skipped. With Cuest,
the quest is still added.

**Without Cuest:** only the messages.

**With Cuest:** the message goes out as well, and each item also adds a
quest "Robot care: Water shortage" (5 minutes, 15 XP) with the key
`vacuum:<sensor>:<week>`, for example
`vacuum:binary_sensor.saros_20_water_shortage:2026-W50`, so the same item makes
at most one quest a week. A stuck robot adds "Rescue the robot vacuum"
(2 minutes, 15 XP) with the key `vacuum:<robot>:error:<time>`. If you also
ticked the robot vacuum in Cuest's *Devices found*, Cuest suggests its own
"Rescue the robot vacuum" quest; both share one quest because the title is
the same. Keep that title in the Wording section for this to work.

**With the device care digest.** The daily digest (below) also sees the
robot's problem sensors and battery, so you would get "Check Saros 20" or
"Charge or change the Saros 20 battery" next to "Robot care: Water
shortage". When you use this blueprint, put the robot's name as it appears in
its entity IDs (for example `saros_20`) in the digest's **Leave out by
name**.

| Input | What it does | Default |
|---|---|---|
| Robot vacuum | The robot; stuck for 5 minutes counts. | required |
| Needs-a-hand sensors (optional) | Binary sensors that are on when a hand is needed. | none |
| Wear sensors (optional) | Time-left sensors of filters, brushes and other parts. | none |
| Wear threshold | Below this counts, in the sensor's unit. | 10 |
| Phones (optional) | Phones that get the messages. | none |
| Quiet hours start / end | No messages in between. | 22:00 / 07:00 |
| Cuest open quests sensor (optional) | Turns on the Cuest quests. | empty |
| Wording | Title, messages and quest titles. `{item}` is the sensor's name without the device name. | English texts |

Example inputs in German (Wording section):

```yaml
vacuum: vacuum.saros_20
attention_sensors:
  - binary_sensor.saros_20_water_shortage
  - binary_sensor.saros_20_dock_dirty_water_box
  - binary_sensor.saros_20_dock_clean_water_box
consumable_sensors:
  - sensor.saros_20_filter_time_left
  - sensor.saros_20_main_brush_time_left
  - sensor.saros_20_side_brush_time_left
title: Saugroboter
message: "{item}: bitte kurz nachsehen."
stuck_message: "Der Saugroboter steckt fest und hätte gern Hilfe."
quest_title: "Saugroboter: {item}"
cuest_sensor: sensor.cuest_open_quests
```

The `{item}` names come from Home Assistant, so they follow its language
setting (for example "Filter time left" in English).

## Leaving home: lights off, windows check

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fleaving_home.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/leaving_home.yaml`

When everyone in **People** has been away for **Away for** (5 minutes), the
**Lights** go off, and so do the switches and media players in **Also turn
off** (a coffee machine, the TV) that are still on. Something already off,
in standby or unavailable is left alone: some TVs treat "off" as the power
button and would switch on. If a window or door in **Windows** is still
open, your phones get "Lights are off. Still open: Küche Fenster." With every
window closed, no message is sent. A sensor that is `unavailable` does not
count as open.

There are no quiet hours here: you just left, so you want to know at once,
whatever the time. A light or switch that does not answer does not stop the
window message.

It runs once per leave. A phone that drops to `unknown` for a moment while you
are out (the Companion app reconnecting on mobile data) does not count as
leaving again: the blueprint only runs when the number of people home
(`zone.home`) changed since its last run, so it runs again only after someone
came home.

**Without Cuest and with Cuest:** this blueprint does the same either way.

| Input | What it does | Default |
|---|---|---|
| People | Everyone who lives here. | required |
| Away for | How long everyone must be away first. | 5 minutes |
| Lights | Lights or light groups to turn off. | required |
| Also turn off (optional) | Switches and media players to turn off. | none |
| Windows (optional) | Window and door sensors to check. | none |
| Phones (optional) | Phones that hear about open windows. | none |
| Wording | Title, message and the word for "and". `{windows}` is the list of open windows. | English texts |

Example inputs in German (Wording section):

```yaml
persons: [person.you, person.partner]
lights: [light.alle_lichter]
also_off: [switch.kaffeemaschine]
windows: [binary_sensor.kueche_fenster, binary_sensor.balkontuer]
title: Alle weg
message: "Licht ist aus. Noch offen: {windows}."
and_word: und
```

## Evening wind-down

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fevening_wind_down.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/evening_wind_down.yaml`

At **Time** (21:30) on the chosen **Days**, the **Lights** that are on fade
to **Brightness** (40 %) and a warm **Colour temperature** (2700 K) over
**Fade time** (5 minutes). Lights that are off stay off, so a dark bedroom
is not switched on. A light that is already at the target brightness or
dimmer keeps its brightness and only gets the warm colour. Lights that
cannot change colour just dim.

**Which lights to pick.** Pick single lights, or light groups made in Home
Assistant (Settings → Devices & services → Helpers → Group). Those groups
are opened up, so only their lights that are on change. Hue rooms are
opened up too. Zigbee groups from ZHA, Zigbee2MQTT or deCONZ are different:
Home Assistant sees each of them as one light, and dimming it would switch
on every light in the group, the dark ones too. So pick the lights of such
a group one by one. deCONZ groups are recognised and left alone.

If you pick a **Scene**, it is turned on after the lights are dimmed. If
you pick **People**, it only runs when at least one of them is home. Your
phones get "The lights are getting cozy. Time to slow down." That note is
skipped in quiet hours (from 22:00 by default); the lights still dim.

Motion-light automations may raise the brightness again: when a motion
sensor turns a light on later in the evening, it uses that automation's
brightness, not this one. If you want the evening level there too, give the
motion automation a lower brightness after this time.

**Without Cuest:** lights, scene and the note.

**With Cuest:** the same, and also a quest "Quick evening tidy: 5 things
back" (2 minutes, 10 XP) with the key `winddown:<date>`, for example
`winddown:2026-12-08`. It quietly goes away at midnight. Two wind-down
automations (for example one per floor) share that one quest. Switch
**Evening tidy quest** off to keep only the lights.

| Input | What it does | Default |
|---|---|---|
| Time | When the evening begins. | 21:30 |
| Days | Days on which it runs. | every day |
| People (optional) | Runs only if one of them is home. | everyone counts |
| Lights | Single lights or Home Assistant light groups to dim; only those that are on change. | required |
| Brightness | Brightness to dim to. | 40 % |
| Colour temperature | Warm white for the evening. | 2700 K |
| Fade time | How long the lights take, in seconds. | 300 |
| Scene (optional) | A scene to turn on as well. | none |
| Evening tidy quest | With Cuest, add the evening tidy quest. | on |
| Phones (optional) | Phones that get the note. | none |
| Quiet hours start / end | No note in between. | 22:00 / 07:00 |
| Cuest open quests sensor (optional) | Turns on the Cuest quest. | empty |
| Wording | Title, message and quest title. | English texts |

Example inputs in German (Wording section):

```yaml
time: "21:30:00"
persons: [person.you, person.partner]
lights: [light.wohnzimmer, light.kueche]
scene: scene.abendlicht
title: Feierabend
message: "Das Licht wird gemütlich. Zeit, runterzufahren."
quest_title: "Kurz aufräumen: 5 Dinge zurück"
cuest_sensor: sensor.cuest_open_quests
```

## Smoke alarm

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fsmoke_alarm.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/smoke_alarm.yaml`

When any smoke, gas or carbon monoxide sensor turns on, all of this happens
at once, at any hour (quiet hours do not apply):

- the **Lights** go on at full brightness, in neutral white where the light
  can do it;
- **Media players** that are playing are paused, so you can hear the alarm;
- the **Sirens** sound;
- your phones get a **critical alert**: "Smoke detected: Feuermelder Rauch.
  Lights are on full. Check the house and get safe." On iPhone it plays a
  sound even in silent mode and Do Not Disturb; on Android it uses the alarm
  channel.

When every sensor has been `off` for a minute, the sirens are switched off
and an "All clear" message ("Feuermelder Rauch stopped. All clear.") replaces
the alert. A sensor that becomes `unavailable` (for example a detector that
lost its battery or its radio) is not taken as all clear. After 2 hours
without an all clear the automation stops waiting, and the next alarm starts
it again. Lights stay on; turn them off yourself.

While an alarm runs, a second sensor that turns on sends no new alert; the
house is already alerted. If Home Assistant restarts during an alarm, the
alert is sent again when a sensor comes back `on`. If it comes back `off`,
no all clear is sent, and a siren without its own time limit may stay on
until you switch it off.

**Critical alerts on iPhone.** Critical alerts need their own permission:
on the phone, check that **Critical Alerts** is on under **Settings →
Notifications → Home Assistant**. Send yourself a test (turn a sensor on by
hand, or use its test button) before you rely on it.

**Never depends on Cuest.** The smoke alarm has no Cuest input and never adds
a quest: alarms are not games. It works the same with Cuest stopped,
uninstalled or unreachable. It does depend on Home Assistant, your sensors'
radio (for example Zigbee) and your phones' connection, so keep the
detectors' own sirens: this blueprint adds to them, it does not replace them.

| Input | What it does | Default |
|---|---|---|
| Smoke, gas and CO sensors | Binary sensors of class smoke, gas or carbon monoxide. | required |
| Lights | Lights or light groups that go on full. | required |
| Media players (optional) | Players to pause if they are playing. | none |
| Sirens (optional) | Sirens to sound until the all clear. | none |
| Phones (optional) | Phones that get the critical alert. | none |
| Wording | Titles, messages and the word for "and". `{sensors}` is the list of sensors that went on. | English texts |

Example inputs in German (Wording section):

```yaml
smoke_sensors: [binary_sensor.feuermelder_rauch]
lights: [light.alle_lichter]
media_players: [media_player.wohnzimmer]
title: Rauchalarm
message: "Rauch: {sensors}. Das Licht ist voll an. Schau nach und bring dich in Sicherheit."
clear_title: Entwarnung
clear_message: "{sensors}: kein Rauch mehr. Entwarnung."
and_word: und
```

## Doorbell (vibration sensor)

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fdoorbell_vibration.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/doorbell_vibration.yaml`

Turns an old wired door gong into a smart doorbell. Stick a vibration sensor
(for example an Aqara one) on the gong. When it rings:

- your **Phones** get "Someone is at the door.";
- the **Speakers** you pick that are on (playing or idle) play the chime;
- the logbook gets a "Doorbell" entry.

Speakers that are off, in standby or unavailable are skipped, and one speaker
that does not answer never stops the others or the phone message. With no
**Chime URL** or no speaker, only the phones and the logbook are used.

**Quiet hours and nobody home.** In quiet hours (22:00 to 07:00) the speakers
stay silent and the phones are still told. If you pick **People** and all of
them are away, the speakers also stay silent and the phones get "Someone rang
the doorbell while nobody was home." Leave **People** empty to always chime.

**Door slam filter.** A slammed door shakes the gong too. Pick the **Door
contacts** of the doors that can slam: if any of them changed (opened,
closed, or went unavailable) in the **Door slam window** (10 seconds) before
the vibration, or changes in the 10 seconds after it, nothing happens. This
means the bell is announced 10 seconds after the vibration, when the window
has passed. This wait also applies when you pick no door contacts: the chime
then plays the same number of seconds after the ring. A change of a contact's
attributes only (for example its battery level) does not count. Set the window
to 0 to ring at once.

**Cooldown.** After a ring, vibrations are ignored for **Cooldown** seconds
(30), so a visitor who rings twice, or a gong that rings on, is announced once.

**The chime URL.** Cuest serves a chime for this at `/cuest/doorbell.wav` on
your Home Assistant, for example
`http://homeassistant.local:8123/cuest/doorbell.wav`. Use the address your
speakers can reach: a full URL with the host and port you use for Home
Assistant (an IP address works if the name does not resolve on the speakers).
It plays through Music Assistant (`music_assistant.play_announcement`) at
**Chime volume** (60 %) without a pre-announce sound. Any other sound file
that is reachable by URL works too. The chime needs Music Assistant: without
it the speaker step fails and the run stops after the phones are told.

**Sensitivity tip.** A sensitive vibration sensor also reacts to footsteps and
traffic. Start with the sensitivity set to "low" (in Zigbee2MQTT, the sensor's
**Sensitivity** setting), ring the bell, and raise it only if the ring
does not show up. Zigbee2MQTT also holds the DJT11LM `vibration` sensor "on" for
`vibration_timeout` (90 seconds by default). Set it to a few seconds, below
**Cooldown**, or repeat rings and rings shortly after a door slam go unnoticed.

**Never depends on Cuest.** It has no Cuest input and never adds a quest. It
only tells you about the bell: it never opens or unlocks a door.

| Input | What it does | Default |
|---|---|---|
| Vibration sensor | The binary sensor on the gong. | required |
| Door contacts (optional) | Contact sensors of doors that can slam. | none |
| Door slam window (seconds) | Door changes this close to the vibration cancel the ring (0 to 60). | 10 |
| Cooldown (seconds) | Vibrations after a ring are ignored for this long (0 to 300). | 30 |
| People (optional) | When all are away, speakers are silent and the away message is sent. | none |
| Phones (optional) | Phones that get the message. | none |
| Speakers (optional) | Players that play the chime. | none |
| Chime URL (optional) | Full URL of the chime sound. | empty |
| Chime volume | Volume of the chime in percent. | 60 |
| Quiet hours start / end | The speakers stay silent in between. | 22:00 / 07:00 |
| Ring stamp (optional) | Date-and-time helper set to now on every real ring, e.g. for a "rang 5 min ago" tile. | empty |
| Wording | Title, message and message while away. | English texts |

Example inputs in German (Wording section):

```yaml
bell_sensor: binary_sensor.gong_vibration
door_contacts: [binary_sensor.haustuer]
speakers: [media_player.kueche, media_player.wohnzimmer]
chime_url: http://homeassistant.local:8123/cuest/doorbell.wav
title: Türklingel
message: Jemand ist an der Tür.
away_message: Jemand hat geklingelt, während niemand zu Hause war.
```

## Intercom ring (Nuki Opener)

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fintercom_ring.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/intercom_ring.yaml`

Reacts to the ring of a door intercom that a Nuki Opener listens to (through
Nuki Hub and MQTT). When it rings:

- your **Phones** get "Someone is ringing downstairs." with an **Open** button;
- the **Speakers** you pick that are on (playing or idle) play the chime;
- the logbook gets an "Intercom" entry.

**The ring entity.** After pairing, Nuki Hub names the ring entity itself
(look under the Opener's device in Home Assistant). Pick whichever of these it
created: a binary sensor rings when it turns on, an event entity rings on every
new event, and a sensor rings on every change to a real value. Going from or
to unavailable or unknown never rings, and neither does a change of attributes
only.

**The Open button.** Pick the **Door opener**: a lock (the button calls
`lock.open`) or a button entity (it calls `button.press`). Tapping Open opens
the door only if the latest ring is at most **Open window** minutes old (3);
you then get "Door opened." After that, the tap opens nothing and you get "That
ring was a while ago, so the door stays closed." Leave **Door opener** empty to
get the message without a button. If the opener is unavailable when you tap, nothing
is opened and you get "The door opener can't be reached right now." (a button
that has never been pressed shows as unknown and still works). On iPhone the
Open button asks you to unlock the phone first. The blueprint never opens the
door by itself, only when you tap Open.

**One instance per ring entity.** The Open button's action id comes from the
ring entity. Use one instance per ring entity and put all phones in it; two
instances for the same ring would both react to one tap.

**Quiet hours.** In quiet hours (22:00 to 07:00) the speakers stay silent and
the phones are still told, with the Open button. There is no away rule: someone
downstairs may be a delivery, so the phones always hear it.

**The chime URL.** Works like the doorbell's: for example
`http://homeassistant.local:8123/cuest/doorbell.wav`, played through Music
Assistant at **Chime volume** (60 %). One speaker that does not answer never
stops the others or the phones. Without Music Assistant the speaker step fails
and the run stops after the phones are told.

**Never depends on Cuest.** It has no Cuest input and never adds a quest.

| Input | What it does | Default |
|---|---|---|
| Ring | Binary sensor, event or sensor of the intercom ring. | required |
| Door opener (optional) | Lock or button that opens the door; empty = no Open button. | empty |
| Open window (minutes) | How long after a ring Open still works (1 to 15). | 3 |
| Phones (optional) | Phones that get the message with the Open button. | none |
| Speakers (optional) | Players that play the chime. | none |
| Chime URL (optional) | Full URL of the chime sound. | empty |
| Chime volume | Volume of the chime in percent. | 60 |
| Quiet hours start / end | The speakers stay silent in between. | 22:00 / 07:00 |
| Ring stamp (optional) | Date-and-time helper set to now on every real ring, e.g. for a "rang 5 min ago" tile. | empty |
| Wording | Title, message, Open button, and the messages after opening, when the opener is unreachable and after the window. | English texts |

Example inputs in German (Wording section):

```yaml
ring_entity: binary_sensor.nuki_opener_ring_detection
door_opener: lock.nuki_opener
speakers: [media_player.kueche, media_player.wohnzimmer]
chime_url: http://homeassistant.local:8123/cuest/doorbell.wav
title: Gegensprechanlage
message: Es klingelt unten.
open_button: Öffnen
opened_message: Tür geöffnet.
unreachable_message: Der Türöffner ist gerade nicht erreichbar.
too_late_message: Das Klingeln ist schon eine Weile her, die Tür bleibt zu.
```

## Front door lock (Nuki)

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Ffront_door_lock.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/front_door_lock.yaml`

Keeps an eye on the front door lock, for example a Nuki. Your **Phones** hear
from it when:

- it is the **Night check** time (23:00) and the door is not locked: "The front
  door is not locked yet." with a **Lock** button;
- everyone in **People** has been away for **Away for** (10 minutes) and the
  door is not locked: "Everyone is out and the front door is not locked." with
  a **Lock** button;
- the lock reports that it is stuck: "The front door lock is stuck. Please have
  a look." (no button).

**Only a real "not locked".** The night and away messages come only when the
lock says `unlocked`, `open`, `opening` or `unlocking`. A lock that is locked,
locking, unavailable or unknown makes no message. Everyone away means: People
is not empty and none of them is home. If they are all away already when the
automation starts, the next time someone leaves and everyone is away again
starts the wait.

**A lock that reports after you left.** If the lock turns `unlocked` or
`open` while everyone is already away and stays that way for 2 minutes, the
away message comes then too. A hub that is slow to report the lock (or a lock
unlocked while everyone is out) is caught this way. The 2 minutes give someone coming home
time to be seen as home first.

**Lock by itself (optional).** Set **Lock by itself after** (for example 5
minutes) and the away message still comes with its Lock button. If you do not
tap it, the blueprint waits that long and then locks the door by itself, but
only if everyone is still away, the door contact says the door is shut and the
lock still says `unlocked` or `open` (not unavailable or unknown). It then waits
up to a minute like a tap and you get "Nobody is home, so the front door locked
itself.", the stuck message, or "The lock did not confirm. Please check the
door." It never locks by itself after the night message or the open door
message. 0 (the default) turns it off.

**Lock when the door shuts (optional).** Turn on **Lock when the door shuts**
and pick a **Door contact**. Every time the contact goes from open to shut and
stays shut for **Wait after the door shuts** (5 seconds), the blueprint locks
the door, whoever is home. If the lock still holds the latch (`open`,
`opening` or `unlocking`), it waits up to a minute for it to let go first. It
locks only a lock that says `unlocked`, so a locked, unavailable or stuck lock
is left alone, and a contact coming back from unavailable or unknown does not
count as the door shutting. Opening the door again during the wait starts
over. It is silent when the lock confirms; if the lock does not report
`locked` within a minute you get "The lock did not confirm. Please check the
door."

**The door contact.** Pick a **Door contact** (a binary sensor that is on while
the door is open) and the night and away messages say "The front door is still
open." without a button, because locking an open door does not help.

**The Lock button.** Tapping Lock calls `lock.lock` on your lock and you get
The tap works at any time of day, also hours after the message.

- If the door contact says the door is open when you tap, nothing is locked and
  you get "The front door is still open." That message has no Lock button, so
  close the door and use the Nuki app.
- If the lock is unavailable or unknown, nothing is locked and you get "The
  front door lock can't be reached right now."
- Otherwise it calls `lock.lock` and waits up to a minute for the lock to report
  `locked` ("Front door locked.") or `jammed` ("The front door lock is stuck.
  Please have a look."). If it reports neither in that time, you get "The lock
  did not confirm. Please check the door."
- A lock that is already locked is locked again and confirmed from its state.

One instance per lock: the Lock button's action id comes from the lock, so put
all phones in that one instance. The stuck alert ignores the door contact.
Without **Lock by itself after**, the blueprint never locks the door by itself,
only when you tap Lock.

**Never depends on Cuest.** It has no Cuest input and never adds a quest.

| Input | What it does | Default |
|---|---|---|
| Front door lock | The lock to watch. | required |
| Door contact (optional) | Binary sensor that is on while the door is open. | empty |
| People (optional) | Persons for the "everyone is away" message. | none |
| Away for | How long everyone must be away. | 10 minutes |
| Lock by itself after (optional) | Wait after the away message, then lock if still everyone away and the door shut. | 0 (off) |
| Lock when the door shuts | Lock every time the door contact says the door fell shut. | off |
| Wait after the door shuts | How long the door must stay shut first. | 5 seconds |
| Night check | Time of the daily check. | 23:00 |
| Phones (optional) | Phones that get the messages. | none |
| Wording | Title, the night, away, open and stuck messages, the Lock button, and the locked, locked-by-itself, unreachable and not-confirmed messages. | English texts |

Example inputs in German (Wording section):

```yaml
lock: lock.nuki_haustuer
door_contact: binary_sensor.haustuer_kontakt
persons: [person.ada, person.ben]
auto_lock_after: {hours: 0, minutes: 5, seconds: 0}
lock_on_close: true
title: Haustür
night_message: Die Haustür ist noch nicht abgesperrt.
away_message: Alle sind weg und die Haustür ist nicht abgesperrt.
open_message: Die Haustür steht noch offen.
jammed_message: Das Schloss der Haustür klemmt. Bitte nachsehen.
unreachable_message: Das Schloss der Haustür ist gerade nicht erreichbar.
unconfirmed_message: Das Schloss hat nicht bestätigt. Bitte die Tür prüfen.
lock_button: Absperren
locked_message: Haustür abgesperrt.
auto_locked_message: Niemand ist daheim, die Haustür hat sich selbst abgesperrt.
```

## Device care: daily digest

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fdevice_care_digest.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/device_care_digest.yaml`

Once a day at **Time** (10:00), this blueprint looks over every sensor and
binary sensor in the house and collects the devices that need a hand:

- **Empty battery:** a battery sensor (in %) at 5 % or less: "Change the
  Thermostat Büro battery".
- **Problem:** a device that reports a problem. That is a binary sensor of
  class *problem* that is on, or a sensor whose device class is *problem*
  and whose state is `on` (some integrations, for example TP-Link powerline
  adapters, report it that way): "Check Waschmaschine".
- **Odd temperature:** a temperature sensor in °C or °F that reads below
  -50 °C or above 100 °C (°F is converted): "Check the Attic sensor".
  Sensors in other units (kelvin, or none) are not checked.
- **Low battery:** a battery sensor at or below **Battery threshold**
  (20 %), or a low-battery binary sensor that is on: "Charge or change the
  Lamp battery".

If it finds any, one message lists them in that order, then by name: "2
small things for your devices: Change the Thermostat Büro battery; Check
Waschmaschine." If all is well, nothing is sent. The message is skipped in
quiet hours; with Cuest, the quests are still added.

**At most 10 a day.** The message names at most **Most things per day**
(10), the most important first, and adds "and 5 more" for the rest. With
Cuest, only those get a quest. The rest come back on a later day, once the
first ones are done. On a first run in a big house, a low **Battery
threshold** (for example 10 %) keeps the list short.

The name is the device's name (the name you gave it, if any). Without a
device, it is the sensor's name without "Battery" or "Temperature" at the
end. One device with several problem sensors is listed once. Sensors that
are `unavailable` or `unknown` are skipped, so you never read "unknown" in
the message.

**Give your devices their own names.** Devices with the same name are
listed once. Three thermostats that are all still called by their model
(for example `TS0601`) show up as one item, so rename them in Home
Assistant ("Thermostat Büro", "Thermostat Bad") and each one is listed.

**Thermostats with a flat battery.** Many radiator thermostats report 0 %
and a temperature of -327.68 °C at the same time. That is one thing to do,
so the temperature is not listed when the same device already has a battery
on the list. That also holds when you leave the battery sensor out: its
-327.68 °C reading stays out too.

**Leave things out.** Laptops and phones report their batteries too, and
they charge on their own schedule. Some temperature sensors are hot by
design: 3D-printer nozzles and beds, ovens, saunas, grill and meat probes
read above 100 °C when in use. Put words of their entity IDs in **Leave out
by name**, for example `macbook`, `iphone`, `nozzle` or `sauna` (upper or
lower case does not matter), or pick single entities in **Leave out**. If
you use the robot vacuum care blueprint, add the robot here too (for example
`saros_20`), so its needs are not listed twice.

**Light on the house.** The look over all sensors happens once a day inside
the automation's run, not in a trigger, so it does not keep a Raspberry Pi
busy.

**Without Cuest:** only the message.

**With Cuest:** the message goes out as well, and each thing becomes a
quest with the key `care:<kind>:<entity>:<week>`, for example
`care:battery_critical:sensor.thermostat_buero_battery:2026-W50`, so the
same thing makes at most one quest a week (a very long entity ID is cut
short in the key). Kinds, minutes and XP:

| Kind | Quest | Minutes | XP |
|---|---|---|---|
| `battery_critical` | Change the {name} battery | 5 | 30 |
| `problem` | Check {name} | 10 | 20 |
| `temperature` | Check the {name} sensor | 5 | 10 |
| `battery_low` | Charge or change the {name} battery | 5 | 5 |

A quest that is still open the next week is kept: Cuest joins it by its
title, so a thermostat that waits for a battery for two weeks is still one
quest.

| Input | What it does | Default |
|---|---|---|
| Time | When the daily look happens. | 10:00 |
| Battery threshold | At or below this a battery counts. | 20 % |
| Most things per day | At most this many in the message and as quests. | 10 |
| Problem sensors | Also list devices that report a problem. | on |
| Odd temperatures | Also list impossible temperatures. | on |
| Leave out (optional) | Entities that are never listed. | none |
| Leave out by name (optional) | Words in entity IDs that are never listed. | none |
| Phones (optional) | Phones that get the message. | none |
| Quiet hours start / end | No message in between. | 22:00 / 07:00 |
| Cuest open quests sensor (optional) | Turns on the Cuest quests. | empty |
| Wording | Title, messages, "and {more} more" and quest titles. `{n}` is how many, `{items}` the quest titles, `{name}` the device's name. Translate both messages and "More things". | English texts |

Example inputs in German (Wording section):

```yaml
time: "10:00:00"
battery_threshold: 20
exclude_text: [macbook, iphone, saros_20]
title: Geräte-Pflege
message: "{n} Kleinigkeiten für deine Geräte: {items}."
message_one: "Eine Kleinigkeit für deine Geräte: {items}."
more_items: "und {more} weitere"
battery_critical_title: "Batterie von {name} tauschen"
battery_low_title: "{name}: Batterie laden oder tauschen"
problem_title: "{name} prüfen"
temperature_title: "Sensor {name} prüfen"
cuest_sensor: sensor.cuest_open_quests
```

## Daily quest nudge (Cuest only)

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fdaily_quest_nudge.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/daily_quest_nudge.yaml`

This blueprint needs Cuest: it reads the **Cuest open quests sensor** and
sends notes to your phones. It adds and finishes no quests.

**In the morning** at **Morning time** (08:30), the note says:

- "Unload the dishwasher gives triple XP today." when Cuest has picked a
  quest of the day;
- otherwise "3 quests are waiting. Pick any, even a tiny one." (or "1 quest
  is waiting. Even a tiny step counts.");
- nothing when no quest is waiting. Switch **Skip when nothing is waiting**
  off to get "Nothing is waiting today. Enjoy it." instead.

**In the evening** at **Evening time** (19:30), one gentle nudge comes only
when nobody has finished a quest today and quests are waiting: "Still time
for one small quest today: Unload the dishwasher. Just 2 minutes counts." It
names the quest of the day, or else the first waiting quest. A day with a
finished quest gets no evening note. Switch **Evening nudge** off to keep
only the morning note.

The evening note uses Cuest's numbers for today. Cuest sends fresh numbers
when the day changes; if the sensor still holds yesterday's, the nudge waits
for the next evening. Cuest's `CUEST_TZ` must be the same time zone as Home
Assistant's, or "today" never matches and the evening note never comes. If
the Cuest sensor is `unavailable` or `unknown` (Cuest cannot be reached), or
it has no `stats_day` attribute (an older Cuest), nothing is sent. Both notes are skipped in quiet
hours, and the evening note replaces the morning one on the phone.

| Input | What it does | Default |
|---|---|---|
| Cuest open quests sensor | Where the quests and today's numbers come from. | required |
| Morning time | When the morning note comes. | 08:30 |
| Skip when nothing is waiting | No morning note when no quest is waiting. | on |
| Evening nudge | The evening note when nothing is done yet. | on |
| Evening time | When the evening note comes. | 19:30 |
| Phones (optional) | Phones that get the notes. | none |
| Quiet hours start / end | No notes in between. | 22:00 / 07:00 |
| Wording | Titles and texts; `{quest}` is a quest title, `{n}` the number waiting. | English texts |

Example inputs in German (Wording section):

```yaml
cuest_sensor: sensor.cuest_open_quests
morning_title: Quest des Tages
quest_of_day_message: "{quest} bringt heute dreifach XP."
waiting_message: "{n} Quests warten. Such dir eine aus, auch eine kleine."
waiting_one_message: "Eine Quest wartet. Schon ein kleiner Schritt zählt."
empty_message: "Heute wartet nichts. Genieß es."
evening_title: Eine kleine Quest?
evening_message: "Noch Zeit für eine kleine Quest: {quest}. Schon 2 Minuten zählen."
```

## Weekly recap (Cuest only)

[![Open your Home Assistant instance and show the blueprint import dialog with a specific blueprint pre-filled.](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FLetsManu%2Fcuest%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fcuest%2Fweekly_recap.yaml)

Import URL:
`https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/weekly_recap.yaml`

This blueprint needs Cuest too. Once a week, on **Day** (Sunday) at
**Time** (19:00), your phones get a short look back at the week (Monday to
Sunday, all players together): "This week: 12 quests and 340 XP. Ada is
level 5." A week without a finished quest gets "A quiet week. Rest counts
too."

The hero line ("Ada is level 5.") comes from **Cuest level sensor**, one
player's level sensor (for example `sensor.cuest_ada_level`). Leave it empty
and the recap ends after the XP.

The recap only uses this week's numbers. If Cuest has sent nothing since
Monday, the sensor still holds last week's, and that week's recap is
skipped. Cuest's `CUEST_TZ` must be the same time zone as Home Assistant's,
or the weeks never match and no recap comes. If the Cuest sensor is
`unavailable` or `unknown`, or it has no `stats_day` attribute (an older
Cuest), nothing is sent. A recap inside quiet hours is skipped.

| Input | What it does | Default |
|---|---|---|
| Cuest open quests sensor | Where the week's numbers come from. | required |
| Cuest level sensor (optional) | A player's level, for the hero line. | none |
| Day | Day of the recap. | Sunday |
| Time | When the recap comes. | 19:00 |
| Phones (optional) | Phones that get the recap. | none |
| Quiet hours start / end | No recap in between. | 22:00 / 07:00 |
| Wording | Title and texts; `{quests}`, `{xp}`, `{hero}`, and `{name}` / `{level}` in the hero line. | English texts |

Example inputs in German (Wording section):

```yaml
cuest_sensor: sensor.cuest_open_quests
level_sensor: sensor.cuest_ada_level
title: Deine Woche
message: "Diese Woche: {quests} Quests und {xp} XP. {hero}"
message_one: "Diese Woche: 1 Quest und {xp} XP. {hero}"
hero_message: "{name} ist Level {level}."
quiet_message: "Eine ruhige Woche. Ausruhen zählt auch."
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
