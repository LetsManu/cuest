# Village animations — design

Date: 2026-12-09 · Size: small-to-medium (header card + spell tile, with tests)

## Intent

The Cuest Home header (night village) and the spell tiles should move in ways that show real
house state at a glance, plus a little pure decoration. The owner asked for "a nice animation"
and then "something more functional".

## Goals

1. **Chimney smoke** — the big house gets a chimney; smoke puffs rise while the house heats.
2. **Shooting star** — a thin golden streak crosses the sky every 20–40 s (irregular).
3. **Front door** — the big house's door swings open with warm light while the front door is
   open; the light turns ember after 5 minutes open (same threshold as the door reminder).
4. **Real weather** — rain, snow, mixed, or a lightning flash over the village, only when the
   weather entity's current condition says so.
5. **Robot vacuum** — a small robot rolls back and forth on the village ground while cleaning,
   heads to the house while returning, sits parked by the house when docked/idle, blinks ember
   on error, and is absent when not configured or unavailable.
6. **Washer drum + done glow** — spell tile icon spins while washing; the tile glows gold while
   laundry is waiting (until Erledigt completes the laundry quest).

## Non-goals / anti-goals

- No auto-detection of which door/weather/vacuum to use (picked approach A).
- No new card; no change to the dashboard layout.
- Must not distract: slow, soft motion matching the existing star twinkle and window flicker.
- Must respect `prefers-reduced-motion`: all motion stops; state stays readable (door drawn open,
  robot drawn at its spot, tile glow as a static border, no smoke/star/weather particles).
- No extra re-renders per frame: animation is CSS only; the card re-renders only when the
  inputs change (existing `signature()` + the existing per-minute clock tick).

## Approaches considered

- **A. Extend the existing cards (picked).** Header gets optional entity settings; spell tile
  gets generic `spin` and `glow` options. Predictable, reusable, same pattern as `outside`/`inside`.
- B. Header auto-detects door/weather/vacuum. Fewer settings, but guesses wrong with several
  candidates and cannot be corrected. Rejected.
- C. A separate village card. Duplicates the scene. Rejected.

## Design

### Header (`cuest-arcane-header`)

New optional settings (entity ids):

| Setting   | Drives            | Rule |
|-----------|-------------------|------|
| `heating` | chimney smoke     | smoke while state is `on`/`heat`/`heating` or a number > 0. Not set: smoke while any `climate.*` has `hvac_action: heating`. |
| `door`    | front door        | open while state is `on`/`open`; "long" once `last_changed` is ≥ 5 min ago (re-checked on the per-minute tick). |
| `weather` | weather particles | from the state: `rainy`→rain, `pouring`→heavy rain, `snowy`→snow, `snowy-rainy`→mix, `hail`→rain, `lightning`→flash, `lightning-rainy`→rain + flash; anything else → nothing. |
| `vacuum`  | robot             | `cleaning`→roams, `returning`→drives to the house, `docked`/`idle`/`paused`→parked, `error`→parked + ember blink; missing/unavailable/unknown → hidden. |

- Smoke, door, robot: village variant (`phone`) only; `door`/`vacuum`/`heating` with another
  variant are ignored silently (they have no village) — builder may choose to reject with a
  ConfigError like `orbs` does if that reads better.
- Shooting star and weather: both `phone` and `wide` (sky exists in both).
- Shooting star needs no setting.
- Unknown/missing entities: that part is simply not drawn (no error panel), like the temps.
- `signature()` includes the derived modes (smoke on, door mode, weather kind, vacuum mode), not
  raw states, so unrelated attribute churn does not re-render.

### Spell tile (`cuest-spell-tile`)

Two new optional settings, same shape:

```yaml
spin: { entity: sensor.x, state: [running, rinsing] }   # entity defaults to the tile's entity
glow: { entity: binary_sensor.y, state: "on" }          # state: string or list
```

- `spin`: the icon rotates slowly while matched.
- `glow`: the tile gets the gold glow (existing `glow` keyframe) while matched.
- Both included in the tile's signature.

### Live wiring (after merge, done by Claude on the HA instance)

- Header on Cuest Home: `heating: sensor.heizung_aktiv`, `door: binary_sensor.eingang_contact`,
  `weather: weather.forecast_home`, `vacuum:` the Roborock once added.
- Washer tile: `spin` on `sensor.keller_waschmaschine_aktueller_status` with the washing states;
  `glow` on a new template helper **"Wäsche wartet"** (`binary_sensor.wasche_wartet`): on while
  `sensor.cuest_open_quests` lists an open quest whose key starts with
  `laundry:sensor.keller_waschmaschine_aktueller_status`.

## Left to the builder

- Exact SVG shapes, positions, timings, colors (from `ARCANE` theme tokens).
- How the shooting star gets irregular timing in CSS (e.g. several streaks with different
  durations/delays).
- Copy for any new aria labels in `copy.ts`.
- Docs update in `docs/arcane-dashboards.md`.
