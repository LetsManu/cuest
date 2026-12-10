# Arcane Hearth dashboard cards

Twelve Home Assistant dashboard cards in the Arcane Hearth look: a pixel-art
house header, liquid orbs, a warmth trail, rune gauges, a quest board, a bard,
spell tiles, a washing machine and more. They ship inside the Cuest integration. The four dashboards in
[section 4](#4-dashboards) are ready to paste.

## 1. Enable

The cards come with the Cuest integration. There is no HACS card to add and no
Lovelace resource to create: when Cuest is set up, it serves
`/cuest/cuest-arcane.js` and Home Assistant loads it on every page.

- After you update Cuest, reload the browser (a hard reload on the first
  try) so the new card file is fetched.
- The fonts (Pixelify Sans and Inter) load from Google Fonts. If that is
  blocked (offline, an ad blocker, a DNS filter), the cards fall back to a
  monospace and a system font and still work.

### Install Cuest

The integration also needs the Cuest server and the bridge secret: follow
[install-home-assistant.md](install-home-assistant.md) for that setup.

With HACS (here called **Marketplace**):

1. Fix the Marketplace token if it shows as disabled: Settings, Devices &
   services, Marketplace, the three dots, Reconfigure (sign in with GitHub
   again).
2. Marketplace, the three dots, **Custom repositories**: add
   `https://github.com/LetsManu/cuest` as type **Integration**.
3. Open Cuest in Marketplace, **Download**, then restart Home Assistant.
4. Settings, Devices & services, **Add integration**, **Cuest**.

By hand: copy the folder `custom_components/cuest` from this repository into
`custom_components/cuest` on your Home Assistant (for example through the
Samba share `config`: `\\homeassistant\config\custom_components\cuest`),
restart Home Assistant, then add the integration **Cuest** as above.

## 2. Theme

The cards bring their own colours: panels, and a night background behind
headings and quest scrolls, so they look the same on Home Assistant's light and
dark themes. The dashboards in section 4 also set the view background
(`background: "#14172A"`), so the page around the cards is the night sky of the
mockups; keep that line. The theme below makes the rest of Home Assistant
(sidebar, toolbar, built-in cards) match. Add it once in
`configuration.yaml` (skip this if you already have a `frontend:` block; just
add the `themes:` line to it):

```yaml
frontend:
  themes: !include_dir_merge_named themes
```

Create the folder `themes` next to `configuration.yaml` and put this in
`themes/cuest_arcane.yaml`. Restart Home Assistant once if the `frontend:`
block is new; otherwise use Developer tools, Actions, **Frontend: Reload
themes**.

```yaml
Cuest Arcane:
  primary-background-color: "#14172A"
  lovelace-background: "#14172A"
  card-background-color: "#1D2140"
  ha-card-background: "#1D2140"
  ha-card-border-color: "#33395F"
  ha-card-border-width: 2px
  ha-card-border-radius: 18px
  primary-text-color: "#ECE4D2"
  secondary-text-color: "#A9A3BE"
  primary-color: "#F7D27A"
  accent-color: "#C9A14A"
  divider-color: "#2C3256"
  state-icon-color: "#F7D27A"
  app-header-background-color: "#14172A"
  app-header-text-color: "#F7D27A"
  sidebar-background-color: "#14172A"
  sidebar-text-color: "#ECE4D2"
```

Pick it for yourself under your profile, **Theme**, **Cuest Arcane**. To use
it on one dashboard only, edit the dashboard, open the pencil next to the
view name, and set **Theme**.

## 3. Card reference

All cards check their options when the dashboard loads. A wrong option value shows
Home Assistant's red error card with the card name and the reason, for example
`cuest-trail-card: "hours" must be between 1 and 168`. A configured entity that
does not exist shows a small "Entity not found" panel inside the card.
Unknown, unavailable and non-numeric values show a dash, never `NaN`.

Standard Home Assistant card keys such as `visibility`, `grid_options` and
`view_layout` are allowed on every card. Option names a card does not know are
ignored without an error, so a misspelled name silently does nothing: check the
spelling if an option has no effect.

Entity ids in the options always look like `domain.name`.

### cuest-arcane-header

The pixel-art alpine village: a chalet, a barn and a lamp under a sky that
follows the sun and the weather. Lit windows follow the lights that are
on: none on gives none lit, otherwise at least 1 and at most 5 lit. The clock
uses Home Assistant's time zone, or the browser's when your profile's time
zone setting says so. The `phone` and `wide` variants show `outside` and `inside`.

The village can also show what the house is doing. The chalet always has a
chimney and a (closed) front door, and on a clear, dark night a shooting star
crosses the sky every half minute or so. Smoke follows `heating`, or any thermostat that reports
heating when `heating` is not set; the door, the weather and the robot follow
their own entities. Smoke, the door and the robot belong to the village, so the `wide`
variant accepts those settings but does not draw them; weather falls in both.
The sky follows `sun`: it fades from night through dawn and sunset to day, the
sun crosses by day and the moon by night, and stars come out after dusk and
fade as cloud cover grows.
The weather changes the sky as well: more cloud cover dims and greys it and
brings more clouds, `windy` moves them faster, `fog` adds a second layer of
mist, rain and snow fall in front of the village, and `lightning` and
`lightning-rainy` add dark clouds with flashes. The village keeps its lights
and clouds in both variants. In `wide` the chalet sits at the left under the
title; a wider card shows more landscape to the right and a narrower one more
sky above.
Motion stops when the device asks for reduced motion: the door is still drawn
open and the robot still sits where it is.

The same card also draws page titles (`variant: title`, 28 px, for example
"Spells") and section headings (`variant: section`, 18 px, for example
"Scenes") in the Arcane look. Use them instead of Home Assistant's `heading`
card: they paint their own night background, so they read the same on a light
or dark Home Assistant theme. These two variants need `title`, take an optional
`link`, and have no village, clock or orbs.

| Option | Default | Notes |
|---|---|---|
| `title` | `Cuest Home` | Heading text. |
| `mood` | `the house is happy` | Line under the heading. |
| `outside` | none | Temperature entity (`sensor.*` or `climate.*`). Shown as "{t} outside". The line is left out when the entity is missing or has no number. |
| `inside` | none | Same, shown as "{t} inside". |
| `sun` | `sun.sun` | Sun entity. Sky colour, sun and moon follow its elevation and its `next_rising` and `next_setting`. Without it (or when it is missing) the clock is used: day from 07:00 to 19:00. |
| `heating` | none | Chimney smoke while this entity is `on`, `heat`, `heating` or a number above 0 (for example a "rooms heating" count). Not set: smoke while any thermostat reports `hvac_action: heating`. |
| `door` | none | Front door (`binary_sensor`). Open (`on`/`open`): the door swings open with warm light; after 5 minutes open the light turns ember. |
| `weather` | none | `weather.*` entity. `rainy`/`hail` rain, `pouring` heavy rain, `snowy` snow, `snowy-rainy` both, `lightning-rainy` rain with flashes, `lightning` flashes. `partlycloudy`, `windy` and `windy-variant` bring a few clouds (`windy` drifts them faster), `cloudy` and `exceptional` more and greyer ones, `fog` thick mist; wet weather and storms bring dark clouds too. `sunny`, `clear-night` and anything else stay clear. |
| `vacuum` | none | `vacuum.*` entity. A little robot roams the ground while `cleaning`, drives home while `returning`, parks by the door when `docked`, `idle` or `paused`, and blinks ember on `error`. Hidden while unavailable. |
| `variant` | `phone` | `phone` (210 px tall village), `wide` (heading and orbs side by side), `title` (page title) or `section` (section heading). |
| `orbs` | none | Only with `variant: wide`. Up to 4 orb items, same options as in `cuest-orb-card`. |
| `link` | none | Only with `variant: title` or `section`: `name` and `path`, shown as a link on the right, for example `{ name: Home, path: /system-ok/ok }`. |

```yaml
type: custom:cuest-arcane-header
title: Cuest Home
outside: sensor.cuest_outside_temperature  # replace entity id
inside: sensor.climate_sensor_temperature
heating: sensor.rooms_heating          # replace entity ids
door: binary_sensor.front_door_contact
weather: weather.forecast_home
vacuum: vacuum.robot
```

### cuest-orb-card

One to four liquid orbs in one panel. Use either one orb directly on the
card (it still needs `preset:`), or `orbs:` with up to 4 items. Each orb
takes:

| Option | Default | Notes |
|---|---|---|
| `preset` | required | `online` (share of entities that are not unavailable), `lights` (lights on), `health` (quest board health), `percent` (an entity that already holds 0 to 100), `ratio` (entity divided by `max`). |
| `color` | by preset | `mana` (online, percent, ratio), `health` (health), `glow` (lights). |
| `entity` | none | Required for `percent` and `ratio`. |
| `max` | none | Required for `ratio`: a number above 0 or an entity id. |
| `show` | `percent` | `ratio` only. `percent` shows the share; `value` shows the entity's own value with its unit (for example `1,234.5 kWh`). The liquid level is always value divided by `max`. |
| `label` | by colour | Word before the number: Mana, Health or Glow. |
| `sublabel` | by preset | Small text under the number, for example "online", "3 quests", "lights on". |
| `domains` | none | `online` only: count only these domains. Without it, automation, script, scene, zone, sun, person, update and `input_*` are skipped. |
| `integrations` | none | `online` only: count only these integrations. |
| `exclude` | none | Entity ids to leave out; `*` is a wildcard. Works for `online`, `lights` and `health`. |
| `battery_threshold` | `20` | `health` only, 1 to 100. |

Online share is the share of counted entities whose state is not
`unavailable`. Lights count only real lights: light groups (a group helper, a
Zigbee2MQTT or Hue group) are skipped, so a group and its members never count
twice. Health is `100 * (checked - faulty) / checked` rounded, or 100 when
nothing is checked (see Quest board for what is checked).

```yaml
type: custom:cuest-orb-card
orbs:
  - preset: online
  - preset: health
  - preset: lights
```

### cuest-trail-card

A line chart of one or two sensors from the Home Assistant history. The
history is fetched when the card loads and then at most once every 5 minutes.
The chart is resampled to at most 48 points. With two sensors each line gets
its own scale by default: the main sensor in the upper part of the chart, the
second one in a strip below it, as in the mockup (`scale: shared` puts both on
one scale over the full height).

| Option | Default | Notes |
|---|---|---|
| `entity` | required | Main sensor (gradient line). |
| `entity2` | none | Second sensor (dashed blue line). |
| `name`, `name2` | friendly names | Legend names. |
| `hours` | `24` | Span, 1 to 168. |
| `scale` | `separate` | `separate` (each line on its own range, main above, second below) or `shared` (one range for both lines). Only matters with `entity2`. |
| `title` | `Warmth trail` | Heading. |

```yaml
type: custom:cuest-trail-card
entity: sensor.climate_sensor_temperature
entity2: sensor.cuest_outside_temperature
hours: 24
```

### cuest-rune-gauge

A round gauge. For a thermostat it shows the target and has minus and plus
buttons; for a sensor it shows the value. Taps are debounced for 800 ms and
send one `climate.set_temperature` with the final target. The step is the
thermostat's `target_temp_step` (default 0.5); the range is its `min_temp` and
`max_temp` (default 7 to 35). Thermostats in `heat_cool` mode show their range
without buttons. For a number helper (`input_number.*`) that holds a room's
target (see the *keep a room at its temperature* blueprint), the gauge shows
the helper's value and the buttons send `input_number.set_value`; the range
and step are the helper's own. Add `climate` to show the thermostat's reading
and action under it, and `current` for a room sensor's reading instead. An impossible reading (below -50 or above 100 °C, such as a
thermostat reporting -327.7) shows as "—" instead of a number: the current
temperature is left out, and a sensor rune shows "—" with an empty arc.

