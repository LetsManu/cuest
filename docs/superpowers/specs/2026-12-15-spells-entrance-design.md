# Spells page rework and entrance tiles — short design

## Intent

The owner now has a Nuki Smart Lock Go on the flat door (`lock.entrance`), a
Nuki Opener on the building intercom (`lock.opener`) and a vibration doorbell.
They want door controls on their dashboards and the "Spells" dashboard
(home-control) reworked: everything in German, no duplicates, nothing broken,
plus an entrance section.

## Goals

- An **Eingang** section on Spells and on Cuest Home (system-ok):
  - **Haustür** tile on the lock: shows Abgesperrt / Aufgesperrt (and the
    in-between states). A tap locks an unlocked door. Unlocking needs a
    1-second hold; a short tap on a locked door only shows the hint.
  - **Haustor** tile on the Opener: opens the building door only after a
    1-second hold. A short tap shows "Halten zum Öffnen".
  - **Last rings**: "Wohnungstür · vor 2 Std." and "Haustor · vor 1 Tag".
- Spells page in German, one scene tile instead of the duplicate "Movie
  night", the broken Küche thermostat hidden.

## Non-goals and anti-goals

- No automatic opening or unlocking from the dashboard. A stray tap must
  never open a door: that is the reason for the hold.
- No change to how the doorbell or intercom decide what counts as a ring.
- Roborock and FriendFlix tiles come later, when those devices exist.

## Approach

Picked: extend the existing `cuest-spell-tile` card instead of a new card.

- Considered a dedicated entrance card: more design freedom, but a second card
  type to keep in step with the tile look, and the owner asked for tiles.
- Considered HA's built-in tile card: no hold-to-run and off-theme.

### Tile changes (frontend)

1. **Lock entities** (`lock.*`): state words in the card copy (EN and DE);
   the tile is lit while not locked. Default tap: lock when unlocked or open;
   on a locked lock a hold of 1 s unlocks, a short tap shows the hold hint;
   jammed or unavailable opens more-info.
2. **`hold_to_run: true`**: the tap action runs only after a 1 s hold; a short
   tap shows the hint (the `state_text`, or a default hint). While held, the
   tile shows a fill that completes at 1 s. With it, hold no longer opens
   more-info.
3. **Time entities** (`input_datetime` with a date and time, or a `sensor`
   with `device_class: timestamp`): the wide tile shows "vor 5 Min.", "vor
   2 Std.", "vor 3 Tagen", "gerade eben", or "noch nie" when unset. It updates
   every minute.

### Ring stamps (blueprints)

`doorbell_vibration` and `intercom_ring` get an optional input `ring_stamp`
(an `input_datetime`). On every real ring (after the slam filter, for the
doorbell), the automation sets it to now. A stamp survives restarts, unlike a
sensor's `last_changed`. Two helpers are created in the owner's HA:
`input_datetime.cuest_klingel_wohnungstuer` and
`input_datetime.cuest_klingel_haustor`.

### Rollout order

The Haustor tile relies on `hold_to_run`. An older card ignores unknown keys
and would open on a plain tap, so the dashboards get the entrance tiles only
after the owner has merged and installed the new version through HACS.

## Builder's calls

- The hold length is 1 s for both doors.
- The lit style means "not locked" (attention), as lit means "on" for lights.
- Spells layout: German labels; the Wohnzimmer, Schlafzimmer, Büro and Wäsche
  sections stay; Küche heating is hidden until a new thermostat is paired.
