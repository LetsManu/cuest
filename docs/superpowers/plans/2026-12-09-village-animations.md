# Village Animations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** State-driven animations in the Cuest header village (smoke, door, weather, robot vacuum, shooting star) and spell-tile `spin`/`glow` options.

**Architecture:** Pure state-to-mode helpers in a new `frontend/src/arcane/village.ts`; `header.ts` reads its new optional entity settings, feeds the derived modes into `signature()` and draws SVG/CSS parts; `spell-tile.ts` gets two generic match options. All motion is CSS keyframes, all disabled under `prefers-reduced-motion`.

**Tech Stack:** TypeScript, Lit, Vitest (happy-dom), esbuild bundle.

**Spec:** `docs/superpowers/specs/2026-12-09-village-animations-design.md`

## Global Constraints

- New header settings, all optional entity ids: `heating`, `door`, `weather`, `vacuum`.
- Door "long" threshold: 5 minutes since `last_changed`.
- Smoke, door and robot only in the `phone` variant; star and weather in `phone` and `wide`.
- Missing / unknown entity: the part is not drawn, no warning panel.
- Every new animation is listed in a `@media (prefers-reduced-motion: reduce)` block that sets `animation:none`; particles (smoke, weather, star) also `display:none` there.
- Colors from `ARCANE` tokens in `theme.ts`; no new hard-coded palette beyond smoke grey.
- Code, comments, commits in normal English.

## Review Focus

- Weather entity in a state not in the map (e.g. `partlycloudy`, `unavailable`) → nothing falls, no error. Test in Task 2.
- `heating` set to a sensor with a non-numeric state (`unknown`) → no smoke. Test in Task 2.
- Door open across the 5-minute boundary while nothing else changes → the per-minute tick flips it to "long" (signature must include the mode, not only the state). Test in Task 3.
- `spin`/`glow` pointing at an entity that does not exist → tile renders normally, not the missing-entity panel. Test in Task 1.
- Header config with `door`/`vacuum`/`heating` on `wide` → accepted and ignored (no village). Test in Task 3.

---

### Task 1: Spell tile `spin` and `glow`

**Files:**
- Modify: `frontend/src/arcane/spell-tile.ts` (TileConfig, validate, signature, render, styles)
- Test: `frontend/test/arcane/spell-tile.test.ts`

**Interfaces:**
- Produces: config `spin?: Match`, `glow?: Match` where `interface Match { entity?: string; state: string[] }` (YAML `state` may be a string or list; normalised to a list). Exported helper `matches(h: HomeAssistant, m: Match | undefined, fallback?: string): boolean` in `spell-tile.ts`.

- [ ] **Step 1: Write the failing tests** in `describe('spell tile spin and glow')`:
  - `spins the icon while the matched entity is in a listed state`: tile `{entity:'sensor.w', icon:'mdi:washing-machine', variant:'wide', spin:{entity:'sensor.s', state:['running','rinsing']}}`; `sensor.s` = `running` → `.glyph.spinning` exists; set `sensor.s` = `end` → absent.
  - `spin defaults to the tile entity and accepts a single state string`: `spin:{state:'on'}` on `switch.x` = `on` → `.glyph.spinning`.
  - `glows while the glow entity matches`: `glow:{entity:'binary_sensor.g', state:'on'}`; on → button has class `glowing`; off → not.
  - `ignores spin and glow entities that do not exist`: both pointing at `sensor.nope` → no `.spinning`, no `.glowing`, and no missing-entity warning (`.warn` absent).
  - `rejects a spin without state`: `spin:{entity:'sensor.s'}` → setConfig throws `"spin" needs a "state"`.
  - `stops spin and glow under reduced motion`: the static styles text contains `prefers-reduced-motion` with `.spinning` and `.glowing` set to `animation:none`.
- [ ] **Step 2: Run** `cd frontend && npx vitest run test/arcane/spell-tile.test.ts` — expect the new tests to FAIL.
- [ ] **Step 3: Implement.** Validate via a local `match(raw, key)` reader (object, optional `entity` via `v.entity`, required non-empty `state` string|string[]). Signature appends `[matches(spin), matches(glow)]`. Render: add `spinning` class to the glyph (`ha-icon` and the `span.glyph`), `glowing` to the button. CSS: `.spinning{animation:spin 2.4s linear infinite}`, `.glowing{border-color:gold;animation:glow 3s ease-in-out infinite}`; reduced motion: `animation:none` for both (glowing keeps the gold border).
- [ ] **Step 4: Run** the same command — expect PASS; then `npx vitest run` whole suite PASS.
- [ ] **Step 5: Commit** `feat(arcane): spell tile spin and glow options`.

### Task 2: Village state helpers

**Files:**
- Create: `frontend/src/arcane/village.ts`
- Test: `frontend/test/arcane/village.test.ts`

**Interfaces:**
- Produces (all pure, `h: HomeAssistant`, `id: string | undefined`):
  - `smokeOn(h, id): boolean` — configured: state in `on|heat|heating` or numeric > 0; not configured: any `climate.*` with `hvac_action === 'heating'`.
  - `type DoorMode = 'none' | 'closed' | 'open' | 'long'`; `doorMode(h, id, now: number): DoorMode` — `on`/`open` → `open`, `long` once `now - last_changed >= 300_000`; `off`/`closed` → `closed`; else `none`.
  - `type WeatherKind = 'none' | 'rain' | 'heavy' | 'snow' | 'mix' | 'storm' | 'flash'`; `weatherKind(h, id): WeatherKind` — `rainy`/`hail`→rain, `pouring`→heavy, `snowy`→snow, `snowy-rainy`→mix, `lightning-rainy`→storm (rain + flash), `lightning`→flash, else none.
  - `type VacuumMode = 'none' | 'roam' | 'return' | 'park' | 'error'`; `vacuumMode(h, id): VacuumMode` — `cleaning`→roam, `returning`→return, `docked|idle|paused`→park, `error`→error, else none.

