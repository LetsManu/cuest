# Bard stage: music card with wake-and-play

Date: 2026-12-10. Status: draft for owner approval.
Mockup: `docs/superpowers/specs/2026-12-10-bard-stage-mockup.html` (direction A, "Tavern stage", is the chosen one; direction B is kept only for the record).

## Why

The owner wants music on Cuest Home to be one tap: pick a playlist, and it plays
from Music Assistant on the soundbar or a TV. Today the Bard card is a plain
media-player card on the Samsung TV entity, which is usually off, so it shows
"The bard is resting" and does nothing useful. The owner also wants it to look
as good as the new laundry card: a pixel sprite that acts out what is going on.

The hard part is that every speaker sleeps when unused and then drops off the
network, so Music Assistant cannot see it. The owner chose: **when you tap a
playlist and the speaker sleeps, wake it, then play.**

## Goals

- One tap on a playlist scroll starts it on the chosen speaker, waking the
  speaker first when needed.
- The card shows each step of waking ("eingeschaltet", "wartet auf Music
  Assistant", "startet …") and says plainly when a speaker did not wake, with
  "Nochmal" and "play on another speaker".
- While music plays: cover art, title, artist, playlist, a 12-segment song bar
  with times, previous / play-pause / next, volume, speaker switcher.
- A short fanfare plays over the music when a Cuest quest is done, and the card
  shows a "Quest erledigt · title · +XP" banner and glows.
- The same wake-and-play works from automations (for example, morning music),
  not only from the card.

## Non-goals

- Browsing the whole library, search, queue editing. Music Assistant's own UI
  does that; the card offers favourite playlists only.
- Grouping speakers / multi-room sync.
- Translating all Cuest cards to German. That is its own job right after this
  one. This card's strings go in the copy table like every other card so the
  translation picks them up; the mockup shows German to make that intent clear.
- Fixing the owner's network (fixed IP for the soundbar, network standby).
  Those are setup steps in the rollout notes, not code.

## Anti-goals

- A fanfare that wakes a sleeping speaker or blasts into a silent house. The
  fanfare only plays when that speaker is already playing.
- Buttons that silently do nothing. Every tap either visibly progresses or ends
  in a stated failure.
- A busy control panel. The scene is the star; controls stay one row.

## Approaches considered

1. **Card does everything** (turn on, wait, play from the browser). Quick, but
   closing the app mid-wake loses the play, and automations cannot use it.
2. **A Cuest action in Home Assistant** that wakes, waits and plays. Reliable,
   reusable by the fanfare and automations. Most work.
3. **An editable HA script** the card runs. Middle ground, but every house must
   set up the script.

**Chosen: a combination of 1 and 2.** The wake-and-play logic is a Cuest action
in the integration (2). The card calls it, follows its progress live and handles
instant controls (pause, next, volume, seek) itself by calling `media_player`
services directly (1).

Visual direction: **A, Tavern stage** (owner's pick over B, compact).

## What gets built

### 1. Integration: `cuest.bard_play` action and `sensor.cuest_bard`

`cuest.bard_play` data:

| Field | Required | Meaning |
|---|---|---|
| `player` | yes | The Music Assistant `media_player` to play on. |
| `media_id` | yes | What to play (playlist URI or name, as `music_assistant.play_media` takes it). |
| `media_type` | no, default `playlist` | Passed through. |
| `wake` | no | Entities to turn on first (for example the Samsung TV's SmartThings entity). The player itself is always turned on too, after them. |
| `timeout` | no, default 40 s | How long to wait for the player to become available. |

Steps: if the player is `unavailable` or `off`, call `turn_on` on the `wake`
entities (ignore ones that do not support it), then wait until the player is
available (not `unavailable`, not `unknown`) or the timeout passes, then call
`music_assistant.play_media`. A second call while one is running for the same
player replaces it (the newest tap wins).

`sensor.cuest_bard` reports progress so the card (any user, not only admins)
can follow it from normal state updates:

- state: `idle`, `waking`, `waiting`, `starting`, `playing`, `failed`
- attributes: `player`, `media_id`, `media_type`, `media_name`, `woke` (true
  once the run called `turn_on`), `step_started` (timestamp),
  `error` (`timeout`, `play_failed`, or null), and for the fanfare:
  `fanfare_at` (timestamp), `fanfare_title`, `fanfare_xp`.

`playing` is set once `play_media` returned; it goes back to `idle` after 60 s
or on the next call. `failed` stays until the next call.

### 2. Fanfare

A bundled short chiptune fanfare (2–3 s, a few kB, made for Cuest, no
third-party audio) served by the integration. When Cuest reports a quest done
(the existing `cuest_quest_done` event) and the fanfare player is **currently
playing**, the integration calls `music_assistant.play_announcement` with the
fanfare URL on that player (Music Assistant dips the music and restores it),
and sets the `fanfare_*` attributes. Not playing: no sound, attributes still
set, so the card still shows the banner.

Which player and on/off: integration options ("Fanfare speaker", default the
last player `bard_play` used; "Play a fanfare when a quest is done", default
on).

### 3. Card: `cuest-bard-card` becomes the stage

Layout, top to bottom (see mockup A):

1. **Fanfare banner** (only within 8 s of `fanfare_at`): "Quest erledigt · title" + "+N XP"; card glows gold meanwhile.
2. **Scene**, full card width, 64×30 art units, pixel-true like the laundry
   sprite (whole art pixels, `steps()` animations, no rotate or filters):
   tavern plank wall, window with the moon, red rug, candle on a stool (lit
   when playing, low when not), a gold-framed **painting on the wall that shows
   the current cover art** (`entity_picture` of the player, drawn with
   `image-rendering: pixelated`; an empty dark frame when there is none), and
   the **outlined pixel bard** with lute. Bard poses:
   - `sleep`: eyes shut, lute lowered, "z" drifting up (nothing playing).
   - `wake`: eyes open, one note (waking / waiting / starting).
   - `play`: strumming hand alternates in two frames, three notes rise.
   - `fanfare`: four notes in more colours.
   - `failed`: as `sleep` (card border turns coral).
   Reduced motion: every animation stops; the pose stays.
3. **Text block**: playing → title (bold), artist, "aus „playlist“", speaker
   chip. Idle → "Bard · area", "Der Barde döst", "Wähle eine Schriftrolle.",
   speaker chip. Waking → state line plus the three steps with ✓ / ◆ / ◇.
   Failed → "Die Soundbar schläft tief", "Nach 40 Sekunden nicht erreichbar.
   Netzwerk-Standby an?", buttons "Nochmal" and "Auf <next speaker> spielen".
4. **Song bar** (playing): 12 segments from `media_position` /
   `media_duration`, with elapsed and total times; during waking the bar shows
   the step count and blinks.
5. **Controls** (playing): previous, play/pause (large gold), next, volume as
   10 segments (tap a segment to set it).
6. **Scroll shelf**: favourite playlists as parchment scrolls with rollers and a
   wax seal, scrolling sideways when more than fit; the playing one has a gold
   outline. Tap → `cuest.bard_play` on the selected speaker.

**Speaker chip**: one chip with a dot (green awake, grey asleep) and the name;
tapping opens a small list of the configured speakers. Choosing another while
music plays moves the queue there (`music_assistant.transfer_queue`, waking the
target through `bard_play`'s wake logic when it sleeps). Choosing one while idle
only selects it for the next scroll. The selected speaker is remembered per
browser.

**Playlists**: by default the card asks Music Assistant for favourite
playlists (`music_assistant.get_library`, favourites, playlists, up to 12) once
per load, using the HA response-returning service call. A `playlists:` option
can list them by hand instead (name + media_id). Shown in library order.

Config (new keys; old `entity`, `name`, `variant`, `sources` keep working):

```yaml
type: custom:cuest-bard-card
name: Wohnzimmer
speakers:
  - player: media_player.ds80qr_ma     # Music Assistant player for the soundbar
    name: Soundbar
  - player: media_player.wohnzimmer_3
    name: Samsung TV
    wake: media_player.wohnzimmer_4      # SmartThings can switch the TV on
  - player: media_player.lg_webos_tv_qned82a6b
    name: LG TV
playlists: favorites                     # or a list of {name, media_id}
```

With only `entity` (the old config) the card behaves as today plus the new look,
with that one entity as its only speaker and no wake.

### 4. Copy

All strings in `copy.ts` under `bard*` keys, English first like every card;
the German translation job fills `de`. The mockup's German wording is the
intended German text.

## Constraints

- Lit + Vitest + esbuild, bundle rebuilt and committed (CI diffs it).
- Integration code in `custom_components/cuest/`, tests in `bridge-tests/`.
- Pixel rules as the laundry card: art drawn on whole pixels, outline drawn as
  its own pixels, `steps()` only, ≤ 400 SVG elements per scene.
- Touch targets ≥ 44 px; the card works from 300 px wide (scene keeps its
  aspect, the shelf scrolls).
- No remote images except the player's own `entity_picture` (served by HA).
- The fanfare audio is created for this project; no sampled third-party audio.

## Owner setup (rollout, not code)

1. Music Assistant → Settings → Providers: enable **Chromecast**, so the LG
   S80Q soundbar appears as a Music Assistant player. Casting wakes it.
2. Router: give the soundbar a fixed address (the LG soundbar integration
   keeps failing on 192.168.1.9).
3. Soundbar, Samsung TV, LG TV: switch on network standby ("Always Ready" /
   "Mit Mobilgerät einschalten").
4. Optional: add the LG webOS TV integration so the LG TV can be woken.

## Left to the builder

- Exact pixel art (the mockup's sprite and scene are the reference, not a
  pixel-exact spec), frame timings, note colours.
- How the card caches the playlist list and the speaker choice.
- The fanfare tune itself (short, bright, unmistakably "quest done").
- Test structure.

## Decisions after the builder check (my calls, owner can override)

1. **One status sensor.** `sensor.cuest_bard`, one per Cuest config entry
   (unique id `<entry_id>_bard`), like the open-quests sensor. Card option
   `status_entity`, default `sensor.cuest_bard`.
2. **Latest run wins, house-wide.** A new `bard_play` call on any player
   cancels a running one; the sensor shows only the latest run. A card shows
   the progress only when the sensor's `player` is that card's selected
   speaker; otherwise it ignores it.
3. **Fanfare data** comes from the existing `cuest_quest_done` event, which
   carries `title`, `xp` (the XP actually gained) and the player. Every
   player's completion counts. Two completions within 8 s: the banner shows
   the latest; at most one fanfare sound per 5 s.
4. **Fanfare audio.** A short WAV (mono, 22 kHz, under 100 kB) generated by a
   committed Python script (`tools/make_fanfare.py`, plain square-wave
   synthesis) and committed next to it in the integration's `frontend/`
   folder. Served unauthenticated at `/cuest/fanfare.wav` like the card
   bundle. URL base from Home Assistant's internal URL (`get_url`, internal
   preferred); no URL configured: log a warning once, skip the sound, still
   set the banner attributes.
5. **Which speakers get the fanfare.** Every Music Assistant player whose state
   is `playing` at that moment, whoever started the music (Cuest or the
   Music Assistant app). Never a paused, idle, off or unavailable one, so the
   fanfare never wakes anything. Integration option "Play a fanfare when a
   quest is done", default on. No separate fanfare-speaker option.
6. **Waiting.** Woken means the player's state is one of `idle`, `on`,
   `playing`, `paused`, `buffering`. `timeout` covers the whole run (wake +
   wait). `turn_on` errors are logged and ignored; waiting continues. The
   failure text uses the real timeout value. The action **returns at once** and
   runs in the background; progress lives in the sensor (`waking` while
   `turn_on` calls run, `waiting` until woken, `starting` while `play_media`
   runs).
7. **Errors.** A `play_media` exception sets `failed` / `play_failed` and is
   logged. The action itself never raises after it started (it already
   returned); bad input (unknown player) raises immediately.
8. **Names.** `bard_play` takes an optional `media_name`; the card passes the
   scroll's name. The card marks a scroll as playing when the sensor's
   `media_id` matches it (same speaker); otherwise by the player's
   `media_playlist` attribute matching the scroll name.
9. **Playlists come from the integration, not the card.** Non-admin users
   cannot look up Music Assistant's config entry, so the integration loads
   favourite playlists (`music_assistant.get_library`, favourite, playlist,
   up to 12) at start and every 30 min, and puts them on the sensor as
   `playlists: [{name, media_id}]`. Empty or Music Assistant missing: the shelf
   shows one parchment note, "Markiere Playlists in Music Assistant als
   Favorit". Scrolls show names only, no images.
10. **Moving music to another speaker.** `bard_play` gets an optional
    `transfer_from`: wake the target as usual, then
    `music_assistant.transfer_queue` from that player instead of
    `play_media` (`media_id` not needed then). Wake entities are per speaker in
    the card config and passed in `wake`.
11. **Old `sources`.** Rendered as extra scrolls after the playlists (no wax
    seal), calling their service as today.