| Option | Default | Notes |
|---|---|---|
| `entity` | required | `climate.*`, `sensor.*` or `input_number.*` (a room target). |
| `climate` | none | `input_number` only: the thermostat whose reading and action are shown. |
| `current` | none | `input_number` only: a `sensor.*` (or `climate.*`) for the room's reading; wins over `climate`. |
| `rune` | `fire` for climate and helpers; `water` for humidity sensors, else `arcane` | `fire`, `water` or `arcane`. |
| `name` | friendly name | Shown in the title. |
| `controls` | `true` | `false` hides the buttons and makes the card compact. |
| `min`, `max` | sensors: 0 and 100 | Scale of a sensor. `min` must be below `max`. |
| `windows` | none | One or more `binary_sensor.*` windows or doors of the room. While any is open, a line under the title says so. |
| `window_text` | `Window open` | Text of that line, e.g. `Fenster offen`. |
| `window_closed_text` | none | Shown (muted) while all are closed, e.g. `Fenster zu`. Without it, nothing shows then. |

```yaml
type: custom:cuest-rune-gauge
entity: climate.thermostat_buero  # replace entity id
rune: fire
```

### cuest-quest-board

Everything that needs a hand, as small quests with XP, found by itself:

| Quest | When | XP |
|---|---|---|
| Critical battery | `sensor` with `device_class: battery` and unit `%`, at or below 5 % | 30 |
| Problem | `binary_sensor` or `sensor` with `device_class: problem` that is `on`; two or more on devices of the same model become one scroll | 20 |
| Impossible temperature | temperature sensor below -50 or above 100 degrees C (Fahrenheit is converted); merged into the device's battery scroll if it has one | 10 |
| Update | an `update.*` entity that is `on` | 10 |
| Low battery | a battery `sensor` at or below `battery_threshold`; or a `binary_sensor` with `device_class: battery` that is `on` | 5 |

