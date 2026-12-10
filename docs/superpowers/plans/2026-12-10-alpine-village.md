# Alpine Pixel Village Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the header card's always-night village with a pixel-art alpine scene that follows the real sun and every weather state, on both the phone and wide variants.

**Architecture:**
- Three pure modules build the scene:
  - `sky.ts` handles sun, sky colours and light level;
  - `pixel.ts` holds SVG string primitives on a whole-unit grid;
  - `alpine.ts` composes the static scene string and anchor points.
- `village.ts` gains a weather-to-sky table.
- `header.ts` mounts the static scene through `unsafeSVG`, memoised on a scene key. The parts that must keep their DOM across updates (door, robot, smoke) are drawn as Lit `svg` templates on top, at the anchors.
- All motion is CSS.

**Tech Stack:** TypeScript, Lit (`lit/directives/unsafe-svg.js`), Vitest (happy-dom), esbuild bundle.

**Spec:** `docs/superpowers/specs/2026-12-10-alpine-village-design.md`
**Mockup with starting colours and shapes:** `docs/superpowers/specs/2026-12-10-alpine-village-mockup.html`. The alpine branch of its `build()`, `SKY` and `P` tables is in px at 3 px per unit; divide by 3.

## Global Constraints

- **Grid.** One scene unit is one art pixel.
  - Phone viewBox: `0 0 130 70`, `xMidYMax meet`, SVG height 210.
  - Wide viewBox: `0 0 430 57`, `xMinYMax slice`, filling `.sky.wide`, which gets `min-height:170px`.
  - `shape-rendering="crispEdges"`. Every `x`, `y`, `width` and `height` in the scene is an integer.
- **Sky stops.** Elevation → [top, bottom]:

  | Elevation | Top | Bottom |
  |---|---|---|
  | −18 | `#0B0F24` | `#1E2550` |
  | −6 | `#1B2350` | `#4A3F70` |
  | 0 | `#33397A` | `#F08A5D` |
  | 5 | `#4E7CC0` | `#F2C38C` |
  | 14 | `#4A8AD6` | `#BFE0F7` |

  Clamp the elevation to −18..14 and blend linearly between stops. Cover mixes the top toward `mix('#242838','#8D96A6',L)` by `cover`, and the bottom by `cover*0.85`.
- **Light level.** `L = clamp((elevation+6)/14, 0, 1)`.
- **Stars.** Opacity is `clamp((-elevation-5)/8) * clamp(1-cover*1.6)`.
- **Sun.**
  - Drawn when elevation > −5.
  - x: from today's sunrise (`next_rising` − 24 h) to sunset (`next_setting`), between the side margins.
  - y: horizon − clamp(elevation/20)·(horizon − top band).
  - Opacity: `1-cover*0.85`.
- **Moon.**
  - Drawn when elevation < −3.
  - Progress: `(now − (next_setting − 24 h)) / (next_rising − (next_setting − 24 h))`, clamped 0..1.
- **Clock fallback** when the sun entity or its attributes are missing:
  - day from 07:00 to 19:00 local time;
  - elevation `35·sin(π·(t−7)/12)` by day and `−40·sin(π·nightFraction)` at night.
- **Weather → sky:**

  | Weather | Cover | Clouds | Speed | Mist | Snow |
  |---|---|---|---|---|---|
  | sunny, clear-night | 0 | 0 | 1 | 1 | no |
  | partlycloudy | 0.1 | 3 | 1 | 1 | no |
  | windy, windy-variant | 0.15 | 3 | 2 | 1 | no |
  | cloudy, exceptional | 0.55 | 6 | 1 | 1 | no |
  | fog | 0.5 | 2 | 1 | 2 | no |
  | rainy, hail | 0.65 | 6 | 1 | 1 | no |
  | pouring | 0.75 | 7 | 1 | 1 | no |
  | snowy | 0.45 | 5 | 1 | 1 | yes |
  | snowy-rainy | 0.55 | 6 | 1 | 1 | yes |
  | lightning, lightning-rainy | 0.8 | 7 | 2 | 1 | no |
  | anything else, or no entity | 0 | 0 | 1 | 1 | no |

- **Light slots,** lit in this order as `litWindows(on,total)` counts up:
  1. chalet ground floor, left
  2. chalet upper floor, left
  3. barn
  4. lamp
  5. chalet upper floor, right

  The chalet's ground-floor right window is never a slot. Halos show only when `L < 0.55`. No `filter` anywhere in the scene.
