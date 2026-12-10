# Alpine pixel village — design

Date: 2026-12-10
Status: draft for approval
Mockup: `docs/superpowers/specs/2026-12-10-alpine-village-mockup.html` (card "Your pick · Alpine pixel"; open it in a browser, drag the clock, switch the weather)

## Why

The owner looked at the live header village from the animations work (PR #20) and said it "doesn't look nice and has no day/night or reflect good weather". Today the village is always night: a fixed dark sky, a CSS moon, two flat houses and a lamp post. Only rain, snow and storms show; sunny, partly cloudy and cloudy days look exactly like a clear night. They also asked for clouds.

From three mockups they picked direction C (alpine diorama: layered mountains, pines, a chalet and a barn) drawn in the pixel style of direction B. It should appear on both the phone header and the wide (desktop) header.

## Goals

- **New scene.** An alpine village in true pixel art: two mountain ranges with snowcaps, a mist band, a row of small pines, a meadow, a chalet with balcony and shutters, a barn, a lamp post and two big pines.
- **Time of day.** The scene follows the real sun:
  - the sky colour runs through night, blue hour, sunset, golden hour and day;
  - the sun moves across the sky by day and the moon by night;
  - stars fade in after dusk;
  - house and landscape colours darken at night.
- **Weather.** Every weather state shows something:
  - clear: open sky;
  - partly cloudy: a few drifting pixel clouds;
  - cloudy: more, greyer clouds and a greyed sky;
  - fog: a heavy mist band;
  - rain, heavy rain, snow, sleet, storm and lightning: as today, plus darker clouds;
  - snow: roofs and the meadow turn white while it snows.
- **Both layouts.** The phone header keeps its 390×210 scene. The wide header gets the same scene stretched to its width, behind the title and the orbs.
- **Everything that already works keeps working:**
  - lit windows follow the lights that are on;
  - chimney smoke shows while the heating runs;
  - the front door opens (and turns ember once it has been open long);
  - the robot vacuum roams, returns and parks;
  - shooting stars;
  - outside and inside temperatures;
  - the clock line.

## Non-goals

- Exact astronomy. The sun's height comes from `sun.sun`; the moon follows a simple arc through the night.
- Moon phases, seasons, leaves or flowers. Snow stays only while it is snowing; there is no "lying snow" memory.
- New interactions. The scene stays decorative (`aria-hidden`); nothing in it is clickable.
- The `title` and `section` heading variants. They stay as they are.

## Anti-goals (a failure even if it works)

- **Battery drain on the wall tablet or phone.** No `requestAnimationFrame` loop and no new timers. All motion is CSS animation; the existing minute tick is the only timer.
- **Unreadable text.** The title, clock line, temperatures and orb values must stay readable on the brightest daytime sky.
- **A changing card height.** The card must not change height with the weather or the time of day.
- **Mush instead of pixels.** No blurry or anti-aliased edges in the scene. No `filter` on anything that animates.

## Constraints

- **Code location.** Lit card `frontend/src/arcane/header.ts`, with helpers in `frontend/src/arcane/village.ts`.
- **Build.** esbuild with target es2020, so no `Object.hasOwn`. The bundle is served from jsDelivr pinned to a commit.
- **Re-render rules.**
  - The card re-renders on a `hass` change only when `signature()` changes.
  - The header also calls `requestUpdate()` once a minute for the clock.
- **Tests.**
  - vitest under happy-dom, which has no layout and no canvas.
  - The bridge test `bridge-tests/test_arcane_docs.py` finds option keys in the source (`raw.<key>`, `v.*(raw,'key')`) and requires each one to be documented in `docs/arcane-dashboards.md`.
- **Reduced motion.** `prefers-reduced-motion` must turn off every animation, as it does today.
- **Existing options keep their meaning:**
  - `title`, `mood`, `outside`, `inside`, `heating`, `door`, `weather`, `vacuum`, `orbs`, `variant`;
  - `heating`, `door` and `vacuum` still apply only to the phone variant.

## Approaches considered

1. **SVG pixel scene built in the card from code (chosen).**
   - A pure scene module computes the whole scene from the inputs.
   - It is drawn as integer-unit rectangles on a coarse grid with `shape-rendering="crispEdges"`, the sky as colour bands.
   - CSS animations handle the motion.
   - Testable with the existing setup; follows the current pattern.
   - Cost: many elements (budget below).
2. **Low-resolution canvas scaled up.** The truest pixels and few DOM nodes. Rejected: animation needs a frame loop (battery), happy-dom can't test canvas, and reduced motion has to be handled by hand.
3. **Hand-drawn pixel sprites layered with CSS.** The most hand-made look. Rejected: every sprite and its snow variant has to be drawn, night colouring by CSS filter looks muddy, and the bundle grows.

The owner picked approach 1.

## Design

### Pixel grid

- One scene unit is one art pixel. The phone scene is 130×70 units, shown at 3 screen px per unit (390×210), with `shape-rendering="crispEdges"`.
- Every rectangle sits on whole units. Round shapes (sun, moon, clouds, tree tops) are stepped rows of rectangles, as in the mockup's `circ`/`tri`/`hill` helpers.
- The mockup draws at 390×210 snapped to 3; the build should draw natively in units. Same look, simpler maths.

### Inputs (one pure function)

`sceneState(h, config, now)` returns a plain object:

| Field | Source |
|---|---|
| `elevation`, `azimuth`, `rising` | the sun entity's `elevation`, `azimuth` and `rising` attributes |
| `nightProgress` | 0–1 through the night, from the sun entity's `next_rising` and the time since sunset (see below); only used to place the moon |
| `cover` | sky cover from the weather state (see below) |
| `fall` | today's `weatherKind` (rain/heavy/snow/mix/storm/flash/none) |
| `lit` | lit windows, as today: `litWindows(on, total)`, 0–5 |
| `smoke`, `door`, `vacuum` | as today, phone only |

`sun` is a new option (an entity id) that defaults to `sun.sun`.

- **No sun entity.** If the sun entity is missing, the scene falls back to the local clock: sunrise 07:00, sunset 19:00, peak 35°. It never throws.
- **Moon progress.** `nightProgress` is `(now − last sunset) / (next_rising − last sunset)`, clamped to 0–1.
  - Last sunset is the sun entity's `next_setting` minus 24 h; at night, `next_setting` is always tomorrow's.
  - If either attribute is missing or unparsable, the clock fallback is used.
  - Small errors only shift the moon a little.

### Sky

- **Colour stops.** The sky is two colours, top and bottom, picked by elevation from five stops, with linear blending between them. The stop values are in the mockup's `SKY` table:

  | Elevation | Phase |
  |---|---|
  | −18° | night |
  | −6° | blue hour |
  | 0° | sunset |
  | 5° | golden |
  | 14° and up | day |

- **Cloud cover.** Cover mixes both colours toward grey: a day grey in daylight and a night grey after dark.
- **Bands.** The sky is drawn as about 14 horizontal bands, not a smooth gradient.
- **Light level.** `L = clamp((elevation + 6) / 14, 0, 1)`, where 0 is night and 1 is full day. It blends every landscape and house colour between a night value and a day value. Each colour is a pair; the starting pairs are in the mockup's `P` table, tuned by the builder.
- **Stars.** Deterministic positions. Their opacity is `clamp((−elevation − 5) / 8)` times `(1 − cover × 1.6)`, clamped to 0–1, so stars show only on darker, clearer nights.
  - Shooting stars keep their current timing but show only when the stars do.
- **Sun.**
  - Visible above −5° elevation.
  - x comes from how far through today's daylight it is: sunrise at the left margin, sunset at the right margin.
    - Phone exception (final review): the sun and moon arc over the right part of the phone sky (about x 74–126) so they never sit behind the title or the far peak; sunrise and sunset happen low at that arc's ends.
    - Sunrise is `next_rising` minus 24 h. In the daytime `next_rising` is tomorrow's.
    - Sunset is `next_setting`.
    - Without these attributes, the clock fallback is used.
    - (Azimuth was dropped: in winter it keeps the sun in the middle quarter of the scene.)
  - y comes from elevation on a fixed scale: 0° sits on the meadow line, and 20° or more sits in the top sky band, clamped there.
    - At about 6° the disc clears the far ridge, so the low December sun (peak about 19°) crosses open sky most of the day.
    - In summer it simply stays near the top through midday. (My call; replaces an earlier 0–60° scale that hid the winter sun behind the mountains.)
  - The colour runs from orange near the horizon to pale yellow higher up; the disc is slightly larger near the horizon.
  - Two stepped halo rings sit behind it.
  - Clouds fade it: opacity `1 − cover × 0.85`.
- **Moon.**
  - Visible below −3° elevation, moving along an arc by `nightProgress`.
  - A crescent drawn as a disc with a sky-coloured cut, plus one faint halo ring.
  - Clouds fade it.
- **Behind the hills.** The sun and moon are drawn before the mountains, so near the horizon they set behind them.

### Clouds and weather

| Weather state | Cover | Clouds | Extra |
|---|---|---|---|
| sunny, clear-night | 0 | 0 | — |
| partlycloudy | 0.1 | 3 | — |
| windy, windy-variant | 0.15 | 3 | clouds drift about twice as fast |
| cloudy, exceptional | 0.55 | 6 | — |
| fog | 0.5 | 2 | mist band doubled in height and opacity |
| rainy, hail | 0.65 | 6 | rain |
| pouring | 0.75 | 7 | heavy rain |
| snowy | 0.45 | 5 | snow; roofs, pines and meadow white |
| snowy-rainy | 0.55 | 6 | rain and snow; roofs white |
| lightning, lightning-rainy | 0.8 | 7 | flash (plus rain for lightning-rainy); faster clouds |
| unknown or missing | 0 | 0 | — |

- **Shape.** A cloud is a stepped cluster (three round lumps over a flat base) with a darker underside row. Sizes come from a seeded random, so the layout is the same on every render.
- **Colour.** White by day, a peach tint near sunset, dark blue-grey at night. Darkened toward grey as cover rises.
- **Drift.** Clouds move left to right across the full width, looping, with a CSS `translateX` animation.
  - Use `steps()` timing so they move in whole pixels.
  - 70–110 s per crossing, about 40 s for storms.
  - Spread out with negative delays.
- **Rain and snow** move into the SVG as pixel particles:
  - rain is 1×3 units, falling at an angle;
  - snow is 1×1 units with a little sway.
  - They replace the current HTML `.drop` and `.flake` spans.
  - Counts per kind are the same as today's.
- **Lightning** stays a full-scene flash overlay.

### Landscape and buildings (phone, 130×70 units)

The layout follows the mockup's alpine scene, scaled from 390×210 to units by dividing by 3. Back to front:

1. far mountain range with snowcaps, then a nearer, darker range with snowcaps;
2. mist band (the fog state strengthens it);
3. clouds;
4. a row of small pines;
5. the meadow;
6. the chalet: a wooden upper floor with a balcony and railing, a white plastered ground floor, a wide shallow roof with eaves, and a chimney;
7. the barn;
8. the lamp post;
9. two big pines on the right.

Snow adds white to roofs, pine tips and the meadow.

**Windows and lights.** There are five light slots:

| Slot | Position |
|---|---|
| 1 | chalet ground floor, left |
| 2 | chalet upper floor, left |
| 3 | barn |
| 4 | lamp post |
| 5 | chalet upper floor, right |

- Slots light in this order, as `litWindows` counts up. The chalet's ground-floor right window is never a light slot.
- A lit window is gold.
- An unlit window takes the window colour for the time of day: a pale sky reflection by day, dark at night.
- Glow halos (stepped, translucent, never blurred) show only when `L < 0.55`.
- The existing window flicker animation stays on lit windows.

**Kept features, placed on the chalet:**

- **Chimney smoke:** pixel puffs, using the existing puff animation.
- **Door:** the chalet's front door. The door leaf, its light, the light spill and the ember colour after a long open all work as today.
- **Robot vacuum:** a pixel robot on the meadow in front of the chalet. The roam, return, park and error animations work as today, with the distances scaled to the new layout.

### Wide layout

- **Height.** The wide header gets a fixed minimum height so the buildings show; my call: 170 px.
- **Scene placement.** The scene is anchored to the bottom (`xMidYMax slice`).
- **Wide scene.** It is generated at the card's aspect, about 430×57 units at 1280×170.
  - The mountains, mist, pine row and meadow are functions of x and simply run longer.
  - The chalet, barn and lamp sit in the left third, under the title.
  - A few extra pines and a second group of buildings are spread so the right side isn't empty.
  - Exact placement is the builder's call.
- **Phone-only features stay phone-only.** The wide header shows sky, weather, lit windows and the lamp. It shows no smoke, door or robot, because those options remain phone-only.
- **Width.** My call:
  - The wide scene is a fixed 430×57-unit viewBox with `xMinYMax meet`, anchored bottom-left, plus overdraw: sky from y −60 and landscape, pines and cloud drift out to x ~900. (Changed after the final review: `slice` cut off the sun, moon and clouds on cards wider than ~1300 px.) The chalet group stays at x 0–430 under the title.
  - On narrow cards, where the orbs stack and the card grows taller, the scene shrinks to the card width and the overdrawn sky fills above it.
- **Phone width.** The phone viewBox stays 130×70 units with `xMidYMax meet`, as today. The sky bands, mountains, mist, pine row and meadow are drawn from −130 to +260 units, so a card wider than 390 px (a tablet) shows more landscape instead of empty edges. The buildings stay in the 0–130 middle. (My call; today's ground already works this way.)

### Legibility

- **Scrim.** A dark scrim sits behind the text areas, strongest in daylight:
  - phone: a top-left soft gradient behind the title and clock;
  - wide: a gradient across the top part behind the title and orbs;
  - its opacity grows with `L`.
- **Text outline.** Title and status text get a 1-unit dark outline shadow.
- **Target.** Status text 4.5:1 against the sky behind it at noon on a sunny day, and at sunset. The builder checks with screenshots and a contrast calculation.
- **Temperatures and orb values** get the same treatment.

### Re-rendering and performance

- **Signature.** The signature adds the rounded elevation (1°), the azimuth (in 3° steps), the moon progress (in 2 % steps) and the cover kind. That is at most one scene update every few minutes.
- **Memoising.** The scene template is memoised on that key, so the per-minute clock render does not rebuild it.
- **Element budget.** At most 1,500 SVG elements per scene. The mountains are drawn as one column per unit (130 phone, about 430 wide) per range.
  - If the budget is exceeded, merge equal-height neighbouring columns into one rectangle.
- **Animations.** Only `transform` and `opacity`, and no filters on animated elements.

### Reduced motion

Under `prefers-reduced-motion`:

- clouds stay still where they are;
- rain, snow, smoke, flash, twinkle and shooting stars are hidden;
- the window flicker and the robot animations stop;
- the door snaps open with no transition.

The time of day and the weather colouring still show.

### Removed

- the CSS `.moon` and `.moon-cut`;
- the old houses and lamp;
- the `WINDOWS`, `STARS_PHONE` and `STARS_WIDE` tables;
- the HTML weather particle spans;
- the fixed `.sky` gradient background (the scene paints its own sky).

### Docs

- `docs/arcane-dashboards.md`: add the `sun` option and describe the new scene briefly.
- Keep the existing option docs accurate.

### Rollout

After merge:

1. repin the HA Lovelace resource to the new commit;
2. check Cuest Home on the phone and desktop dashboards in the live HA, by day and after dark.

`sun.sun` exists on this HA, so no config change is needed. The wide header already has `weather: weather.forecast_home`.

## Testing

- **Unit (vitest).**
  - `sceneState` mapping;
  - sky colour by elevation and cover (night, sunset and noon values; grey under cloud);
  - sun and moon visibility and position bounds;
  - the cloud count per weather state;
  - snow roofs only while snowing;
  - the lit-slot order and halos only at night;
  - the clock fallback without `sun.sun`;
  - the element budget for phone and wide;
  - the signature changes when the elevation crosses a degree and stays the same within one.
- **Kept behaviour.** The existing header tests for smoke, door, robot, shooting stars and reduced motion still pass, adjusted to the new markup.
- **Visual.** Run a standalone render harness (static HTML plus Playwright screenshot) for phone and wide at noon, sunset and night, crossed with sunny, partly cloudy, cloudy, rain, snow and storm.
  - The harness is a throwaway page outside the repo: it mounts the built bundle with fake `hass` states, and a Playwright script screenshots it.
  - Playwright is already on the dev machine and is not added to `frontend/package.json`. (My call.)
  - The owner gets one contact sheet before merge.
- **Bridge.** `bridge-tests/test_arcane_docs.py` passes with the new `sun` key.

## Left to the builder

- Exact colours (starting from the mockup).
- Exact unit coordinates of buildings and pines.
- The wide right-side composition.
- The cloud shapes.
- Particle speeds.
- Whether to merge equal columns.