Order: critical battery, problem, temperature, low battery, update, then by
name. The compact teaser uses shorter wording: a battery quest reads
"{device model} at {n} %" (for example "Thermostat at 0 %") and a group of
problems reads "Check 3 thermostat valves" with just the rooms underneath. A
model that is a product code (digits, dots or underscores, or longer than 20
characters, such as TS0601) is left out: "Battery at 14 %", "Check 3 devices".
The full board keeps the long wording. Health is `100 * (checked - faulty) / checked`, where `checked` is the
number of battery, problem, temperature and update entities inspected after
`exclude`, and `faulty` the distinct entities among them that have a quest.

Home Assistant admins also see **Add to my Cuest quests** (adds the small
quest to the Cuest quest list; battery 5 minutes, problem 10, temperature 5,
energy low) and **Install** on updates. Everyone else sees neither button.

| Option | Default | Notes |
|---|---|---|
| `title` | `Quest board` | Heading. |
| `variant` | `full` | `full` or `compact`. |
| `limit` | `full`: all, `compact`: 2 | 1 to 100. |
| `battery_threshold` | `20` | 1 to 100. |
| `exclude` | none | Entity ids to ignore; `*` is a wildcard. |
| `more_path` | none | Where the "more on the board" link goes, for example `/system-faults`. |
| `show_summary` | `false` | Adds the health orb and the summary line. |
| `allow_add` | `true` | `false` hides the add button for admins too. |