- **Phone landscape.** Sky bands, mountains, mist, pine row and meadow span x −130..260 and y −30..70. Buildings stay inside x 0..130.
- **Wide placement.** Chalet, barn and lamp sit in x 0..143 (the left third). Smoke, door and robot are phone only.
- **Budget.** At most 1,500 elements per scene string (count `<rect`, `<g` and `<polygon`).
- **Cloud drift.** `steps()` timing. 70–110 s per crossing; divide by `speed`.
- **New option `sun`** (an entity id), default `sun.sun`; it applies to both variants. It goes in `docs/arcane-dashboards.md`.
- **Reduced motion.** Under `prefers-reduced-motion: reduce`: clouds stop; drops, flakes, smoke, flash, twinkle and shooting stars are hidden; window flicker and robot stop; the door transition is off.
- **Platform.** esbuild target es2020, so no `Object.hasOwn`. Use `Object.prototype.hasOwnProperty.call`.
- **Language.** Code, comments and commits in normal English.

## Review Focus

- **Sun entity `unavailable`, or with no `elevation` attribute.** Expected: clock fallback, no throw, still a sky. Test in Task 1.
- **`next_rising` / `next_setting` missing or unparsable while the elevation is present.** Expected: use the elevation, with progress from the clock fallback; the sun is still placed inside the margins. Test in Task 1.
- **Weather entity `unavailable`, `unknown` or a new HA state string.** Expected: cover 0, no clouds, no error. Test in Task 1.
- **Phone card narrower than 390 px** (`meet` leaves a gap above the viewBox). Expected: the gap shows sky, not a blank strip; the scene draws sky from y −30 and `.sky` takes the top colour as its background. Test in Task 4.
- **The per-minute clock render with nothing else changed.** Expected: the scene string is not rebuilt (memo hit), and the door and robot DOM nodes are the same objects. Test in Task 4.

---

### Task 1: Sun and sky maths, weather-to-sky table

**Files:**
- Create: `frontend/src/arcane/sky.ts`
- Modify: `frontend/src/arcane/village.ts` (add `skyWeather`)
- Test: `frontend/test/arcane/sky.test.ts`, `frontend/test/arcane/village.test.ts`

**Interfaces:**
- Produces, in `sky.ts`:
  - `mix(a: string, b: string, t: number): string` (lowercase `#rrggbb`)
  - `clamp01(v: number): number`
  - `interface SunInfo { elevation: number; dayProgress: number; nightProgress: number }`
  - `sunInfo(h: HomeAssistant, id: string | undefined, now: number): SunInfo`
  - `skyColors(elevation: number, cover: number): { top: string; bottom: string }`
  - `lightLevel(elevation: number): number`
  - `starOpacity(elevation: number, cover: number): number`
  - `sunXY(s: SunInfo, box: SkyBox): { x: number; y: number } | null`
  - `moonXY(s: SunInfo, box: SkyBox): { x: number; y: number } | null`
  - `interface SkyBox { x0: number; x1: number; horizon: number; top: number }` (scene units; the margins are already applied by the caller)
- Produces, in `village.ts`:
  - `interface SkyWeather { cover: number; clouds: number; speed: 1 | 2; mist: 1 | 2; snow: boolean }`
  - `skyWeather(h: HomeAssistant, id: string | undefined): SkyWeather`

- [ ] **Step 1: Write failing tests in `sky.test.ts`**
  - `skyColors(-30,0)` gives `{top:'#0b0f24',bottom:'#1e2550'}`.
  - `skyColors(0,0)` gives `{top:'#33397a',bottom:'#f08a5d'}`.
  - `skyColors(40,0)` gives `{top:'#4a8ad6',bottom:'#bfe0f7'}`.
  - `skyColors(14,1).top` equals `mix('#4a8ad6', mix('#242838','#8d96a6',1), 1)`.
  - `lightLevel(-6)===0`, `lightLevel(8)===1`, `lightLevel(1)===0.5`.
  - `starOpacity(-20,0)===1`, `starOpacity(-20,0.7)===0`, `starOpacity(5,0)===0`.
  - **Sun entity with all attributes.** `sunInfo` with `sun.sun` state `above_horizon` and `{elevation: 12, next_rising: <tomorrow 07:40>, next_setting: <today 16:10>}`, `now` = today 11:55:
    - `elevation` 12;
    - `dayProgress` ≈ 0.5 (within 0.01).
  - **Unusable sun entity.** `sun.sun` `unavailable` with no attributes, now 13:00 local: `elevation` = 35 (±0.01).
    - At 01:00 the elevation is < 0, and `nightProgress` is between 0 and 1.
    - With no entity id the result is the same.
  - **Elevation present, rising/setting attributes missing or `'garbage'`.** No throw, `dayProgress` within 0..1.
  - **Sun position.**
    - `sunXY({elevation:20,dayProgress:0.5,nightProgress:0},{x0:10,x1:120,horizon:58,top:6})` gives `{x:65,y:6}`.
    - With elevation 0 it gives `y:58`. With elevation 40, y is still 6.
    - Elevation −6 gives `null`.
  - **Moon position.** `moonXY` returns `null` at elevation −2. At −20 with nightProgress 0.5 it returns an x within 64–66 and a y below the horizon value.

