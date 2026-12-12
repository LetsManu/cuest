# Door devices: bell, intercom, front-door lock

Date: 2026-12-12. Status: approved by the owner in chat ("go with the esp32",
"now prepare the automations").

## Why
The owner ordered a Nuki Smart Lock Go (with an ABUS cylinder that has the
emergency function), a Nuki Opener for the CAME AGATA C intercom, an Aqara
vibration sensor for the old wired flat-door bell, and an ESP32-S3 running
Nuki Hub as the Bluetooth bridge for the Opener. The automations should be
ready before the devices arrive, so they only need to be switched on.

## How the devices reach Home Assistant (owner-approved)
- Smart Lock Go: Nuki's built-in MQTT over Wi-Fi (and Nuki Hub hybrid mode) to
  Mosquitto; HA auto-discovers a `lock` entity.
- Opener: Nuki Hub on the ESP32 (Bluetooth to the Opener, MQTT to HA). Its
  entities are discovered over MQTT; exact names are only known after pairing,
  so the blueprints accept the plausible entity types (see below).
- Bell: Aqara DJT11LM vibration sensor stuck on the old gong, paired in
  Zigbee2MQTT. The existing front-door contact `binary_sensor.eingang_contact`
  filters out door slams.

## Approaches
1. **Three new Cuest blueprints + a chime sound (chosen).** Same style, tests
   and docs as the existing blueprints; instances are created once entities
   exist.
2. Plain automations written straight into HA: faster, but untested, not
   reusable, and the entity names are unknown today.
3. A new Cuest integration feature (doorbell service/entities): more code than
   the need; blueprints already cover notifications and speakers.

## Blueprints
### `doorbell_vibration.yaml` – "Cuest - doorbell (vibration sensor)"
- Trigger: the vibration sensor turns on.
- Door-slam filter: no ring if any chosen door contact changed within
  `ignore_seconds` (default 10) before the vibration, or changes within
  `ignore_seconds` after it (the run waits that long, then rings).
- One ring per `cooldown` (default 30 s): mode single + a cooldown wait at the
  end; extra triggers are dropped silently.
- Ring: phone notification (title/message inputs, German defaults allowed via
  inputs; English defaults in the file), a chime on chosen speakers that are
  currently on (state not off/standby/unavailable/unknown) via Music
  Assistant `play_announcement` with the chime URL input, skipped during quiet
  hours (phones still notified), and a `logbook.log` entry.
- When everyone (chosen persons) is away: phones get the away wording
  (e.g. "Es hat geklingelt, niemand zuhause"); speakers stay silent.

### `intercom_ring.yaml` – "Cuest - intercom ring"
- Ring input accepts a `binary_sensor` (rings on `on`), an `event` entity
  (rings on each new event) or a `sensor` (rings on each state change to a
  value other than unknown/unavailable).
- Ring: phone notification with an "Open" button (label input), chime on
  speakers as above (own chime URL input), logbook entry.
- Open button: valid for `open_window` minutes after the ring (default 3);
  calls `lock.open` when the opener input is a lock, `button.press` when it is
  a button; confirms with a short notification. A tap after the window does
  nothing but a "too late" note. No opener input means no button.
- Action id per ring entity (like the laundry blueprint).

### `front_door_lock.yaml` – "Cuest - front door lock"
- Night check at `night_time` (default 23:00): lock not `locked` → phone
  notification with a "Lock" button.
- Everyone away for `away_delay` (default 10 min) and lock not `locked` →
  same notification.
- Lock `jammed` → alert (no button).
- Optional door contact: when the door is open, the message says so and offers
  no button (locking an open door is pointless).
- Lock button calls `lock.lock` and confirms. Never locks by itself.

### Chime sound
`tools/make_doorbell.py` writes `custom_components/cuest/frontend/doorbell.wav`
(soft two-tone "ding-dong", about 1.5 s, same format as `fanfare.wav`), served
at `/cuest/doorbell.wav` like the fanfare. Blueprints take a full chime URL
input (Music Assistant needs an absolute URL); the instances get the owner's
internal URL.

## Non-goals
- Auto-locking or auto-opening (ring-to-open stays a Nuki app feature).
- Counting rings while away (no helper storage in blueprints).
- Dashboard cards; tiles are added once entities exist.

## Left to the builder
Exact input names, wording of English defaults, test layout (follow
`bridge-tests/test_bp_home.py` and `blueprint_harness.EXAMPLES`), docs in
`docs/automations.md`.
