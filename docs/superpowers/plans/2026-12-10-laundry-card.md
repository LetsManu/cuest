# Laundry Card Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new Arcane card, `custom:cuest-laundry-card`, that shows a pixel washing machine acting out the machine's phase, with phase name, finish time and progress.

**Architecture:** A pure module `laundry-sprite.ts` maps machine states to phase keys and returns the sprite as an SVG string built from `pixel.ts` helpers. The Lit card `laundry.ts` reads the entities, picks the phase, mounts the sprite with `unsafeSVG`, renders the text and progress bar, and ticks once a minute.

**Tech Stack:** TypeScript, Lit, Vitest + happy-dom, esbuild bundle in `custom_components/cuest/frontend/cuest-arcane.js`, bridge pytest for the docs.

**Spec:** `docs/superpowers/specs/2026-12-10-laundry-card-design.md` (mockup: `docs/superpowers/specs/2026-12-10-laundry-card-mockup.html` — open it, the looks per phase are binding).

## Global Constraints

- Card tag `cuest-laundry-card`; card-picker name `Cuest laundry`; description `A pixel washing machine that acts out its phase.`
- Phase keys exactly: `weigh`, `wash`, `spin`, `dry`, `cool`, `pause`, `done`, `error`, `off`. Active phases: `weigh`, `wash`, `spin`, `dry`, `cool`.
- Default state map (LG ThinQ): weigh=`detecting`; wash=`running`,`rinsing`,`steam_softening`,`refreshing`; spin=`spinning`; dry=`drying`; cool=`cool_down`; pause=`pause`,`rinse_hold`,`reserved`; done=`end`; error=`error`; everything else (incl. `initial` (standby), `unknown`, `unavailable`, `power_off`, `sleep`) = `off`.
- Config keys: `entity` (required), `name`, `finish`, `total`, `phases` (map state → phase key; unknown phase key → ConfigError).
- Pixel-true: all sprite x/y/width/height are integers; motion uses `steps()` timing and whole-unit translates only; no CSS `rotate`, no `filter:` anywhere in the card's CSS.
- `@media (prefers-reduced-motion: reduce)` stops every sprite animation (picture stays).
- Phase label = `hass.formatEntityState(stateObj)` when available, else the raw state. Colour per phase as in the mockup (weigh `#F7D27A`, wash `#8FC8F2`, spin `#8FDCFF`, dry `#FFB27A`, cool `#BFE6FF`, pause/off `#A9A3BE`, done `#7FD17E`, error `#FF8A7A`).
- Meta copy (English, in `copy.ts`): `done at {time} · {left} left`; `working out the time`; `finished {time}`; `paused · {left} left`; `needs a look`. `{left}` = `38 min` or `2 h 40 min`. Times formatted `HH:MM` in HA's zone (`clockZone(h.locale, h.config)`) and HA's language.
- Progress: 12 segments, filled `round(12 · clamp01(1 − remaining/total))`, shown only for active phases and `pause` when finish is a valid future-or-now timestamp and total > 0.
- Card borders: active → gold (`ARCANE.gold`); done → `wellDoneBorder`/`wellDoneBg`; error → `staminaLow` border.
- Sprite element budget ≤ 400 elements (`countElements`).
- Every change to `frontend/src` ships with the rebuilt bundle (`npm run build`); CI fails on a stale bundle.

## Review Focus