- [ ] **Step 2: Write failing tests in `village.test.ts`**
  - Each row of the Global Constraints weather table maps to that row's values, for example: `partlycloudy` gives `{cover:0.1,clouds:3,speed:1,mist:1,snow:false}`; `snowy-rainy` gives `snow:true`; `lightning-rainy` gives `speed:2`; `fog` gives `mist:2`.
  - `unavailable`, `toString`, an undefined id and a missing entity all give `{cover:0,clouds:0,speed:1,mist:1,snow:false}`.

- [ ] **Step 3: Run and see them fail**

Run: `cd frontend && npx vitest run test/arcane/sky.test.ts test/arcane/village.test.ts`
Expected: FAIL. The module and exports are missing.

- [ ] **Step 4: Implement `sky.ts` and `skyWeather`, using the values in Global Constraints**
  - Parse `next_rising` and `next_setting` with `Date.parse`. When the result is not finite, use the clock fallback for progress.
  - `toString` must not match an entry in the table (use hasOwnProperty).

- [ ] **Step 5: Run and see them pass**

Run: `cd frontend && npx vitest run test/arcane/sky.test.ts test/arcane/village.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/arcane/sky.ts frontend/src/arcane/village.ts frontend/test/arcane/sky.test.ts frontend/test/arcane/village.test.ts
git commit -m "feat(arcane): sun, sky colour and weather-to-sky helpers for the village"
```

### Task 2: Pixel primitives

**Files:**
- Create: `frontend/src/arcane/pixel.ts`
- Test: `frontend/test/arcane/pixel.test.ts`

**Interfaces:**
- Produces (all return SVG markup strings with integer coordinates):
  - `rect(x: number, y: number, w: number, h: number, fill: string, attrs?: string): string`. Rounds to integers; returns `''` when the rounded w or h ≤ 0. `attrs` is raw extra attribute text, e.g. `'class="win lit"'`.
  - `disc(cx: number, cy: number, r: number, fill: string, opacity?: number): string`. Stepped circle made of one-unit rows.
  - `tri(x1: number, x2: number, yBase: number, yPeak: number, fill: string): string`. Stepped triangle made of one-unit rows.
  - `columns(fn: (x: number) => number, x0: number, x1: number, bottom: number, fill: string): string`. One-unit columns from `fn(x+0.5)` down to `bottom`. Neighbouring columns with the same rounded top merge into one rect.
  - `countElements(svg: string): number`. Counts `<rect`, `<g` and `<polygon`.

- [ ] **Step 1: Write failing tests**
  - `rect(1.4,2.6,3.5,0.4,'#fff')===''`.
  - `rect(1.4,2.6,3.5,1,'#fff')` contains `x="1" y="3" width="4" height="1"`.
  - `disc(10,10,3,'#fff')` has 6 rects, the row widths are symmetric (first row width = last row width), and the widest row is 6.
  - `tri(0,10,10,5,'#fff')` has 5 rects, the bottom row has width 10 and the top row has width ≤ 2.
  - `columns(()=>40,0,130,70,'#000')` is exactly 1 rect, 130 wide.
  - `columns(x=>40+5*Math.sin(x/9),-130,260,70,'#000')` has ≤ 390 rects and no non-integer attributes (regex `/="\d*\.\d/` does not match).
  - `countElements('<g><rect/><rect/></g><polygon/>')===4`.

- [ ] **Step 2: Run and see them fail**

Run: `cd frontend && npx vitest run test/arcane/pixel.test.ts`
Expected: FAIL. The module is missing.

- [ ] **Step 3: Implement `pixel.ts`**

- [ ] **Step 4: Run and see them pass**

