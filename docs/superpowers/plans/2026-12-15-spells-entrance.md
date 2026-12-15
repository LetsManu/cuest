# Spells rework and entrance tiles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Door tiles (lock, hold-to-open intercom, last rings) on the spell tile, ring stamps in the door blueprints, then a German Spells page with an Eingang section.

**Architecture:** Three additions to `cuest-spell-tile` (lock domain, `hold_to_run`, relative time for time entities), an optional `ring_stamp` input on two blueprints, and live dashboard edits after the owner installs the release.

**Tech Stack:** Lit + TypeScript + vitest (frontend), HA blueprints + pytest-homeassistant (bridge-tests).

**Spec:** `docs/superpowers/specs/2026-12-15-spells-entrance-design.md`

## Global Constraints

- Hold length for `hold_to_run` and for unlocking a lock: exactly 1000 ms.
- A stray tap must never open or unlock: short taps on hold tiles only show the hint.
- Every new string lives in `ARCANE_COPY_EN` and `ARCANE_COPY_DE` (copy.ts / copy-de.ts); German wording below is exact.
- Unknown config keys must not turn a hold tile into a tap tile on this version (validate `hold_to_run` as boolean).
- Blueprint inputs stay optional with default `""`; existing automations keep working unchanged.

## Review Focus

- A lock in `locking`/`unlocking`/`opening`: a tap must do nothing harmful (no unlock); shows the in-between word.
- `jammed`/`unavailable`/`unknown` lock: tap opens more-info, never calls a service.
- An `input_datetime` with only a date or only a time, or unset (`unknown`): reads "noch nie"/a dash, no `NaN`.
- A ring stamp in the future (clock skew): reads "gerade eben", not "vor -3 Min.".
- Releasing at 999 ms runs nothing; leaving the tile mid-hold cancels.

---

### Task 1: Lock tiles and hold_to_run

**Files:**
- Modify: `frontend/src/arcane/spell-tile.ts`, `frontend/src/arcane/copy.ts`, `frontend/src/arcane/copy-de.ts`
- Test: `frontend/test/arcane/spell-tile.test.ts`

**Interfaces:**
- Produces: config `hold_to_run?: boolean`; copy keys `spellHoldHint`, `spellUnlockHint`, `spellLock: { locked, unlocked, locking, unlocking, open, opening, jammed }`.

Copy (EN / DE):
- `spellHoldHint`: "Hold to run" / "Halten zum Auslösen"
- `spellUnlockHint`: "Hold to unlock" / "Halten zum Aufsperren"
- `spellLock`: locked "Locked"/"Abgesperrt", unlocked "Unlocked"/"Aufgesperrt", locking "Locking…"/"Sperrt ab…", unlocking "Unlocking…"/"Sperrt auf…", open "Open"/"Offen", opening "Opening…"/"Öffnet…", jammed "Stuck"/"Klemmt"

- [ ] **Step 1: Write failing tests** in a new `describe('lock tiles')` and `describe('hold_to_run')`:
  - `unlocked lock: Unlocked, lit, tap calls lock.lock` → `callService('lock','lock',{entity_id})`.
  - `locked lock: short tap shows the unlock hint and calls nothing; 1000 ms hold calls lock.unlock` (999 ms + release: no call; hint text "Hold to unlock" visible after the tap).
  - `in-between and stuck states: tap never calls a service; jammed/unavailable open more-info` (parametrise locking, unlocking, opening, jammed, unavailable).
  - `hold_to_run: tap shows hint, 1000 ms hold runs the call-service once, 999 ms does not` with `{entity:'lock.opener', tap_action:{action:'call-service', service:'lock.open', data:{entity_id:'lock.opener'}}, hold_to_run:true, state_text:'Hold to open'}`; after a hold the following click does not run it again.
  - `hold_to_run: leaving mid-hold cancels; the arming class is set while held and cleared after`.
  - `rejects hold_to_run that is not a boolean`.