- [ ] **Step 1: Write the failing tests**, one `it` per helper covering every mapped state plus: unconfigured id → `none`/false; `unavailable` → `none`/false; `heating` sensor `unknown` → false, `'2'` → true, `'0'` → false; climate fallback with `hvac_action:'heating'` → true and `'idle'` → false; door `last_changed` 4:59 ago → `open`, 5:00 ago → `long`; weather `partlycloudy` → `none`.
- [ ] **Step 2: Run** `npx vitest run test/arcane/village.test.ts` — FAIL (module missing).
- [ ] **Step 3: Implement** `village.ts` with the signatures above.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(arcane): village state helpers`.

### Task 3: Header scene

**Files:**
- Modify: `frontend/src/arcane/header.ts`, `frontend/src/arcane/copy.ts` (no visible copy needed; only if an aria label is added)
- Test: `frontend/test/arcane/header.test.ts`

**Interfaces:**
- Consumes: Task 2 helpers and types.
- Produces: `HeaderConfig` gains `heating?`, `door?`, `weather?`, `vacuum?` (entity ids via `v.entity`).

- [ ] **Step 1: Write the failing tests** in `describe('header scene')`:
  - `draws a chimney always and smoke only while heating`: phone, `heating:'sensor.h'`; `'1'` → `.chimney` and 3 `.smoke`; `'0'` → `.chimney`, 0 `.smoke`.
  - `opens the door with light and turns it ember after five minutes`: door `on` changed 1 min ago → `.door.open`, not `.long`; advance fake timers 4 minutes (minute tick) → `.door.open.long`.
  - `keeps the door closed when the sensor is off or not configured`: → `.door` without `.open`.
  - `lets the weather fall only for wet conditions`: `snowy-rainy` → `.weather.mix` with particles; `partlycloudy` → no `.weather`. Also on `wide`.
  - `shows the robot per vacuum state`: `cleaning` → `.robot.roam`; `returning` → `.robot.return`; `docked` → `.robot.park`; `error` → `.robot.error`; unavailable / not configured → no `.robot`.
  - `shows shooting stars on both variants`: `.shoot` count ≥ 2 on phone and wide.
  - `accepts scene settings on wide without drawing the village parts`: wide with door/vacuum/heating → no throw, no `.door`, `.robot`, `.chimney`.
  - `re-renders when a scene mode changes, not on attribute churn`: changing a weather attribute (`temperature`) keeps the same render count; changing state to `rainy` re-renders.
  - `stops every scene animation under reduced motion`: styles text has the reduced-motion block listing `.smoke`, `.shoot`, `.drop`, `.flake`, `.flash`, `.robot`, `.door` with `animation:none`.
- [ ] **Step 2: Run** `npx vitest run test/arcane/header.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Validate the four entities. Signature adds `[smokeOn, doorMode(now), weatherKind, vacuumMode]` (now = `Date.now()`, the minute tick re-renders). In `phone()` SVG: chimney rect on the big roof (~x 100, y 84); smoke = 3 circles with the `rise` keyframe and staggered delays; door rect at x 64 y 150 (18×26) — open: dark rect + warm `lantern` light trapezoid and a door leaf shrunk with `transform: scaleX(.35)` around its left edge (transition), `long`: light in `ember`; robot = small rounded rect + dot on the ground line (y ~168) with `roam` (translateX back and forth 0→160 px, 14 s alternate), `return` (moves to x 86 and stays), `park` (static at x 86), `error` (park + `pulse` in ember). Weather layer: absolutely positioned div over the sky with 14 `.drop` (rain/heavy; heavy faster and more) / `.flake` (snow) / mixed half-half, CSS `fall` keyframe; `.flash` overlay with a rare double-blink keyframe for storm/flash. Shooting stars: 3 `.shoot` spans with different durations (23 s, 31 s, 37 s) and delays; keyframe moves diagonally and is visible only ~4 % of the cycle. Add new keyframes in the header's own styles.
- [ ] **Step 4: Run** header tests, then full `npx vitest run`, `npx tsc --noEmit` — all PASS / clean.
- [ ] **Step 5: Commit** `feat(arcane): living village header`.

### Task 4: Docs and bundle

**Files:**
- Modify: `docs/arcane-dashboards.md` (header and spell tile option tables, one YAML example each)
- Modify: built bundle as the repo's build script produces it (`npm run build` in `frontend/`, check which files CI expects committed)

- [ ] **Step 1:** Document `heating`, `door`, `weather`, `vacuum` (header) and `spin`, `glow` (spell tile) with the rules from the spec.
- [ ] **Step 2:** `cd frontend && npm run build` — succeeds; bundle diff present if the repo commits it.
- [ ] **Step 3:** Full checks: `npx vitest run`, `npx tsc --noEmit`, and bridge tests if bundle hashing tests exist (`/home/user/cuest/.venv-bridge/bin/python -m pytest bridge-tests -q`).
- [ ] **Step 4: Commit** `docs: village animations options` (+ bundle).