Run: `cd frontend && npx vitest run test/arcane/pixel.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/arcane/pixel.ts frontend/test/arcane/pixel.test.ts
git commit -m "feat(arcane): pixel-grid SVG primitives"
```

### Task 3: Alpine scene composer

**Files:**
- Create: `frontend/src/arcane/alpine.ts`
- Test: `frontend/test/arcane/alpine.test.ts`

**Interfaces:**
- Consumes (Task 1): `SunInfo`, `skyColors`, `lightLevel`, `starOpacity`, `sunXY`, `moonXY`, `mix`, `SkyWeather`, and the existing `WeatherKind`. Consumes everything from Task 2.
- Produces:
  - `type Layout = 'phone' | 'wide'`
  - `const VIEW: Record<Layout, { w: number; h: number; box: string; aspect: string }>`
    - phone: `{w:130,h:70,box:'0 0 130 70',aspect:'xMidYMax meet'}`
    - wide: `{w:430,h:57,box:'0 0 430 57',aspect:'xMinYMax slice'}`
  - `interface Box { x: number; y: number; w: number; h: number }`
  - `interface SceneInput { layout: Layout; sun: SunInfo; weather: SkyWeather; fall: WeatherKind; lit: number }`
  - `interface Scene { svg: string; top: string; light: number; stars: number; anchors: { door?: Box; chimney?: { x: number; y: number }; robot?: { x: number; y: number; span: number } } }`
    - `door`, `chimney` and `robot` are set for phone only.
    - `top` is the top sky colour, for the `.sky` background.
    - `light` is L.
    - `stars` is the star opacity, which the header uses to decide on shooting stars.
  - `alpineScene(i: SceneInput): Scene`
- Classes inside `svg`, which Task 4's CSS and tests rely on:
  - `rect.star` inside `g.tw`; `g.sun`; `g.moon`;
  - `g.cloud`, with an inline `animation-duration` and a negative `animation-delay`;
  - `rect.mist`; `.chimney`;
  - `rect.win` ×5 in slot order, the lit ones `rect.win.lit` with a staggered `animation-delay`; `.halo`;
  - `.snow` on every snow overlay;
  - `rect.drop`, `rect.flake`, `rect.flash`.

- [ ] **Step 1: Write failing tests.** Helpers: `day = {elevation:15,dayProgress:0.5,nightProgress:0}`, `night = {elevation:-25,dayProgress:0,nightProgress:0.5}`, `clear = skyWeather` for `sunny`. Parse `svg` by putting it in a `<svg>` in a div and using `querySelectorAll`.
  - **Lit windows by daylight.** `lit:3` in daylight gives 5 `rect.win` and 3 `.win.lit`, and the lit ones are the first three in document order. No `.halo` by day.
  - **Halos at night.** At night with `lit:3` there are ≥ 3 `.halo`. With `lit:0` there are no `.win.lit` and no `.halo`.
  - **Clouds.** `cloudy` gives 6 `g.cloud`, `pouring` 7, clear 0.
  - **Cloud speed.** `lightning`: every cloud's `animation-duration` ≤ 55 s. `partlycloudy`: every duration is within 70–110 s.
  - **Snow overlays.** `snowy`: `.snow` count > 0. `rainy`: `.snow` count 0. Snowcaps on the mountains are not `.snow` (they are always there).
  - **Fall particles.** `fall:'rain'`: `rect.drop` count > 0, no `.flake`. `'mix'`: both. `'storm'`: `rect.flash` is present. `'none'`: none of the three.
  - **Sun and moon.** `g.sun` is present by day and absent at night; `g.moon` is the opposite.
  - **Grid.** No attribute value in `svg` matches `/(?:x|y|width|height)="-?\d*\.\d/`.
  - **Budget.** `countElements(svg) <= 1500` for phone and wide, both in `snowy` at night with `fall:'snow'` and `lit:5` (the worst case).
  - **Phone placement.**
    - Every `rect.win` and the door anchor lie within x 0..130.
    - Some sky band rect starts at x ≤ −130 and ends at x ≥ 260, and some rect has y ≤ −30.
    - Anchors `door`, `chimney` and `robot` are defined.
  - **Wide placement.**
    - Every `rect.win` lies within x 0..143.
    - Anchors `door`, `chimney` and `robot` are undefined.
    - The meadow reaches x 430.
  - **Determinism.** Two calls with equal input return identical `svg` strings.

- [ ] **Step 2: Run and see them fail**

Run: `cd frontend && npx vitest run test/arcane/alpine.test.ts`
Expected: FAIL. The module is missing.