```yaml
type: custom:cuest-quest-board
variant: compact
more_path: /system-faults
```

### cuest-allies-card

Integrations that are resting: an integration (from the entity registry) with
at least `min_entities` entities of which half or more are `unavailable`.
Sorted by the number of unavailable entities; the first `limit` are shown with
a "+ N more allies" button for the rest.

| Option | Default | Notes |
|---|---|---|
| `title` | `Resting allies` | Heading. |
| `limit` | `4` | 1 to 50. |
| `min_entities` | `1` | Ignore integrations with fewer entities. |
| `ignore` | none | Integration names to skip, for example `ibeacon`. |
| `names` | none | Map of integration name to display name. |

```yaml
type: custom:cuest-allies-card
ignore:
  - ibeacon
```

### cuest-hero-card

Your Cuest hero: level, title, XP bar, streak and chest keys. XP needed
comes from the Cuest sensors.

| Option | Default | Notes |
|---|---|---|
| `player` | the player linked to the logged-in user | A Cuest player id, for a card about one person. |

```yaml
type: custom:cuest-hero-card
```

### cuest-rooms-card

One row per room with the number of lit lights and the temperature. A row shows
"check" when the only reading is impossible and "battery" when the sensor's
battery is at or below `battery_threshold`. Without a `temperature` override the card prefers a thermostat
(`climate.*`) in the area and skips sensors whose device or name mentions an oven, stove, fridge or freezer
(oven, herd, backofen, ofen, kühlschrank, gefrier and similar).

| Option | Default | Notes |
|---|---|---|
| `title` | `Rooms` | `null` hides the heading. |
| `heading` | `outside` | `outside` puts the heading above the panel, `inside` inside it. |
| `areas` | all areas | A list of area names or ids, or items `{ area, name, temperature }`. `temperature` is a `sensor.*` or a `climate.*` entity (its `current_temperature`). |
| `path` | none | Makes rows tappable. `{area}` is replaced by the area id. |
| `battery_threshold` | `20` | 1 to 100. |

```yaml
type: custom:cuest-rooms-card
areas:
  - Wohnzimmer
  - area: Küche
    name: Kitchen
    temperature: sensor.thermostat_kueche_local_temperature
path: /home-control
```

### cuest-bard-card

A pixel bard on a tavern stage who plays your Music Assistant playlists. He
dozes by a candle when it is quiet, strums while music plays, and the cover of
the current song hangs on the wall as a gold-framed painting. Below the stage:
title, artist and playlist, a 12-segment song bar, previous / play-pause /
next, ten volume segments and a shelf of playlist scrolls that scrolls
sideways.

Tap a scroll to play it on the selected speaker. A sleeping speaker is woken
first (the Cuest action `cuest.bard_play`), and the card shows each step:
switched on, waiting for Music Assistant, starting the playlist (only the last
step when the speaker is already awake). When a speaker does not wake in time
the card turns coral and says so, with **Try again** and **Play on** the next
speaker. Tap the speaker chip to pick another speaker;
picking one while music plays moves the music there. The choice is remembered
per browser. Tap the title to open the player's more-info dialog. When a quest
is done, a "Quest done · title · +XP" banner shows for 8 seconds and the card
glows.