- [ ] **Step 2:** `cd frontend && npx vitest run test/arcane/spell-tile.test.ts` → new tests FAIL.
- [ ] **Step 3: Implement** in `spell-tile.ts`: `RUN_HOLD_MS = 1000`; `effective()` returns `'lock'` for `lock.*` without a tap_action; in `down()` a tile that needs a run-hold (hold_to_run, or a locked lock) starts a 1000 ms timer that runs the action and sets `_held`; `tap()` on such a tile shows the hint (`_hint = true`, cleared on the next state change or after 3 s) instead of running. Lit for locks = state not `locked`. State line for locks from `C.spellLock`. CSS: `.tile.arming` with a gold fill (`::after` scaleX 0→1 over 1s, reduced-motion: no transition).
- [ ] **Step 4:** vitest for the file → PASS; full `npx vitest run` and `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** `feat(cards): lock tiles and hold-to-run on the spell tile`.

### Task 2: Relative time for time entities

**Files:** same as Task 1.

**Interfaces:**
- Produces: `export function agoParts(ms: number): {key:'now'|'min'|'hour'|'day'|'day1', n?: number}` in `spell-tile.ts`; copy `spellAgo: { now, min, hour, day, day1, never }`.

Copy (EN / DE): now "just now"/"gerade eben", min "{n} min ago"/"vor {n} Min.", hour "{n} h ago"/"vor {n} Std.", day1 "1 day ago"/"vor 1 Tag", day "{n} days ago"/"vor {n} Tagen", never "never"/"noch nie".

Rules: < 1 min or negative → now; < 60 min → whole minutes (floor); < 24 h → whole hours; else whole days (1 → day1).

- [ ] **Step 1: Failing tests** `describe('time tiles')`:
  - `input_datetime with timestamp attribute reads 5 min ago and updates after a minute` (advance 60 s → "6 min ago").
  - `sensor with device_class timestamp reads 2 h ago`.
  - `unknown reads never; date-only input_datetime (no timestamp attr with time) reads a dash`.
  - `future stamp reads just now`.
  - `agoParts boundaries`: 59 s→now, 60 s→1 min, 59 min→min 59, 60 min→hour 1, 23 h→hour 23, 24 h→day1, 48 h→day 2.
  - Time tiles are never lit and default tap is more-info.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement**: time entity = `input_datetime` with `has_date && has_time` (epoch from `attributes.timestamp`, seconds) or `sensor` with `device_class === 'timestamp'` (Date.parse of state). A minute `setInterval` while connected and the tile shows a time (pattern of laundry.ts `_tick`).
- [ ] **Step 4:** vitest, tsc → clean.
- [ ] **Step 5: Commit** `feat(cards): spell tile shows how long ago a time entity was`.

### Task 3: Ring stamps in the door blueprints

**Files:**
- Modify: `blueprints/automation/cuest/doorbell_vibration.yaml`, `blueprints/automation/cuest/intercom_ring.yaml`, `docs/automations.md`
- Test: `bridge-tests/test_bp_door.py`

**Interfaces:** input `ring_stamp` (entity selector, domain `input_datetime`, default `""`), name "Ring stamp (optional)", description "A date-and-time helper set to now on every real ring, for dashboards. Empty = none."

- [ ] **Step 1: Failing tests**: `test_doorbell_ring_sets_the_stamp` (mock `input_datetime.set_datetime`; one call with `entity_id` and a `timestamp` within 1 s of now), `test_doorbell_slam_does_not_set_the_stamp`, `test_intercom_ring_sets_the_stamp`, `test_intercom_tap_does_not_set_the_stamp`, and existing tests without the input make no `set_datetime` call.
- [ ] **Step 2:** `.venv-bridge/bin/pytest bridge-tests/test_bp_door.py -q` → FAIL.
- [ ] **Step 3: Implement**: after the phone loop of a real ring, `if ring_stamp != ''` → `input_datetime.set_datetime` with `entity_id: ring_stamp`, `timestamp: "{{ now().timestamp() }}"`, `continue_on_error: true`. Docs: one line per blueprint.
- [ ] **Step 4:** full bridge tests + `bridge-tests/test_blueprints.py` → PASS.
- [ ] **Step 5: Commit** `feat(blueprints): door rings can stamp a date-time helper`.

### Task 4: Bundle, PR, rollout

- [ ] Rebuild bundle: `cd frontend && npm run build`; commit `custom_components/cuest/frontend/cuest-arcane.js`.
- [ ] Final whole-branch review (fresh reviewer), fix findings, push, draft PR.
- [ ] After the owner merges and updates through HACS + restart: save blueprints in HA, create the two `input_datetime` helpers, add `ring_stamp` to `cuest_tuerklingel` and `cuest_gegensprechanlage`, back up and save the Spells and Cuest Home dashboards (German labels, Eingang section, Küche heating hidden, duplicate scene removed).