- [ ] **Step 3: Implement `alpine.ts`**
  - **Drawing order:** sky bands (14) → stars → sun, moon → far range with snowcaps → clouds → mist → pine row → near range with snowcaps → meadow → chalet, barn, lamp, big pines → snow overlays → windows and halos → particles → flash.
    - The near range must be drawn before the pine row and meadow, and after the clouds.
    - Builder's call on the exact order, as long as the sun and moon are behind the far range.
  - **Colours.** Every colour is a night/day pair blended by `L`, starting from the mockup's `P` table.
  - **Layout.** Building coordinates come from the mockup's alpine scene divided by 3. Add a barn window for slot 3.
  - **Wide right side.** About two-thirds is pines and a small hut, with no slot windows. Builder's call.
  - **Seeded randomness.** Stars, clouds and particles use the seeded `rng` from the mockup, with fixed seeds per layout.

- [ ] **Step 4: Run and see them pass**

Run: `cd frontend && npx vitest run test/arcane/alpine.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/arcane/alpine.ts frontend/test/arcane/alpine.test.ts
git commit -m "feat(arcane): alpine pixel scene composer for phone and wide"
```

### Task 4: Header integration

**Files:**
- Modify: `frontend/src/arcane/header.ts`. Remove `STARS_PHONE`, `STARS_WIDE`, `WINDOWS`, `particles`, `.moon`, `.moon-cut`, `.star` spans, the HTML `.weather` layer and `.halo{filter}`. Add the scene, overlays, scrim and `sun` option.
- Test: `frontend/test/arcane/header.test.ts`. Rewrite the assertions on the old scene in `describe('header phone')`, `describe('header wide')` and `describe('header scene')`. Keep the clock, title/section, orbs, registration and shooting-star timing tests as they are.

**Interfaces:**
- Consumes (Task 1): `sunInfo`, `skyWeather`. Consumes (Task 3): `alpineScene`, `VIEW`, `Scene`.
- Produces:
  - config `sun: string` (default `'sun.sun'`), read via `v.entity(raw, 'sun', TAG)`;
  - DOM: `svg.village` holding the `unsafeSVG(scene.svg)` part, then `.door` / `.doorlight` / `.spill`, `.smoke` ×3 and `g.robot.<mode>` as Lit `svg` templates at the anchors (phone only);
  - DOM: `.scrim` div;
  - shooting stars (`.shoot` spans) only when `scene.stars > 0`.

- [ ] **Step 1: Write failing tests.** Put `sun.sun` in the fake hass: night is `st('below_horizon',{elevation:-25,next_rising:…,next_setting:…})`, day is elevation 15.
  - **Windows.** Phone at night with `lights(3)` (3 of 4 on): 5 `.win`, 4 `.win.lit`.
  - **Phone SVG attributes.** `svg.village` has `viewBox="0 0 130 70"`, `preserveAspectRatio="xMidYMax meet"`, `height="210"`, `aria-hidden="true"` and `shape-rendering="crispEdges"`.
  - **Wide SVG attributes.** `svg.village` has `viewBox="0 0 430 57"` and `xMinYMax slice`. CSS matches `/\.sky\.wide\{[^}]*min-height:170px/`.
  - **Day and night.** Day gives `g.sun`, no `rect.star` with opacity > 0, and no `.shoot`. Night gives `g.moon` and ≥ 2 `.shoot`, on both phone and wide.
  - **Sky background.** The `.sky` inline style contains `background:` with the scene's top colour (equal to `skyColors(e,cover).top`).
  - **Weather.** `weather.w` `cloudy` gives 6 `g.cloud`; changing it to `sunny` and awaiting the update gives 0.
  - **Memo.** With the minute tick and the same hass, after `vi.advanceTimersByTime(60_000)` the `.door` element is the same node (`toBe`) and the clock text has advanced.
  - **Signature.**
    - Elevation 15.2 → 15.4: no re-render (spy on `render`, as the existing signature test does).
    - Elevation 15.2 → 16.1: re-render.
  - **Unusable sun.** `sun.sun` `unavailable` renders without the warning panel (`.warn` is null) and still has `svg.village`.
  - **Phone-only features on wide.** With `door`/`vacuum`/`heating` set, wide has no `.door`, `.robot` or `.smoke`, and `.chimney` exists in both layouts.
  - **Existing behaviour, adjusted to the new markup:**
    - smoke ×3 only while heating;
    - door open → `.door.open`, long → `.door.open.long`;
    - robot modes;
    - `toThrow(/"sun"/)` for `sun: 'not an id'`.
  - **Reduced motion.** The CSS `@media (prefers-reduced-motion: reduce)` block sets `animation:none` for `.cloud`, `.drop`, `.flake`, `.flash`, `.tw`, `.smoke`, `.shoot`, `.robot`, `.win.lit` and `.door`, and `display:none` for `.drop`, `.flake`, `.flash`, `.shoot` and `.smoke`.
  - **No filters.** The CSS contains no `filter:`.