| Option | Default | Notes |
|---|---|---|
| `speakers` | required (or `entity`) | List of speakers: `player` (a Music Assistant `media_player.*`), optional `name`, optional `wake` (an entity id or a list of them to switch on first, for example a TV's SmartThings entity; the player itself is always switched on too). |
| `name` | area name or friendly name | Shown as "Bard · name". Each speaker shows its own `name`, else its friendly name. |
| `playlists` | `favorites` | `favorites` shows the playlists you marked as favourites in Music Assistant (up to 12, from `sensor.cuest_bard`). Or a list of `name` + `media_id` items. |
| `status_entity` | `sensor.cuest_bard` | The Cuest bard sensor that reports wake-and-play progress, favourites and the quest fanfare. |
| `entity` | none | Older config: one `media_player.*`, used as the only speaker. The player is woken itself; no extra wake entities. |
| `variant` | `full` | Older config, still accepted: `full` or `compact`. Both show the stage. |
| `sources` | none | Older config: up to 4 items `name`, `service` (`domain.service`), optional `data`. They show as extra scrolls after the playlists (without a wax seal) and call their service when tapped. |

```yaml
type: custom:cuest-bard-card
name: Wohnzimmer
speakers:
  - player: media_player.ds80qr_ma  # replace entity id: Music Assistant player for the soundbar
    name: Soundbar
  - player: media_player.wohnzimmer_3  # replace entity id
    name: Samsung TV
    wake: media_player.wohnzimmer_4  # replace entity id: SmartThings can switch the TV on
  - player: media_player.lg_webos_tv_qned82a6b  # replace entity id
    name: LG TV
playlists: favorites  # or a list of {name, media_id}
```

Setup in your house (once):

1. Music Assistant → Settings → Providers: enable **Chromecast**, so a
   Chromecast soundbar shows up as a Music Assistant player. Casting wakes it.
2. Router: give the soundbar a fixed IP address, so Music Assistant finds it
   again after it slept.
3. Soundbar and TVs: switch on network standby ("Always Ready", "Turn on with
   mobile"), so they can be woken over the network.
4. Mark the playlists you want on the shelf as favourites in Music Assistant.
   With none, the shelf says so.
5. Optional: the LG webOS TV integration lets the LG TV be woken; put its
   entity in `wake`.

The fanfare sound plays over the music only on speakers that are already
playing; turn it off in the Cuest integration options ("Play a fanfare when a
quest is done"). The banner shows either way.

Use it from an automation: `cuest.bard_play` wakes the speaker and plays, the
same way a tap on a scroll does. For music in the morning:

```yaml
alias: Morning music
triggers:
  - trigger: time
    at: "07:00:00"
actions:
  - action: cuest.bard_play
    data:
      player: media_player.ds80qr_ma  # replace entity id: Music Assistant player
      media_id: library://playlist/12  # replace: the playlist's Music Assistant URI
      media_name: Morgen
      wake: media_player.wohnzimmer_4  # optional: switch this on first
```

The action returns at once; `sensor.cuest_bard` shows how far it got.
`media_type` defaults to `playlist` (also `album`, `artist`, `track`,
`radio`), `timeout` to 40 seconds, and `transfer_from` moves the music from
another speaker instead.

### cuest-spell-tile

A tile that casts a spell: toggle a light, activate a scene, call a service or
open another page. Hold a tile for half a second to open its more-info dialog,
or what `hold_action` says.

| Option | Default | Notes |
|---|---|---|
| `variant` | `icon` | `icon` (square), `wide` (with state text) or `scene` (slim). |
| `entity` | none | Needed unless the tap action is `call-service` or `navigate`. |
| `name` | friendly name | Label. |
| `icon` | by entity | `bulb`, `tv`, `pc`, `shield`, `spark`, or an `mdi:` name. |
| `tone` | `gold` | `gold` or `green`. |
| `state_text` | the state | `wide` only: replaces the state text. |
| `tap_action` | toggle for light, switch, input_boolean and fan; activate for scene and script; press for button; otherwise more-info | `action`: `toggle`, `call-service`, `more-info`, `navigate` or `none`. With `navigate`: `navigation_path`, a path starting with `/` (for example `/config/automation/edit/<id>`). With `call-service`: `service` and optional `data`. A `tap_action` without `action` toggles a light, switch, input_boolean or fan tile; for any other tile, or with a `service`, `action` is required. |
| `hold_action` | more-info | `action`: `more-info`, `navigate` (with `navigation_path`) or `none`. |
| `spin` | none | `state` (text or list) and optional `entity` (default: the tile's). The icon turns slowly while that entity is in one of the states. `wide` and `scene` tiles need an `icon` for this. |
| `glow` | none | Same shape. The tile glows gold while matched. |

```yaml
type: custom:cuest-spell-tile
variant: icon
entity: light.alle_lichter_im_haus
name: All lights
icon: bulb
```

A washer that spins while washing and glows until the laundry is taken out
(for a bigger picture of the machine, see `cuest-laundry-card`):

```yaml
type: custom:cuest-spell-tile
variant: wide
entity: sensor.washer_status            # replace entity ids
icon: mdi:washing-machine
spin: { entity: sensor.washer_current_status, state: [running, rinsing, spinning] }
glow: { entity: binary_sensor.laundry_waiting, state: "on" }
```

### cuest-stamina-card

The weakest batteries as five-segment bars. Segments filled are
`ceil(percent / 20)`; at or below `threshold` the bar turns coral.

| Option | Default | Notes |
|---|---|---|
| `title` | `Stamina` | Heading. |
| `entities` | every battery sensor | A fixed list of entity ids instead. |
| `exclude` | none | Entity ids to ignore; `*` is a wildcard. |
| `limit` | `8` | 1 to 100. |
| `threshold` | `20` | 0 to 100. |

```yaml
type: custom:cuest-stamina-card
limit: 8
```

### cuest-laundry-card

A pixel washing machine that acts out its phase: weighing, washing, spinning,
drying, cooling down, paused, done (door open), error or off. Next to it are the
name, the phase in Home Assistant's own words (so it follows your language), a
line with the finish time and a 12-segment progress bar. Active phases light
the gold border; done turns the card green, error gives it a coral border. Tap
or press Enter or Space to open the more-info dialog of `entity`. The line and the bar
update every minute; times use Home Assistant's time zone. Motion stops when
the device asks for reduced motion; the picture stays.

| Option | Default | Notes |
|---|---|---|
| `entity` | required | The machine's status (for LG ThinQ, the "current status" sensor). |
| `name` | friendly name | Shown above the phase. |
| `finish` | none | A timestamp sensor with the end of the programme. Shows "done at 11:31 · 38 min left" while it is in the future. While paused the machine stops updating it, so the card shows the time left when it paused ("paused · 1 h 10 min left") and does not count down. A delayed start (`reserved`) reads "starts later · done at 14:00". |
| `total` | none | A sensor with the programme length, in its unit (`s`, `min`, `h` or `d`; no unit means minutes). With `finish` it fills the bar: `round(12 × (1 − minutes left / total))` segments, in active phases and paused. |
| `phases` | LG ThinQ states | A map of state to phase for other machines or extra states. Phases: `weigh`, `wash`, `spin`, `dry`, `cool`, `pause`, `done`, `error`, `off`. |
| `waiting` | none | An entity that is `on` while the laundry waits to be emptied, for example the template sensor "laundry waiting" from the laundry blueprint's quest. While it is on, the card glows gold, reads "waiting to be emptied" when it has no other line, and shows an **Emptied** button. |
| `quest_key` | `laundry:<entity>:*` | The Cuest quest the Emptied button completes (`cuest.complete_quest` with this `dedupe_key`; `*` at the end matches any quest starting with it). The default matches the quest the laundry reminder blueprint opens when its done sensor is the same entity as `entity`; otherwise set `quest_key`. If the call fails (for example the quest is already done), a short note says so. Cuest credits whoever taps it. |

Without `phases`: `detecting` weighs; `running`, `rinsing`,
`steam_softening` and `refreshing` wash; `spinning` spins; `drying` dries;
`cool_down` cools; `pause`, `rinse_hold` and `reserved` pause; `end` is done;
`error` is an error; anything else (`initial` or standby, `power_off`, `sleep`,
unknown, unavailable) is off. Weighing without a finish time reads "working out the
time", done reads "finished 11:31" (when the machine reached `end`), error
reads "needs a look", off has no line. The "finished" time is when the status
entity last changed, so after a Home Assistant restart it shows the time of the
restart.

The Emptied button sits next to the machine; on a narrow card (300 px or less)
the machine, the text and the button stack. Tapping the button does not open
the more-info dialog. After the quest is done the waiting sensor turns off and
the glow and button go away.

```yaml
type: custom:cuest-laundry-card
entity: sensor.keller_waschmaschine_aktueller_status
name: Waschmaschine
finish: sensor.keller_waschmaschine_verbleibende_zeit
total: sensor.keller_waschmaschine_gesamtdauer
waiting: binary_sensor.wasche_wartet
```

Another machine with its own state names:

```yaml
type: custom:cuest-laundry-card
entity: sensor.dryer_job_state  # replace entity id
phases:
  tumbling: dry
  finished: done
```

## 4. Dashboards

Four ready dashboards. They are drop-in replacements for your current
dashboards **Cuest Home** (`/system-ok`, views `ok` and `desktop`), **Quest
board** (`/system-faults`, view `faults`) and **Spells** (`/home-control`, view
`control`). To paste one: open the dashboard, pencil, three dots, **Raw
configuration editor**, replace everything, Save. Cuest Home has two views
(phone and desktop), shown as two blocks: paste the Overview block, then add
the desktop view as a second entry under its `views:`.

The views keep the tab icons of the interim build. The old markdown header
banner of each view is not repeated: the Cuest cards carry their own headings
(masonry views have no header area).

Entity ids come from your Home Assistant. A line ending with
`# replace entity id` is a guess or something that does not exist right now
(for example the Music Assistant players are unavailable at the moment).

### Overview (phone)

View `ok`, one column.

```yaml
title: Cuest Home
views:
  - title: Home
    path: ok
    icon: mdi:home-heart
    type: masonry
    background: "#14172A"
    cards:
      - type: custom:cuest-arcane-header
        outside: sensor.cuest_outside_temperature
        inside: sensor.climate_sensor_temperature
      - type: custom:cuest-orb-card
        orbs:
          - preset: online
          - preset: health
          - preset: lights
      - type: custom:cuest-hero-card
      - type: custom:cuest-quest-board
        variant: compact
        more_path: /system-faults
      - type: custom:cuest-trail-card
        entity: sensor.climate_sensor_temperature
        entity2: sensor.cuest_outside_temperature
        name: Wohnzimmer
        name2: outside
      - type: custom:cuest-rooms-card
        areas:
          - Wohnzimmer
          - Küche
          - Schlafzimmer
          - Büro
        path: /home-control
      - type: custom:cuest-bard-card
        speakers:
          - player: media_player.ds80qr_ma  # replace entity id
            name: Soundbar
```

### Quest board

Dashboard at `/system-faults`, view `faults`.

```yaml
title: Quest board
views:
  - title: Quests
    path: faults
    icon: mdi:script-text-outline
    type: masonry
    background: "#14172A"
    cards:
      - type: custom:cuest-arcane-header
        variant: title
        title: Quest board
        link:
          name: Home
          path: /system-ok/ok
      - type: custom:cuest-quest-board
        variant: full
        show_summary: true
      - type: custom:cuest-allies-card
        ignore:
          - ibeacon
```

Want the weakest batteries too? Add `- type: custom:cuest-stamina-card` at the
end (the mockup leaves it out; the battery quests are on the board already).

### Home control

Dashboard at `/home-control`, view `control`: the page title, four spell
tiles, the bard, one block per room, and scenes. Headings are
`cuest-arcane-header` cards with `variant: section`, so they look the same on
every Home Assistant theme.

```yaml
title: Spells
views:
  - title: Spells
    path: control
    icon: mdi:wizard-hat
    type: masonry
    background: "#14172A"
    cards:
      - type: custom:cuest-arcane-header
        variant: title
        title: Spells
      - type: grid
        columns: 4
        square: false
        cards:
          - type: custom:cuest-spell-tile
            variant: icon
            entity: light.alle_lichter_im_haus
            name: All lights
            icon: bulb
          - type: custom:cuest-spell-tile
            variant: icon
            entity: scene.tv_beleuchtung  # replace entity id
            name: TV light
            icon: tv
          - type: custom:cuest-spell-tile
            variant: icon
            entity: button.wake_on_lan_18_31_bf_cf_d9_8b  # replace entity id
            name: Wake PC
            icon: pc
          - type: custom:cuest-spell-tile
            variant: icon
            entity: switch.adguard_home_schutz  # replace entity id
            name: Shield
            icon: shield
            tone: green
      - type: custom:cuest-bard-card
        name: Wohnzimmer
        speakers:
          - player: media_player.ds80qr_ma  # replace entity id
            name: Soundbar
          - player: media_player.wohnzimmer_3  # replace entity id
            name: Samsung TV
            wake: media_player.wohnzimmer_4  # replace entity id
        sources:
          - name: Radio
            service: script.turn_on  # replace entity id
            data:
              entity_id: script.radio  # replace entity id
          - name: Playlists
            service: script.turn_on  # replace entity id
            data:
              entity_id: script.playlists  # replace entity id
          - name: Friendflix
            service: script.turn_on  # replace entity id
            data:
              entity_id: script.friendflix  # replace entity id
      - type: custom:cuest-arcane-header
        variant: section
        title: Wohnzimmer
      - type: grid
        columns: 2
        square: false
        cards:
          - type: custom:cuest-spell-tile
            variant: wide
            entity: light.wohnzimmer
            name: Ceiling
          - type: custom:cuest-spell-tile
            variant: wide
            entity: light.wohnzimmer_spots
            name: Spots
          - type: custom:cuest-spell-tile
            variant: wide
            entity: light.lampe_wohnzimmer
            name: Lamp
          - type: custom:cuest-spell-tile
            variant: wide
            entity: vacuum.monsga_ms1_max
            name: Robot vacuum
            tap_action:
              action: call-service
              service: vacuum.start
              data:
                entity_id: vacuum.monsga_ms1_max
      - type: custom:cuest-rune-gauge
        entity: climate.0x54ef4410009a9a50
        name: Wohnzimmer
      - type: custom:cuest-arcane-header
        variant: section
        title: Schlafzimmer
      - type: grid
        columns: 2
        square: false
        cards:
          - type: custom:cuest-spell-tile
            variant: wide
            entity: light.schlafzimmer_lichter
            name: Lights
      - type: custom:cuest-arcane-header
        variant: section
        title: Küche
      - type: custom:cuest-rune-gauge
        entity: climate.0x54ef441000a5b789
        name: Küche
      - type: custom:cuest-arcane-header
        variant: section
        title: Büro
      - type: grid
        columns: 2
        square: false
        cards:
          - type: custom:cuest-spell-tile
            variant: wide
            entity: light.buero  # replace entity id
            name: Lights
      - type: custom:cuest-rune-gauge
        entity: climate.thermostat_buero
        name: Büro
      - type: custom:cuest-arcane-header
        variant: section
        title: Bad
      - type: grid
        columns: 2
        square: false
        cards:
          - type: custom:cuest-spell-tile
            variant: wide
            entity: light.bad  # replace entity id
            name: Lights
      - type: custom:cuest-arcane-header
        variant: section
        title: Vorhaus
      - type: grid
        columns: 2
        square: false
        cards:
          - type: custom:cuest-spell-tile
            variant: wide
            entity: light.vorhaus  # replace entity id
            name: Lights
      - type: custom:cuest-arcane-header
        variant: section
        title: Scenes
      - type: grid
        columns: 3
        square: false
        cards:
          - type: custom:cuest-spell-tile
            variant: scene
            entity: scene.cozy_evening  # replace entity id
            name: Cozy evening
          - type: custom:cuest-spell-tile
            variant: scene
            entity: scene.tv_beleuchtung  # replace entity id
            name: Movie night
          - type: custom:cuest-spell-tile
            variant: scene
            entity: scene.power_sprint  # replace entity id
            name: Power sprint
```

### Desktop overview

View `desktop` of Cuest Home: a sections view with three columns. The wide
header sits in its own first section that spans all three columns
(`column_span: 3`, Home Assistant 2024.9 or newer), so it runs the full width of
the view; the other cards follow in three column sections below it. On a narrow
screen the sections stack. Add it as a second entry under `views:` of the
Overview, or paste it alone while testing.

```yaml
title: Cuest Home
views:
  - title: Desktop
    path: desktop
    icon: mdi:monitor-dashboard
    type: sections
    max_columns: 3
    dense_section_placement: true
    background: "#14172A"
    sections:
      - type: grid
        column_span: 3
        cards:
          - type: custom:cuest-arcane-header
            variant: wide
            outside: sensor.cuest_outside_temperature
            orbs:
              - preset: online
              - preset: health
              - preset: lights
            grid_options:
              columns: full
      - type: grid
        cards:
          - type: custom:cuest-hero-card
          - type: custom:cuest-rooms-card
            heading: inside
            areas:
              - Wohnzimmer
              - Küche
              - Schlafzimmer
              - Büro
            path: /home-control
      - type: grid
        cards:
          - type: custom:cuest-trail-card
            entity: sensor.climate_sensor_temperature
            entity2: sensor.cuest_outside_temperature
            name: Wohnzimmer
            name2: outside
          - type: custom:cuest-rune-gauge
            entity: climate.0x54ef441000a5b789
            rune: fire
            controls: false
          - type: custom:cuest-rune-gauge
            entity: sensor.climate_sensor_humidity  # replace entity id
            rune: water
            controls: false
      - type: grid
        cards:
          - type: custom:cuest-quest-board
            variant: compact
            title: Quest board
            more_path: /system-faults
          - type: custom:cuest-bard-card
            speakers:
              - player: media_player.ds80qr_ma  # replace entity id
                name: Soundbar
```

### Swap from the built-in cards

If you are using the interim dashboards built from Home Assistant's own
cards, change each card's `type:` (card, three dots, **Edit in YAML**) and
drop options the new card does not know:

| Place | Built-in card now | Cuest card |
|---|---|---|
| Header line (time, mood, temperatures) | `markdown` | `custom:cuest-arcane-header` |
| Mana / Health / Glow | three `gauge` cards on `sensor.cuest_mana`, `sensor.cuest_small_quests`, `sensor.cuest_glow` | one `custom:cuest-orb-card` with three `orbs` items: `- preset: online`, `- preset: health`, `- preset: lights` |
| Warmth trail | `history-graph` | `custom:cuest-trail-card` |
| Fire rune / Water rune | `gauge` (desktop) and `thermostat` (spells) | `custom:cuest-rune-gauge` |
| Quests, quest teaser | `markdown` with `ha-alert` lines | `custom:cuest-quest-board` |
| Resting allies | `markdown` with bars | `custom:cuest-allies-card` |
| Low batteries | `entities` or markdown | `custom:cuest-stamina-card` |
| Washing machine | `tile` on its status sensor | `custom:cuest-laundry-card` |
| Hero | tiles of the Cuest entities | `custom:cuest-hero-card` |
| Rooms | `area` cards | `custom:cuest-rooms-card` |
| Bard | `media-control` | `custom:cuest-bard-card` |
| Quick spells and lights | `tile` | `custom:cuest-spell-tile` |
| Scenes | `tile` on scenes | `custom:cuest-spell-tile` with `variant: scene` |

The helper sensors `sensor.cuest_mana`, `sensor.cuest_small_quests` and
`sensor.cuest_glow` are no longer needed once the orb card is in place: the
orbs work them out from your entities. You can delete the helpers later.

## 5. Notes

- Area names are matched by name or by id, ignoring case and umlauts (`ä` is
  `ae`, `ö` is `oe`, `ü` is `ue`, `ß` is `ss`; other accents are dropped), so
  `Büro` and `buero` both work, whichever way the area is spelled in Home
  Assistant. For example, `- Büro` in a rooms card finds an area named `Buero`
  (id `buero`), and `- Küche` finds `Küche`, `Kueche` or an id of `kuche`.
- Light groups never count twice: a group helper, a Zigbee2MQTT group and a Hue
  group are skipped by Glow, the header windows and the rooms' lit counts.
- Adding a quest from the quest board needs a Home Assistant admin. Other
  users see the quests but no buttons.
- The cards do not poll, except that the trail card refreshes its history at
  most every 5 minutes. They redraw when the part of Home Assistant
  they show changes; the header clock ticks once a minute.
- Motion (waves, spinning rings, sparks, twinkling stars) stops when the
  device asks for reduced motion.
