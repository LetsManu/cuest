# Laundry card: a pixel washing machine that acts out its phase

Approved by the owner on 2026-12-10 ("approved, build it"). Mockup: `docs/superpowers/specs/2026-12-10-laundry-card-mockup.html`.

## Why

The Laundry section of Cuest Home shows the washer-dryer as a spell tile whose icon spins in every active state. The owner finds the spin bad: it does not say what the machine is doing. They want weighing, washing and drying to look different, and picked the bigger card (option B) over a same-size icon.

## Goals

- A new card, `custom:cuest-laundry-card`, showing a pixel-art washing machine (village style) that acts out the current phase, next to the name, the phase, the finish time and a progress bar.
- Works out of the box with the owner's LG ThinQ washer-dryer states; other machines can remap states.
- Replaces the spell tile in the Laundry section of Cuest Home after merge.

## Non-goals

- No controls (start/stop). Tap opens HA's more-info for the phase entity, as the tile does today.
- No sounds, notifications or quests (laundry quests already exist elsewhere).
- No change to `cuest-spell-tile`; its `spin` option stays for other uses.

## Anti-goals

- Smooth, blurry or rotated pixel art. Every moving piece moves in whole pixels (integer positions, `steps()` timing). No CSS `rotate` on sprites, no filters.
- Motion that runs under reduced motion: with `prefers-reduced-motion: reduce` the card shows the same picture standing still.

## Phases and looks (as in the mockup)

| Phase key | Default LG states | Look |
|---|---|---|
| `weigh` | `detecting` | Drum contents rock gently back and forth; a small scale glyph above the machine; display fills bar by bar. |
| `wash` | `running`, `rinsing`, `steam_softening`, `refreshing` | Water in the window with a moving wave line, laundry tumbling, bubbles rising. |
| `spin` | `spinning` | Laundry pressed to the drum wall, turning fast; machine shakes by one pixel; motion lines at both sides. |
| `dry` | `drying` | No water, warm orange tint, laundry tumbling slowly, heat pixels rising above. |
| `cool` | `cool_down` | Blue tint, slow tumble, frost sparkles above. |
| `pause` | `pause`, `rinse_hold`, `reserved` | Everything still; display shows a blinking pause sign. |
| `done` | `end` | Door open to the left, laundry resting at the bottom, sparkles; card turns the well-done green. |
| `error` | `error` | Everything still; display blinks red; card border red. |
| `off` | `initial` (standby), `power_off`, `sleep`, anything else, unknown, unavailable | Machine dimmed and still. |

Active phases (`weigh`, `wash`, `spin`, `dry`, `cool`) give the card the gold border, like a lit tile.

## Card content

- Machine sprite at 102 px (exactly 3 px per art pixel), left.
- Name (config `name`, else the entity's friendly name).
- Phase name: HA's own translated state of the phase entity (`hass.formatEntityState`), so it follows HA's language; raw state as fallback. Coloured per phase.
- Meta line, English like the other Arcane cards, times in HA's time zone and locale:
  - active with a finish time: `done at 11:31 · 38 min left` (`2 h 40 min left` over an hour);
  - `weigh` without a finish time yet: `working out the time`;
  - `done`: `finished 11:31` (from when the phase entity entered `end`);
  - `pause`: `paused · 1 h 10 min left` when known;
  - `off`/`error`: no meta line (error: `needs a look`).
- Progress bar: 12 pixel segments, filled `1 − remaining / total`, shown only in active phases and `pause` when both `finish` and `total` are known and valid.
- The meta line and the bar update at least once a minute without a state change.

## Config

```yaml
type: custom:cuest-laundry-card
entity: sensor.keller_waschmaschine_aktueller_status   # required: the phase state
name: Waschmaschine                                     # optional
finish: sensor.keller_waschmaschine_verbleibende_zeit   # optional: timestamp of the end
total: sensor.keller_waschmaschine_gesamtdauer          # optional: programme length in minutes
phases:                                                 # optional: extra or changed state → phase key
  my_state: wash
```

Unknown phase keys in `phases` are config errors, like other Arcane cards' validation. The card follows the existing Arcane conventions: `ArcaneCard` base, `registerCard`, `getStubConfig` with a fitting entity, friendly missing-entity panel, card-picker name `Cuest laundry`.

## Approaches considered

- **New card (picked).** Keeps the spell tile simple; reusable for a dryer or dishwasher; room for text and progress.
- An option on `cuest-spell-tile`: smaller change, but crowds a general tile with machine logic and its 80 px height is too small for the sprite.
- Same-size animated icon (option A): rejected by the owner in favour of B.

## Left to the builder

- Exact sprite geometry and colours (follow the mockup and `pixel.ts` helpers; integer units).
- Tumble path positions and timings, as long as they are whole-pixel and calm enough for a wall tablet.
- Whether the sprite is a Lit `svg` template or a string through `unsafeSVG`.

## Rollout

After merge: the owner updates Cuest in the Marketplace; then the Laundry section's spell tile on `system-ok` is replaced by the new card with the owner's entities.

## Amendment: waiting glow and Emptied button

Asked by the owner after rollout: the old spell tile glowed while the laundry
waited to be emptied, and Zigbee does not reach the Keller, so emptying needs a
tap somewhere.

- `waiting` (entity, optional): while it is `on` the card glows gold (the
  Arcane `glow` keyframes, stopped by reduced motion) and shows an **Emptied**
  button; with no other meta line it reads "waiting to be emptied".
- `quest_key` (optional, default `laundry:<entity>:*`): the button calls
  `cuest.complete_quest` with this `dedupe_key`. Cuest credits the signed-in
  user. The quest completing turns the owner's "Wäsche wartet" template off.
  A failed call shows a short status note under the button until the next tap.
- The card's tap target (sprite and text, role=button) and the button are
  siblings, so the button never opens more-info.
- At 300 px or narrower the card stacks machine, text and button.

Approaches considered: a door sensor or NFC tag in the Keller (hardware, still
an option through the laundry blueprint's door/stop inputs; the owner picked a
Wi-Fi door sensor for later) versus a button on the card (no hardware). Both
can coexist; this amendment is the card button.