- [ ] **Step 2: Run and see them fail**

Run: `cd frontend && npx vitest run test/arcane/header.test.ts`
Expected: FAIL on the new assertions.

- [ ] **Step 3: Implement**
  - **Scene key and memo.**
    - Key: `JSON.stringify([layout, Math.round(elevation), Math.round(dayProgress*50), Math.round(nightProgress*50), weather state, fall, lit])`.
    - Hold the memo as `private _scene?: { key: string; scene: Scene }`.
    - Add the same rounded numbers and the weather state to `signature()` for both variants.
  - **Door, smoke and robot overlays.** Reuse the current `door()`, `robot()` and smoke markup, scaled to units at the anchors. Robot `roam` becomes `translateX(` anchor span `px)`.
  - **Cloud drift CSS.** `@keyframes cloud{from{transform:translateX(-40px)}to{transform:translateX(<w+40>px)}}`, with `animation-timing-function:steps(120)` for phone and `steps(400)` for wide. The two layouts use separate keyframe names.
  - **Scrim.**
    - Phone: radial gradient at the top left, behind the titles.
    - Wide: linear top → transparent at 70 %.
    - Opacity is `0.15 + 0.35*scene.light`, set as an inline style.
  - **Text outline.** `text-shadow:0 1px 0 rgba(0,0,0,.55),0 0 3px rgba(0,0,0,.45)` on `h1`, `.status`, `.temps` and `.orbitem`.

- [ ] **Step 4: Run all frontend tests and the type check**

Run: `cd frontend && npx vitest run && npx tsc --noEmit`
Expected: all pass, no type errors.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/arcane/header.ts frontend/test/arcane/header.test.ts
git commit -m "feat(arcane): alpine pixel village in the header, phone and wide, following sun and weather"
```

### Task 5: Docs, bundle and contact sheet

**Files:**
- Modify: `docs/arcane-dashboards.md` (header section: the `sun` option, and a short description of the scene's reactions)
- Modify: `custom_components/cuest/frontend/cuest-arcane.js`, the built bundle from `npm run build`
- Throwaway (not committed): `/tmp/claude-0/-home-user-cuest/580154a1-59f7-54d1-a3af-179552d9f900/scratchpad/vis/`. `index.html` mounts the bundle with fake hass; `shot.cjs` screenshots it with Playwright, which is preinstalled (`require('playwright')`).

- [ ] **Step 1: Document `sun` and the scene**

In the header options table, add: `sun`, entity, default `sun.sun`, "sky colour, sun and moon follow this entity; without it the clock is used (day 07:00–19:00)". Add one paragraph on the weather reactions, following the table in Global Constraints.

- [ ] **Step 2: Build and run every check**

Run: `cd frontend && npm run build && npx vitest run && npx tsc --noEmit && cd .. && .venv-bridge/bin/python -m pytest bridge-tests -q`
Expected:
- the build writes `custom_components/cuest/frontend/cuest-arcane.js`;
- vitest and tsc pass;
- bridge tests pass, including `test_arcane_docs.py` with the `sun` key.

- [ ] **Step 3: Make the contact sheet**
  - Change the harness `index.html` to mount the phone and wide headers for noon (elevation 15), sunset (elevation 1) and night (elevation −25), crossed with `sunny`, `partlycloudy`, `cloudy`, `rainy`, `snowy` and `lightning-rainy`, with 3 of 5 lights on.
  - Copy the fresh bundle in, then screenshot at `deviceScaleFactor: 2` to `contact.png`.
  - Measure the status text contrast against the sky pixel behind it at noon and at sunset, in sunny weather. It must be ≥ 4.5:1. If not, raise the scrim opacity and rebuild.

- [ ] **Step 4: Commit**

```bash
git add docs/arcane-dashboards.md custom_components/cuest/frontend/cuest-arcane.js
git commit -m "docs(arcane): document the sun option and the alpine village; rebuild bundle"
```