- `finish` entity unavailable, non-ISO, or in the past while still active → no crash; meta falls back (`working out the time` for weigh, else no time part) and no bar. Test in Task 2.
- `total` 0, negative or non-numeric → no bar, no NaN text. Test in Task 2.
- Phase entity `unavailable` / missing → `off` look, or the friendly missing-entity panel when the entity does not exist at all. Test in Task 2.
- Finish time shown in HA's time zone, not the browser's (owner's HA is Europe/Vienna; test sets `config.time_zone`). Test in Task 2.
- Meta/progress refresh without a state change (minute tick) and tick cleared on disconnect. Test in Task 2.

---

### Task 1: Sprite and phase mapping

**Files:**
- Create: `frontend/src/arcane/laundry-sprite.ts`
- Test: `frontend/test/arcane/laundry-sprite.test.ts`

**Interfaces:**
- Consumes: `rect`, `disc`, `shape`, `discSpans`, `countElements` from `pixel.ts`.
- Produces:
  - `export type Phase = 'weigh'|'wash'|'spin'|'dry'|'cool'|'pause'|'done'|'error'|'off'`
  - `export const PHASES: readonly Phase[]`, `export const ACTIVE: ReadonlySet<Phase>`
  - `export const DEFAULT_PHASES: Readonly<Record<string, Phase>>` (state → phase, per Global Constraints)
  - `export function phaseOf(state: string | undefined, extra?: Record<string, Phase>): Phase` (`extra` overrides defaults)
  - `export function laundrySprite(phase: Phase): string` — full `<svg viewBox="-4 -6 34 34" ...>` string, `shape-rendering="crispEdges"`, `aria-hidden="true"`, root `class="machine p-<phase>"`.
  - `export const LAUNDRY_CSS: string` — keyframes + classes the sprite uses (card embeds it).
  - Class hooks the card/tests rely on: `.tumble`, `.rock`, `.wave`, `.bub`, `.shake`, `.heat`, `.spark`, `.blink`, `.door-open`.

- [ ] **Step 1: Write failing tests**

```ts
it('maps LG states to phases', () => {
  expect(phaseOf('detecting')).toBe('weigh');
  for (const s of ['running','rinsing','initial','steam_softening','refreshing']) expect(phaseOf(s)).toBe('wash');
  expect(phaseOf('spinning')).toBe('spin'); expect(phaseOf('drying')).toBe('dry'); expect(phaseOf('cool_down')).toBe('cool');
  for (const s of ['pause','rinse_hold','reserved']) expect(phaseOf(s)).toBe('pause');
  expect(phaseOf('end')).toBe('done'); expect(phaseOf('error')).toBe('error');
  for (const s of ['power_off','sleep','unknown','unavailable','',undefined,'weird']) expect(phaseOf(s)).toBe('off');
});
it('extra map overrides defaults', () => { expect(phaseOf('running', { running: 'dry' })).toBe('dry'); expect(phaseOf('x', { x: 'spin' })).toBe('spin'); });
it.each(PHASES)('%s sprite is pixel-true and within budget', (p) => {
  const svg = laundrySprite(p);
  for (const m of svg.matchAll(/\b(x|y|width|height)="(-?[\d.]+)"/g)) expect(Number.isInteger(Number(m[2]))).toBe(true);
  expect(svg).not.toMatch(/rotate|filter/);
  expect(countElements(svg)).toBeLessThanOrEqual(400);
  expect(svg).toContain(`p-${p}`);
});
it('each phase has its own look', () => {
  expect(laundrySprite('weigh')).toMatch(/class="[^"]*rock/);
  expect(laundrySprite('wash')).toMatch(/class="[^"]*wave/); expect(laundrySprite('wash')).toMatch(/class="[^"]*bub/);
  expect(laundrySprite('spin')).toMatch(/class="[^"]*shake/);
  expect(laundrySprite('dry')).toMatch(/class="[^"]*heat/); expect(laundrySprite('dry')).not.toMatch(/class="[^"]*wave/);
  expect(laundrySprite('done')).toMatch(/door-open/);
  for (const p of ['pause','error','off'] as const) expect(laundrySprite(p)).not.toMatch(/class="[^"]*(tumble|rock|wave|bub|shake|heat)/);
});
it('CSS is stepped, unrotated and stops under reduced motion', () => {
  expect(LAUNDRY_CSS).not.toMatch(/rotate|filter:/);
  for (const m of LAUNDRY_CSS.matchAll(/animation:[^;}]+/g)) expect(m[0]).toMatch(/steps\(/);
  expect(LAUNDRY_CSS).toMatch(/prefers-reduced-motion:\s*reduce/);
});
```

- [ ] **Step 2: Run** `cd frontend && npx vitest run test/arcane/laundry-sprite.test.ts` — expect FAIL (module missing).

- [ ] **Step 3: Implement `laundry-sprite.ts`.** Follow the mockup's geometry and colours (machine body x 2..24, y 3..25, panel with knob and display, porthole centre (13,16) r 7/6/5, glass clipped). Tumbling is a stepped list of integer translate positions for the laundry group (e.g. 8 positions around the drum via `@keyframes` percentage stops with integer `translate`), not `rotate`. Weigh rocks between 3 positions; spin uses laundry at the wall and 8 fast positions plus a 1-unit shake; dry/cool use a tinted disc over the glass at fixed opacity. Clip-path ids must be unique per sprite instance (append a counter) since several cards may share a page.

- [ ] **Step 4: Run** the same command — expect PASS. Then `npx tsc --noEmit`.

- [ ] **Step 5: Commit** `git add frontend/src/arcane/laundry-sprite.ts frontend/test/arcane/laundry-sprite.test.ts` — `feat(arcane): pixel washing machine sprite per laundry phase`.

### Task 2: The card, docs and bundle

**Files:**
- Create: `frontend/src/arcane/laundry.ts`, `frontend/test/arcane/laundry.test.ts`
- Modify: `frontend/src/arcane/index.ts` (import `./laundry`), `frontend/src/arcane/copy.ts` (laundry strings), `frontend/test/arcane/stubs.test.ts` (12 cards; add `cuest-laundry-card` to `ENTITY_CARDS`), `docs/arcane-dashboards.md` (new `### cuest-laundry-card` section with option table + YAML example using the owner's LG entity names; add to the overview table), bridge `bridge-tests/test_arcane_docs.py` (`TAGS` and `FILES`), `custom_components/cuest/frontend/cuest-arcane.js` (rebuilt).

**Interfaces:**
- Consumes from Task 1: `Phase`, `PHASES`, `ACTIVE`, `phaseOf`, `laundrySprite`, `LAUNDRY_CSS`.
- Uses existing: `ArcaneCard`, `registerCard`, `v`, `stubEntity`, `fireMoreInfo` (base.ts); `clockZone` (format.ts); `fakeHass`, `st`, `mount`, `text`, `expectClean` (test/arcane/fake-hass.ts).
- Produces: `export function leftText(minutes: number): string` (`38 min`, `2 h 40 min`, `1 h`) and `export function progressSegments(remainingMin: number | null, totalMin: number | null): number | null` (null = no bar), both in `laundry.ts`.

- [ ] **Step 1: Write failing tests** in `laundry.test.ts` (use a fixed `Date.now` via `vi.useFakeTimers().setSystemTime('2026-12-10T09:53:00Z')`, HA `config.time_zone: 'Europe/Vienna'`):
  - drying, finish `2026-12-10T10:31:54+00:00`, total `272` → shadow text contains HA's formatted state for the phase entity, `done at 11:31 · 38 min left`; root has the gold/active class; sprite root has `p-dry`; bar has 12 segments of which 10 are filled (`progressSegments(38, 272)` = `round(12·(1−38/272))` = 10).
  - `leftText(38)` → `38 min`; `leftText(160)` → `2 h 40 min`; `leftText(60)` → `1 h`; `progressSegments(null, 272)`, `progressSegments(38, 0)`, `progressSegments(38, NaN)` → null; `progressSegments(400, 272)` → 0; `progressSegments(-5, 272)` → 12.
  - detecting without finish → `working out the time`, `p-weigh`, no bar.
  - end, `last_changed` `2026-12-10T10:31:00Z` → `finished 11:31`, well-done class, `p-done`, no bar.
  - pause with finish/total → `paused · 1 h 10 min left` (finish 70 min ahead), bar shown.
  - error → `needs a look`, error class; power_off → no meta, `p-off`.
  - finish `unavailable` / `garbage` / past time while drying → no time text, no bar, no `NaN` in text.
  - total `unknown` → no bar.
  - phase entity `unavailable` → `p-off`; entity missing → `.warn` with `Entity not found: …`.
  - `phases: { washing: 'wash' }` → state `washing` gives `p-wash`; `phases: { x: 'boil' }` → config error.
  - minute tick: advance timers 60 s → meta shows `37 min left` without new hass; after removing the element `vi.getTimerCount()` returns to its earlier value.
  - tap → `hass-more-info` event with the phase entity id.
  - `expectClean(el)` on the drying case.

- [ ] **Step 2: Run** `cd frontend && npx vitest run test/arcane/laundry.test.ts` — expect FAIL.

- [ ] **Step 3: Implement `laundry.ts`** as an `ArcaneCard` like `stamina.ts`: `validate` (entity required via `v.entity`; `phases` checked against `PHASES` → `ConfigError` naming the bad key), `signature` (phase state, finish, total, `last_changed`, minute bucket), minute `setInterval` in `connectedCallback` cleared in `disconnectedCallback` (pattern from `header.ts:225-248`), sprite memoised per phase via `unsafeSVG`, layout from the mockup (sprite 112 px left, name 15/700, phase in `FONT_PIXEL` 20 px coloured, meta 13 px muted `nowrap`, 12-segment bar 6 px). `getStubConfig(h)` picks a `sensor.*` whose state is in `DEFAULT_PHASES`, else `sensor.washer_status`. Card is a `button`-like element with `role="button"`, `tabindex="0"`, Enter/Space and click → `fireMoreInfo`.

- [ ] **Step 4: Wire up** `index.ts` import, `copy.ts` strings, stubs test (12 cards), docs section + overview row, bridge `TAGS`/`FILES`.

- [ ] **Step 5: Verify**
  - `cd frontend && npx vitest run` → all pass; `npx tsc --noEmit` clean; `npm run build` then `git status` shows the rebuilt bundle.
  - Bridge: `cd /home/user/cuest && .venv-bridge/bin/python -m pytest -q bridge-tests/test_arcane_docs.py` → pass.
  - Render check: a throwaway Playwright page outside the repo that loads the built bundle, mounts the card with a fake `hass` for each phase, screenshots them side by side at deviceScaleFactor 2; compare with the mockup.

- [ ] **Step 6: Commit** all of the above — `feat(arcane): laundry card with a pixel washing machine per phase`.
