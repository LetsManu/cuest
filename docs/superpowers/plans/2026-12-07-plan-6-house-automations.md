# Cuest House Automations Implementation Plan (Plan 6)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship importable Home Assistant automation blueprints for everyday house routines. Each one works in plain Home Assistant (notifications, lights, heating) and turns chores into Cuest quests when Cuest is installed. The plan also adds the small Cuest pieces they need (`cuest.add_quest`, quest dedupe/expiry, a few sensor attributes).

**Architecture:** Blueprints live in `blueprints/automation/cuest/*.yaml`, with no hard-coded entity ids. Every Cuest step is gated on an optional "Cuest open quests sensor" input and runs with `continue_on_error: true`, so the plain-HA part always runs. Quests travel HA service `cuest.add_quest` → bridge `client.api("POST", "/api/quests")` → server `QuestService.open()`. A new `dedupeKey` (unique) and the title-join rule stop repeated triggers from piling up quests, and a new `expiresAt` makes quests that no longer matter disappear quietly (status `expired`). A pytest harness loads every blueprint through HA's own blueprint schema and automation config validation, then runs behaviour tests with mocked services.

**Tech Stack:** HA blueprints (automation domain, `homeassistant.min_version: "2024.10.0"`); server unchanged (Node 22, Fastify 5, zod 4, node:sqlite, vitest); bridge (Python, pytest-homeassistant-custom-component 0.13.316 in `.venv-bridge`, HA 2026.2.3 there; owner runs 2026.12).

**Spec:** `docs/superpowers/specs/2026-11-24-cuest-design.md` (no-shame rules §2.5, nudges §2.3, house celebrates, Pi load anti-goal §4, NAS/Docker §5) plus the blueprint list and constraints in this plan. Spec §2.9 lists "HA automations creating quests" as *considered but not chosen*. The owner has now chosen it, so Task 8 updates that line. Where this plan's Exact values differ from earlier plans, this plan wins.

**Builds on:** `main` at de93e1b (plans 1–5). Branch `feat/house-automations`.

**Out of scope (decided):** assigning a quest to one player (spec v1: shared quests, first claim, so `cuest.add_quest` has no player field and blueprints credit auto-completions via an optional `credit_person`); actionable notification buttons beyond the laundry *Done* button (added later at the owner's request; other taps open `/cuest`); TTS announcements; a sensor-based waste source (Abfall OÖ has no dates for the owner's address, so calendars only); deleting quests over the API (stale quests expire instead); the server image, NAS/Portainer compose and deploy docs (done separately, merged in PR #10 and #11).

## Global Constraints

- No shame (spec §2.5 + plan 5): user-facing strings (every `name`, `description`, `title`, `message` and quest `title` in blueprints, docs examples, new `strings.json` entries) never contain `overdue|late|failed|missed|penalty|broken|dead|offline|error|fault` (whole word, case-insensitive) and no emoji (`\p{Extended_Pictographic}`). Repeats get friendlier, never stricter.
- Every reminder is optional: with `notify_devices` empty no notification is sent; the rest of the blueprint still works.
- Quiet hours: every blueprint that notifies has `quiet_start` (default `"22:00:00"`) and `quiet_end` (default `"07:00:00"`). A reminder that falls inside them waits until `quiet_end` (laundry, airing) or is skipped (all others). Smoke alarm ignores quiet hours.
- Nudge caps: a repeating reminder runs inside one automation run (`mode: single`, `max_exceeded: silent`) with `repeat` bounded by `max_reminders`. Blueprints that can re-trigger on the same day also check `this.attributes.last_triggered` against `min_hours_between`.
- Local only: no cloud services and no internet calls added by Cuest. Notifications use the Companion app `notify.mobile_app_*` services.
- Pi load: no template **trigger** iterates `states` / `states.<domain>`. Whole-house scans (device care) run only inside the actions of a once-a-day time-triggered run.
- Blueprints are generic: no literal entity id or device id anywhere (only `!input` values or templates). Name starts with `"Cuest - "`. `source_url: https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/<file>`. `homeassistant: min_version: "2024.10.0"`. New-style keys only: `triggers:` / `conditions:` / `actions:`, `trigger:` / `action:`. Every input has `name`, `description` and `selector`. Optional inputs have `default`.
- Cuest gate: Cuest steps run only when `use_cuest` is true, i.e. `{{ cuest_sensor != '' and has_value(cuest_sensor) and state_attr(cuest_sensor, 'stats_day') is not none }}` (final review I1: `stats_day` is missing with an older bridge and `None` with an older server, so the Cuest steps are skipped there; the same text in every blueprint with a `cuest_sensor` input, checked by `test_cuest_gate_is_shared`). Every `action: cuest.*` step carries `continue_on_error: true`, so an unreachable Cuest never stops the plain-HA part.
- Phone service from a device: `notify.mobile_app_{{ device_attr(d, 'name') | slugify }}` inside `repeat: for_each: "{{ notify_devices }}"`. Notifications of one blueprint run share `data.tag` and are cleared with `message: clear_notification` when the reminder ends.
- Wording inputs: each notification text and quest title is an input in a collapsed section `wording` (default = the Copy table), and placeholders like `{room}` are filled with Jinja `replace`. Docs show German examples.
- Server, bridge and protocol changes are additive. Snapshot readers ignore unknown keys. Existing API behaviour without the new fields is unchanged.

## Exact values

**`cuest.add_quest` (bridge service)**

| Field | Type / validation | Default |
|---|---|---|
| `title` | string, stripped, 1–120 chars | required |
| `minutes` | int 1–240 | 5 |
| `xp` | int 0–200 | 20 |
| `energy` | `low` \| `medium` \| `high` | `low` |
| `dedupe_key` | string, stripped, cut to 200 (final review M5: clamped, never rejected) | none |
| `expires` | datetime; naive = HA local time zone; must be in the future (else `ServiceValidationError` key `expires_in_past`) | none |

Response (`SupportsResponse.OPTIONAL`): `{ "quest_id": str, "title": str, "created": bool }`. Server 201 → `created: true`; 200 → `false`; 400 → `ServiceValidationError` key `invalid_quest`; other ≥ 400 → `HomeAssistantError` key `action_failed`; transport → `not_connected`. Before the request: a last snapshot without `stats` (a server older than this plan) → `HomeAssistantError` key `server_too_old`; no snapshot yet → `not_connected` (final review I1).
`complete_quest` / `start_quest` gain optional `dedupe_key`: an exact match, or a prefix when it ends in `*` (`waste:*`). Either way the newest live quest (by `createdAt`) wins.

**Server API and rules**

| Item | Value |
|---|---|
| `POST /api/quests` body additions | `dedupeKey?: string` (1–200), `expiresAt?: string` (ISO with offset, `z.iso.datetime({ offset: true })`) |
| Responses | 201 new quest; 200 existing quest (dedupe/title join); 400 `{ error: 'invalid', message: 'expiresAt must be in the future' }` when `expiresAt <= now` |
| Dedupe rule 1 | key known (any status, ever) → return that quest, nothing changes |
| Dedupe rule 2 (title join) | keyed add, a **live** (`open`/`active`/`whenever`) quest has the same title (`trim()` + `toLocaleLowerCase()`, compared in JS) → return it; set its `dedupeKey` if it had none |
| Dedupe rule 3 (rule/recurring side) | `open({ templateId })` with no live quest of that template, but a live **keyed** quest (dedupeKey ≠ null, templateId null) with the same title exists → set its `templateId`, return it, `created: false`, no `quest:opened` |
| Expiry | `sweep(now)` first moves live quests with `expiresAt <= now` to status `expired` (emits `quest:expired`), then runs the existing whenever transitions; expired quests are never in snapshots, nudges or the dice |
| Migration 10 | `ALTER TABLE quests ADD COLUMN dedupe_key TEXT; ALTER TABLE quests ADD COLUMN expires_at TEXT; CREATE UNIQUE INDEX quests_dedupe_key ON quests(dedupe_key) WHERE dedupe_key IS NOT NULL;` |
| Snapshot quest | + `dedupeKey: string \| null`, `expiresAt: string \| null` |
| Snapshot root | + `stats: { day: 'YYYY-MM-DD', doneToday: number, week: 'YYYY-Www', doneWeek: number, xpWeek: number }`: local day/ISO week in `CUEST_TZ`, all players; `done*` count `quest_done` ledger rows; `xpWeek` sums xp of `quest_done` + `sprint` rows |
| Events | `cuest_quest_opened` and `cuest_quest_done` data + `dedupe_key` (string or null) |

**`sensor.cuest_open_quests` attributes (added; `quests` unchanged)**: `quest_keys` (dedupe keys of all live quests in the snapshot, nulls dropped), `quest_of_day` (title of the snapshot's `questOfDay` if it is live, else `null`), `done_today`, `done_week`, `xp_week`, `stats_day` (from `stats`; `0`/`null` when absent).

**Common blueprint inputs (same names everywhere)**

| Input | Selector | Default |
|---|---|---|
| `notify_devices` | `device: { integration: mobile_app, multiple: true }` | `[]` |
| `quiet_start` / `quiet_end` | `time` | `"22:00:00"` / `"07:00:00"` |
| `cuest_sensor` | `entity: { filter: { integration: cuest, domain: sensor } }` | `""` |
| `credit_person` | `entity: { domain: person }` | `""` (Cuest credits the first player) |

Quiet test (variables block):
```
{% set n = now().strftime('%H:%M:%S') %}
{{ (quiet_start < quiet_end and quiet_start <= n < quiet_end)
   or (quiet_start > quiet_end and (n >= quiet_start or n < quiet_end)) }}
```

**Blueprints**

| # | File | Trigger / key defaults | Cuest quest (title · min · XP · energy · key · expires) |
|---|---|---|---|
| 1 | `waste_pickup_reminder.yaml` | `calendar` (calendar entity, required); `include_types` (text list, empty = all summaries); `evening_time` `"18:00:00"`; `morning_reminder` false, `morning_time` `"07:30:00"` (F4; was 06:30, inside the default quiet hours); `keep_days` 2 (0–7); `and_word` `"and"` | "Carry out {types}" · 5 · 15 · low · `waste:{calendar}:{pickup YYYY-MM-DD}` · local midnight that starts day pickup + `keep_days` + 1 |
| 2 | `laundry_done_reminder.yaml` | `done_entity` (sensor/binary_sensor); `done_states` `["on","end","finished","complete","ende","fertig"]` (normalised `lower`, spaces → `_`); `stop_entity` + `stop_states` optional; `door_sensor` optional; `repeat_minutes` 30; `max_reminders` 3; `appliance_name` `"washer"` | "Hang up the laundry" · 5 · 30 · low · `laundry:{done_entity}:{finish time %Y-%m-%dT%H:%M}` · none (Cuest's whenever pool) |
| 3 | `window_open_pause_heating.yaml` | `windows` (binary_sensor, multiple); `climates` (multiple); `room_name`; `open_delay` 1 min; `close_delay` 30 s; `pause_mode` `off` \| `frost` (default `off`); `frost_temperature` 7; `fallback_hvac_mode` `heat`; `fallback_temperature` 20; `still_open_notify_after` 0 min (0 = never); `recover_hours` 6 | none |
| 4 | `airing_reminder.yaml` | `room_name`; `humidity_sensor` (required); `humidity_threshold` 65; `co2_sensor` optional, `co2_threshold` 1200; `windows` optional; `airing_minutes` 5; `repeat_minutes` 45; `max_reminders` 2; `min_hours_between` 6; trigger holds 10 min | "Air the {room} for 5 minutes" · 5 · 10 · low · `airing:{room slug}:{%Y-%m-%dT%H}` · now + 6 h; auto-completes after a window is open ≥ `airing_minutes` |
| 5a | `vacuum_when_away.yaml` | `vacuum`; `persons` (multiple); `away_delay` 10 min; `days` all; `weekend_start` `"10:00:00"`; `min_hours_between` 20; `return_on_arrival` false | none |
| 5b | `vacuum_care.yaml` | `vacuum`; `attention_sensors` (binary_sensor multiple, on = needs a hand, held 5 min); `consumable_sensors` (sensor multiple) below `consumable_threshold` 10 | item: "Robot care: {item}" · 5 · 15 · low · `vacuum:{entity}:{%G-W%V}`; vacuum state `error` 5 min: "Rescue the robot vacuum" · 2 · 15 · low · `vacuum:{vacuum}:error:{last_changed %Y-%m-%dT%H:%M}` |
| 6 | `leaving_home.yaml` | `persons`; `away_delay` 5 min; `lights` (light multiple); `also_off` (switch/media_player multiple, optional); `windows` optional | none |
| 7 | `evening_wind_down.yaml` | `time` `"21:30:00"`; `days` all; `persons` optional (only if someone is home); `lights`, `brightness_pct` 40, `color_temp_kelvin` 2700, `transition` 300 s; `scene` optional; `tidy_quest` true | "Quick evening tidy: 5 things back" · 2 · 10 · low · `winddown:{date}` · next local midnight |
| 8 | `smoke_alarm.yaml` | `smoke_sensors` (binary_sensor multiple: smoke/gas/carbon_monoxide); `lights`; `media_players` optional; `siren` optional; clear after all off 1 min | never (alarms are not games) |
| 9 | `device_care_digest.yaml` | `time` `"10:00:00"`; `battery_threshold` 20; `include_problems` true; `include_temperatures` true; `exclude` (entity multiple); `exclude_text` (text list, substring of entity id) | per item, Plan 5 copy and XP: critical battery (≤ 5 %) "Change the {name} battery" 5/30, low battery "Charge or change the {name} battery" 5/5, problem "Check {name}" 10/20, temperature "Check the {name} sensor" 5/10 (minutes/XP), energy low, key `care:{kind}:{entity}:{%G-W%V}`, no expiry |
| 10 | `daily_quest_nudge.yaml` (Cuest only) | `cuest_sensor` required; `morning_time` `"08:30:00"`; `evening_time` `"19:30:00"`; `evening_nudge` true; `skip_when_empty` true | none (reads sensors) |
| 11 | `weekly_recap.yaml` (Cuest only) | `cuest_sensor` required; `level_sensor` optional (`integration: cuest`); weekday Sunday, `time` `"19:00:00"` | none |
| – | `nfc_complete_quest.yaml` (update) | `quest_title` now optional (default `""`), new `quest_key` (default `""`), new `credit_person` | completes by key when set, else by title |
| – | `button_complete_quest.yaml` (new) | `button` (`input_button`/`button`/`event`); `quest_title`; `quest_key`; `credit_person` | as NFC |

Device-care detection (same thresholds as Plan 5): battery = `sensor` with `device_class: battery`, unit `%`, numeric ≤ threshold, or `binary_sensor` battery `on`. Problem = `binary_sensor` `device_class: problem` `on`, **and** `sensor` whose `device_class` attribute is `problem` with state `on`. Impossible temperature = `sensor` `device_class: temperature`, value in °C (°F converted) < −50 or > 100, dropped when the same device already has a battery item. Entities that are `unavailable`/`unknown` are skipped.

**Copy (defaults; `{…}` placeholders)**

| Blueprint | Title | Message(s) |
|---|---|---|
| Waste | "Bins tomorrow" / morning "Pickup today" | "Tomorrow: {types}. Tonight is a good time to put them out." / "{types} today. If they're out already, all done." |
| Laundry | "Laundry is done" | first "The {appliance} finished. Hanging it up now keeps it fresh."; repeat "The laundry is still waiting. Even 2 minutes counts." |
| Heating | "Window open" | "The {room} window is open, so its heating is resting. It picks up again when the window closes." |
| Airing | "Fresh air" | first "The {room} air is a bit heavy ({reading}). 5 minutes with the window open helps."; repeat "Fresh air for the {room} whenever it suits you." (`{reading}` = "68 %" or "1350 ppm") |
| Vacuum away | "Robot is cleaning" | "The robot is cleaning while you're out." |
| Vacuum care | "Robot care" | "{item} needs a hand." / error "The robot vacuum is stuck and would like some help." |
| Leaving | "Everyone left" | "Lights are off. Still open: {windows}." (sent only when a window is open) |
| Wind-down | "Wind-down" | "The lights are getting cozy. Time to slow down." |
| Smoke | "Smoke alarm" / "All clear" | "Smoke detected: {sensors}. Lights are on full. Check the house and get safe." / "{sensors} stopped. All clear." |
| Device care | "Device care" | "{n} small things for your devices: {items}." (items joined "; ") |
| Daily | "Quest of the day" / "One small quest?" | "{quest} gives triple XP today." · no quest of the day "{n} quests are waiting. Pick any, even a tiny one." / "Still time for one small quest today: {quest}. Just 2 minutes counts." |
| Weekly | "Your week" | "This week: {quests} quests and {xp} XP. {hero}" (`{hero}` = "{name} is level {level}." or ""); zero quests "A quiet week. Rest counts too." |

Lists join as "A, B {and_word} C"; one item has no joiner.

## Review Focus

1. **HA restarts or the automation reloads while a run waits.** The window blueprint has switched heating off and would never restore it; the laundry loop is lost. Expected: heating comes back after the windows close (recovery on `homeassistant` start, within `recover_hours`) and nothing turns heating on in summer. → Task 5 tests `test_restart_recovery_*`.
2. **Cuest is absent, not connected, or its sensor is unavailable.** Expected: the plain-HA part (notifications, lights, heating) runs unchanged and no `ServiceNotFound` stops the run. → the harness's `mock_cuest(raise_exception=HomeAssistantError(...))` and the "no `cuest_sensor`" case, asserted in every blueprint test module (Tasks 3–8).
3. **Duplicate quests.** Causes: an evening plus a morning reminder for the same pickup; Cuest's washer auto-detect quest and the laundry blueprint firing in the same second, in either order; a device fault that lasts for days; two waste automations for two calendars. Expected: one live quest per chore. → Task 1 tests (rules 1–3, both orders) and the Task 4/7 blueprint tests (second call returns `created: false`).
4. **Time zones and quiet hours.** Quiet hours span midnight (22:00–07:00); a washer finishes at 23:30; DST change night; a naive `expires` from a template must be read as Europe/Vienna, not UTC; "today" and "this week" stats follow `CUEST_TZ`. → Task 2 (`expires` tz), Task 1 (`houseStats` around midnight and Sunday/Monday), Task 4 (`test_laundry_quiet_hours_waits_until_morning`).
5. **Odd entity data.** No events tomorrow; summaries with umlauts and trailing spaces; an all-day event that ends the next day; humidity `unavailable`; battery `unknown`; a problem flag stored as a `sensor` attribute; a `-327.68` temperature beside a 0 % battery; optional entity inputs left empty in triggers. Expected: no message about "None" or "unknown", no crash, and empty optional inputs validate. → the harness "minimal inputs" validation (Task 3) and each blueprint task's tests.

---

### Task 1: Server — quest dedupe keys, expiry, title join and house stats

**Files:**
- Modify: `server/src/db/migrate.ts` (migration 10), `server/src/domain/types.ts`, `server/src/repos/quests.ts`, `server/src/repos/ledger.ts`, `server/src/services/quests.ts`, `server/src/routes/quests.ts`, `server/src/bus.ts`, `server/src/bridge/protocol.ts`, `server/src/services/publisher.ts`, `server/src/services/nudges.ts` (clear on `quest:expired`), `server/src/engine.ts` (pass `ledger`, `tz` to Publisher), `docs/bridge-protocol.md`
- Create: `server/src/services/stats.ts`
- Test: `server/test/quests.test.ts`, `server/test/api.test.ts`, `server/test/publisher.test.ts`, `server/test/nudges.test.ts`, `server/test/stats.test.ts` (new), `server/test/repos.test.ts`

**Interfaces:**
- Produces:
  - `QuestStatus = 'open' | 'active' | 'done' | 'whenever' | 'expired'`; `Quest.dedupeKey?: string | null`, `Quest.expiresAt?: string | null`; `OpenInput.dedupeKey?: string`, `OpenInput.expiresAt?: string`.
  - `QuestsRepo.findByDedupeKey(key: string): Quest | null`; `QuestsRepo.findLiveByTitle(title: string, opts?: { keyedOnly?: boolean }): Quest | null` (oldest match; title compare in JS per Exact values).
  - `QuestService.open(input): { quest: Quest; created: boolean }` implementing dedupe rules 1–3; `sweep(now)` expiry first.
  - `BusEvents['quest:expired']: Quest`.
  - `LedgerRepo.listSince(fromIso: string): LedgerEntry[]` (`at >= fromIso`, ordered).
  - `interface HouseStats { day: string; doneToday: number; week: string; doneWeek: number; xpWeek: number }`; `houseStats(entries: LedgerEntry[], now: Date, tz: string): HouseStats` (uses `localDate`, `isoWeek` from `clock.ts`; the caller passes entries since `now − 8 days`).
  - Snapshot and event fields per Exact values (`snapshotQuest`, `snapshotMsg.stats`, events `dedupe_key`).

- [ ] **Step 1: Write the failing tests:**
  - `quests.test.ts`: open with `dedupeKey: 'waste:cal:2026-12-09'` twice → second `created: false`, same id, one row; after `done`, a third open with the same key → still that quest, `created: false`. Rule 2: a live manual quest "Hang up the laundry" + keyed open "hang up the LAUNDRY " → joins it and sets its key; a done quest with the same title does not join (creates). Rule 3 both orders: template open then keyed open → one quest; keyed open then template open → one quest, now carrying `templateId`, and no second `quest:opened` emitted. `expiresAt` 1 min ahead + `sweep(now + 2 min)` → status `expired`, `quest:expired` emitted once, quest not in `listVisible()`; a `whenever` quest expires too; quests without `expiresAt` are untouched. Umlaut titles: "Küche lüften" vs "KÜCHE LÜFTEN" join.
  - `api.test.ts`: POST with key → 201, repeat → 200 with the same `id`; `expiresAt: '2020-01-01T00:00:00Z'` → 400 with message `expiresAt must be in the future`; `expiresAt` without offset → 400; body without new fields behaves as before (201, `xp` default 20).
  - `repos.test.ts`: migration 10 applied (`dedupe_key`, `expires_at` columns); inserting two rows with the same non-null key throws; two null keys are fine.
  - `stats.test.ts` (tz `Europe/Vienna`): rows at 2026-12-06T22:59:00Z (local Sunday 23:59) and 2026-12-06T23:01:00Z (Monday 00:01) with now Monday 2026-12-07T10:00Z → `day '2026-12-07'`, `doneToday 1`, `week '2026-W50'`, `doneWeek 1`; `sprint` rows add to `xpWeek` but not to `done*`; `purchase` rows ignored; no rows → zeros.
  - `publisher.test.ts`: the snapshot quest has `dedupeKey`/`expiresAt` (null for plain quests), the root has `stats`; `cuest_quest_opened` and `cuest_quest_done` data carry `dedupe_key`; `quest:expired` publishes a snapshot without that quest and fires no HA event.
  - `nudges.test.ts`: `quest:expired` on a templated quest with notify on → `clear_notification` for its tag.
- [ ] **Step 2: RED:** `npm test -w server -- test/quests.test.ts test/api.test.ts test/stats.test.ts test/publisher.test.ts test/nudges.test.ts test/repos.test.ts` → FAIL.
- [ ] **Step 3: Implement.** Route maps `created` to 201/200. `bridge-protocol.md` documents the new snapshot keys, the event field and the `expired` status (never sent).
- [ ] **Step 4: GREEN:** `npm run typecheck && npm test` (root) → all pass.
- [ ] **Step 5: Commit**

```bash
git add server docs/bridge-protocol.md
git commit -m "feat(server): quest dedupe keys, quiet expiry, title join with rule quests, house stats in snapshot"
```

### Task 2: Bridge — `cuest.add_quest`, complete by key, sensor attributes

**Files:**
- Modify: `custom_components/cuest/const.py` (`SERVICE_ADD_QUEST = "add_quest"`), `services.py`, `services.yaml`, `coordinator.py`, `sensor.py`, `strings.json` and `translations/en.json` (identical: service `add_quest` with field names/descriptions; `dedupe_key` on complete/start; exceptions `invalid_quest` "Cuest could not take this quest. Check the title and numbers." and `expires_in_past` "The end time is already over. Pick a time in the future.")
- Test: `bridge-tests/test_services.py`, `bridge-tests/test_entities.py`

**Interfaces:**
- Consumes: Task 1 API and snapshot fields.
- Produces:
  - `CuestData.async_add_quest(body: dict) -> tuple[int, Any]` (raises `HomeAssistantError` `not_connected` on `CuestNotConnected`/`TimeoutError`); `CuestData.quest_by_key(key: str) -> dict | None`; `CuestData.stats: dict` and `CuestData.quest_of_day_id: str | None` (kept from the snapshot; missing → `{}` / `None`).
  - Service `cuest.add_quest` per Exact values, registered with `supports_response=SupportsResponse.OPTIONAL`. Body sent: `{ title, minutes, xp, energy }` + `dedupeKey` / `expiresAt` (`dt_util.as_utc(...).isoformat()`) only when given. Removed together with the other services on unload.
  - `complete_quest` / `start_quest`: lookup order `quest_id`, then `dedupe_key`, then `template_title`.
  - Sensor attributes per Exact values.

- [ ] **Step 1: Write the failing tests:**
  - `test_add_quest_sends_body_and_returns_response`: `api_result = (201, {"id": "q9", "title": "Carry out Biotonne"})`; call with `title`, `xp: 15`, `dedupe_key: "waste:x:2026-12-09"`, `expires: "2026-12-12 00:00:00"` (naive) under HA time zone `Europe/Vienna` with `freezer` at 2026-12-08 12:00 local, `return_response=True` → `api_calls == [("POST", "/api/quests", {"title": "Carry out Biotonne", "minutes": 5, "xp": 15, "energy": "low", "dedupeKey": "waste:x:2026-12-09", "expiresAt": "2026-12-11T23:00:00+00:00"})]`, response `{"quest_id": "q9", "title": "Carry out Biotonne", "created": True}`; status 200 → `created: False`.
  - `test_add_quest_validation`: empty title, `minutes: 0`, `xp: 500`, `energy: "huge"` → `vol.Invalid` / `ServiceValidationError`, no API call; `expires` in the past → `ServiceValidationError` key `expires_in_past`; server 400 → key `invalid_quest`; 500 → `HomeAssistantError` key `action_failed`; client raising `CuestNotConnected` → key `not_connected`.
  - `test_add_quest_without_response`: called without `return_response` → no error.
  - `test_complete_by_dedupe_key_exact_and_prefix`: snapshot quests with `dedupeKey` `waste:a:2026-12-02` (older) and `waste:a:2026-12-09` (newer) → `dedupe_key: "waste:*"` completes the newer one; exact key completes that one; unknown key → `quest_not_found`.
  - `test_open_quests_attributes`: snapshot with keys, `questOfDay` pointing at a live quest, and `stats` → attributes `quest_keys`, `quest_of_day` (title), `done_today`, `done_week`, `xp_week`, `stats_day`; a snapshot without `stats` → zeros/None; `questOfDay` not among live quests → `None`.
  - Every new user-facing string in `strings.json` passes the no-shame regex.
- [ ] **Step 2: RED:** `.venv-bridge/bin/pytest bridge-tests/test_services.py bridge-tests/test_entities.py -q` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: GREEN:** `.venv-bridge/bin/pytest -q` → all pass.
- [ ] **Step 5: Commit**

```bash
git add custom_components/cuest bridge-tests/test_services.py bridge-tests/test_entities.py
git commit -m "feat(bridge): cuest.add_quest service, complete quests by dedupe key, stats on the open quests sensor"
```

### Task 3: Blueprint test harness, quest-completion blueprints, automations doc

**Files:**
- Create: `bridge-tests/blueprint_harness.py`, `bridge-tests/test_blueprints.py`, `bridge-tests/test_bp_complete.py`, `blueprints/automation/cuest/button_complete_quest.yaml`, `docs/automations.md`
- Modify: `blueprints/automation/cuest/nfc_complete_quest.yaml` (add `homeassistant.min_version`, `quest_key`, `credit_person`; `quest_title` default `""`; complete by key if set, else by title; existing automations keep working), `docs/install-home-assistant.md` (NFC section: link to `docs/automations.md`)

**Interfaces:**
- Produces (`blueprint_harness.py`):
  - `BLUEPRINT_DIR: Path`; `blueprint_files() -> list[str]` (sorted file names).
  - `EXAMPLES: dict[str, dict[str, dict]]` = file → `{"minimal": {...required inputs only}, "full": {...every input}}`. Each blueprint task adds its entry.
  - `async def install_blueprints(hass) -> None` (sets `hass.config.config_dir` to a `tmp_path` and copies the folder to `blueprints/automation/cuest/`; use the fixture `blueprints(hass, tmp_path)`).
  - `async def add_automation(hass, file: str, inputs: dict, alias: str = "t") -> str`: sets up/reloads `automation` with `use_blueprint`, asserts the entity state is `on`, returns its entity id.
  - `def mock_phone(hass, name: str = "Test Phone") -> tuple[str, list[ServiceCall]]`: a `mobile_app` `MockConfigEntry` + device → (device_id, calls of `notify.mobile_app_test_phone`).
  - `def mock_cuest(hass, created: bool = True, raise_exception: Exception | None = None) -> dict[str, list[ServiceCall]]`: sets `sensor.cuest_open_quests` (state `0`, attributes `quests: []`, `quest_keys: []`, `quest_of_day: None`, `done_today: 0`, `done_week: 0`, `xp_week: 0`, `stats_day: <today>`), mocks `cuest.add_quest` (OPTIONAL response `{"quest_id": "q1", "title": <title>, "created": created}`), `cuest.complete_quest` and `cuest.start_quest`; returns calls by service name.
  - `async def at(hass, freezer, local: str) -> None`: moves time to the `Europe/Vienna` local timestamp and fires `async_fire_time_changed`.
  - `walk_copy(data) -> list[str]`: every string under keys `name`, `description`, `title`, `message`.
- `docs/automations.md`: intro (import → create automation → fill inputs; what "with Cuest" adds; quiet hours and reminder caps; the `cuest_sensor` input), then one section per blueprint, in Blueprints table order, with the import URL, a My Home Assistant badge `https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=<url-encoded import URL>`, "Without Cuest" / "With Cuest" behaviour, the input table, and an "Example inputs" line. Example ids are fine; person and phone names are placeholders (`person.you`, "Your iPhone").

- [ ] **Step 1: Write the failing tests:**
  - `test_blueprints.py` (parametrized over `blueprint_files()`):
    - `test_schema`: `Blueprint(load_yaml_dict(path), expected_domain="automation", schema=AUTOMATION_BLUEPRINT_SCHEMA)` (from `homeassistant.components.automation.config`) raises nothing; metadata name starts with `"Cuest - "`; `source_url` and `min_version` per Global Constraints; every input (including those inside sections) has `name`, `description`, `selector`.
    - `test_no_literal_entity_ids`: no value under `entity_id` / `entity` / `device_id` / `target` keys is a plain string without `{{` (`!input` objects are fine).
    - `test_copy_is_kind`: `walk_copy` strings fail the no-shame regex and have no emoji.
    - `test_cuest_actions_are_guarded`: every action dict whose `action` starts with `cuest.` has `continue_on_error: true`; every file calling `cuest.add_quest` has the `cuest_sensor` input; every file with `notify_devices` has `quiet_start` and `quiet_end`.
    - `test_examples_validate` (file × `minimal`/`full`): `async_validate_config_item(hass, "x", {"use_blueprint": {"path": f"cuest/{file}", "input": inputs}})` → `validation_status == "ok"`; and `set(EXAMPLES) == set(blueprint_files())`.
    - `test_docs_list_every_blueprint`: `docs/automations.md` contains each import URL and each badge URL.
  - `test_bp_complete.py`: NFC with `quest_title` only → `cuest.complete_quest {template_title}` (old behaviour); with `quest_key: "waste:*"` → `{dedupe_key: "waste:*"}`; with `credit_person` → `person` passed. Button: an `input_button` press → same calls; a change from `unavailable` → no call; cuest raising `HomeAssistantError` → the automation stays `on`, the error is logged and nothing is raised.
- [ ] **Step 2: RED:** `.venv-bridge/bin/pytest bridge-tests/test_blueprints.py bridge-tests/test_bp_complete.py -q` → FAIL.
- [ ] **Step 3: Implement** the harness, both blueprints and the doc skeleton with their two sections.
- [ ] **Step 4: GREEN:** `.venv-bridge/bin/pytest -q` → all pass.
- [ ] **Step 5: Commit**

```bash
git add bridge-tests/blueprint_harness.py bridge-tests/test_blueprints.py bridge-tests/test_bp_complete.py blueprints/automation/cuest docs/automations.md docs/install-home-assistant.md
git commit -m "test(blueprints): HA validation harness; NFC and button blueprints complete quests by key"
```

### Task 4: Waste pickup and laundry blueprints

**Files:**
- Create: `blueprints/automation/cuest/waste_pickup_reminder.yaml`, `blueprints/automation/cuest/laundry_done_reminder.yaml`, `bridge-tests/test_bp_waste.py`, `bridge-tests/test_bp_laundry.py`
- Modify: `bridge-tests/blueprint_harness.py` (`EXAMPLES`), `docs/automations.md` (two sections)

**Interfaces:**
- Consumes: Task 3 harness; Task 2 `cuest.add_quest` and `quest_keys`.
- Waste: time triggers `evening_time` (id `evening`) and `morning_time` (id `morning`, active only with `morning_reminder`). `calendar.get_events` on `calendar` for the target day (evening: tomorrow 00:00 → +1 day; morning: today) into `response_variable`. Types = unique summaries of events whose **start date** equals the target day, stripped, filtered by `include_types` (case-insensitive exact), sorted in `include_types` order (else alphabetically), joined per Copy. No types → nothing at all. Evening: notify + (Cuest) `add_quest` with title, key and expires per the Blueprints table. Morning: notify only; with Cuest, only if the evening key is still in `quest_keys` (bins not done yet); without Cuest, always.
- Laundry: template trigger (with `trigger_variables`) when the normalised `done_entity` state enters `done_states`. Run: (Cuest) `add_quest` right away (the server's title join merges it with Cuest's own washer quest; see docs). Then repeat up to `max_reminders`: wait out quiet hours (`wait_template` until not quiet, while still waiting), notify (first or repeat copy, tag `cuest-laundry-<slug>`), then `wait_for_trigger` (stop conditions below) with timeout `repeat_minutes`. Stop conditions: `door_sensor` → `on`; `done_entity` leaves `done_states`; `stop_entity` enters `stop_states`; event `cuest_quest_done` whose `dedupe_key` is this run's key or whose `title` equals the quest title. On stop → `clear_notification`.

- [ ] **Step 1: Write the failing tests** (time zone `Europe/Vienna`; calendar mocked as `calendar.get_events` with `SupportsResponse.ONLY` returning `{"calendar.muell": {"events": [...]}}`):
  - `test_waste_evening_names_bins`: events tomorrow "Biotonne" and "Papiertonne " (all-day `start: "2026-12-09"`, `end: "2026-12-10"`) at 2026-12-08 18:00 → one notify, title "Bins tomorrow", message "Tomorrow: Biotonne and Papiertonne. Tonight is a good time to put them out."; `add_quest` `{title: "Carry out Biotonne and Papiertonne", minutes: 5, xp: 15, energy: "low", dedupe_key: "waste:calendar.muell:2026-12-09", expires: <2026-12-12T00:00 local>}`.
  - `test_waste_german_wording`: `and_word: "und"`, message input "Morgen: {types}." → "Morgen: Biotonne und Papiertonne."
  - `test_waste_include_types`: `include_types: ["Restmüll", "Biotonne"]` with events Restmüll, Biotonne, Gelber Sack → "Restmüll and Biotonne" in that order; three types → "Restmüll, Biotonne and Gelber Sack" without a filter (alphabetical: "Biotonne, Gelber Sack and Restmüll").
  - `test_waste_no_events_no_message` (and a multi-day event starting today is not "tomorrow").
  - `test_waste_morning_only_if_quest_open`: `morning_reminder: true`; key in `quest_keys` → "Pickup today" message; key missing (done) → no message; without `cuest_sensor` → message.
  - `test_waste_without_cuest` / `test_waste_cuest_down`: no `cuest_sensor` → notify only, no `add_quest`; `mock_cuest(raise_exception=HomeAssistantError("not connected"))` → notify still sent.
  - `test_laundry_reminds_until_door_opens`: `done_entity` binary_sensor `off → on` at 10:00 → `add_quest` `{title: "Hang up the laundry", minutes: 5, xp: 30, energy: "low", dedupe_key: "laundry:binary_sensor.washer_done:2026-12-08T10:00"}` + first message; +30 min → repeat message; door `on` → `clear_notification`, no more messages after +60 min.
  - `test_laundry_caps_reminders`: nothing changes for 3 h → exactly 3 messages.
  - `test_laundry_state_text_normalised`: sensor `"-" → "Ende"` triggers with default `done_states`; `"Ende" → "-"` stops.
  - `test_laundry_quiet_hours_waits_until_morning`: done at 23:30 → no message until 07:00, then the first message.
  - `test_laundry_stops_on_cuest_done_event`: firing `cuest_quest_done` with the run's `dedupe_key` → cleared, no more messages.
  - Add `EXAMPLES` entries for both files (minimal = required inputs only).
- [ ] **Step 2: RED:** `.venv-bridge/bin/pytest bridge-tests/test_bp_waste.py bridge-tests/test_bp_laundry.py bridge-tests/test_blueprints.py -q` → FAIL.
- [ ] **Step 3: Implement** both blueprints and the two doc sections. The laundry section explains the washer rule: "If you also ticked the washer in Cuest's *Devices found*, both create the same quest 'Hang up the laundry' and Cuest keeps one. Cuest would then also send its own reminders. Use either Cuest's washer reminder or this blueprint's notifications, not both." The waste section covers Local Calendar (ICS import) and Waste Collection Schedule calendars, plus a German wording example.
- [ ] **Step 4: GREEN:** `.venv-bridge/bin/pytest -q` → all pass.
- [ ] **Step 5: Commit**

```bash
git add blueprints/automation/cuest bridge-tests docs/automations.md
git commit -m "feat(blueprints): waste pickup and laundry reminders with Cuest quests"
```

### Task 5: Window-open heating pause and airing reminder blueprints

**Files:**
- Create: `blueprints/automation/cuest/window_open_pause_heating.yaml`, `blueprints/automation/cuest/airing_reminder.yaml`, `bridge-tests/test_bp_heating.py`, `bridge-tests/test_bp_airing.py`
- Modify: `bridge-tests/blueprint_harness.py` (`EXAMPLES`), `docs/automations.md`

**Interfaces:**
- Heating: trigger = any window `on` for `open_delay` (id `open`), plus `homeassistant` start (id `start`). Condition for `open`: at least one climate is not `off` and not `unavailable`. Run: `saved` = list of `{entity, mode, temp}` for those climates; pause (`off` → `climate.set_hvac_mode off`; `frost` → `climate.set_temperature` to `frost_temperature`); optional notify after `still_open_notify_after` while still open (once); `wait_for_trigger` all windows off for `close_delay` (template trigger); restore each saved climate (mode, then temperature when `frost`). `start` path: only if all windows are off and `this.attributes.last_triggered` is within `recover_hours`; then climates in `off` (mode `off`) or at `frost_temperature` (mode `frost`) go to `fallback_hvac_mode` / `fallback_temperature`. `mode: single`.
- Airing: triggers: `numeric_state` humidity above threshold for 10 min; template CO2 trigger (works when `co2_sensor` is empty). Conditions: humidity/CO2 readings are numeric; no window open; `last_triggered` older than `min_hours_between` (or none). Run: (Cuest) `add_quest` (Blueprints table); repeat ≤ `max_reminders`: wait out quiet hours, notify, then `wait_for_trigger` (a window `on` for `airing_minutes` → `complete_quest {dedupe_key, person?}` + clear + stop; reading below threshold − 5 for 10 min → clear + stop) with timeout `repeat_minutes`. `{reading}` uses the reading that triggered (humidity "%" rounded to whole numbers, CO2 "ppm").

- [ ] **Step 1: Write the failing tests** (climates as states set directly; `climate.set_hvac_mode` / `climate.set_temperature` mocked):
  - `test_window_pauses_and_restores`: climate A `heat` 21 °C, climate B `off`; window `on` → nothing at +30 s; at +1 min → `set_hvac_mode off` for A only; window `off` for 30 s → `set_hvac_mode heat` for A only.
  - `test_frost_mode`: `pause_mode: frost` → `set_temperature 7` for A, restore `set_temperature 21`.
  - `test_two_windows`: closing one of two open windows does not restore; closing both does.
  - `test_summer_no_action`: all climates `off` → no service calls, `last_triggered` stays `None`.
  - `test_restart_recovery_restores_recent_pause`: an automation triggered 2 h ago (`last_triggered`), climate `off`, windows closed, `homeassistant_start` event → `set_hvac_mode heat`; `last_triggered` 10 h ago → nothing; a window still open → nothing.
  - `test_airing_reminds_and_autocompletes`: humidity 68 for 10 min → `add_quest` `{title: "Air the Schlafzimmer for 5 minutes", minutes: 5, xp: 10, dedupe_key: "airing:schlafzimmer:2026-12-08T09", expires: <+6 h>}`, message "The Schlafzimmer air is a bit heavy (68 %). 5 minutes with the window open helps."; window `on` for 5 min → `complete_quest {dedupe_key: "airing:schlafzimmer:2026-12-08T09"}` and clear.
  - `test_airing_caps_and_spacing`: no window → exactly 2 messages; humidity high again 3 h later → no new run (6 h spacing); 7 h later → new run.
  - `test_airing_unavailable_humidity`: `unavailable → 70` does not fire before 10 min of 70; `unavailable` itself never fires; CO2 1350 with an empty humidity spike → message "(1350 ppm)".
  - `test_airing_without_windows_input`: messages only, no `complete_quest`.
  - Cuest-down / no-cuest cases as in Task 4; `EXAMPLES` entries.
- [ ] **Step 2: RED:** `.venv-bridge/bin/pytest bridge-tests/test_bp_heating.py bridge-tests/test_bp_airing.py bridge-tests/test_blueprints.py -q` → FAIL.
- [ ] **Step 3: Implement** both blueprints and the doc sections. The heating section notes: "Thermostats with their own window detection can keep it on; switch it off if they fight." It also explains how restart recovery works.
- [ ] **Step 4: GREEN:** `.venv-bridge/bin/pytest -q` → all pass.
- [ ] **Step 5: Commit**

```bash
git add blueprints/automation/cuest bridge-tests docs/automations.md
git commit -m "feat(blueprints): pause heating while a window is open; airing reminder that completes itself"
```

### Task 6: Vacuum, leaving home and smoke alarm blueprints

**Files:**
- Create: `blueprints/automation/cuest/vacuum_when_away.yaml`, `vacuum_care.yaml`, `leaving_home.yaml`, `smoke_alarm.yaml`; `bridge-tests/test_bp_vacuum.py`, `bridge-tests/test_bp_home.py`
- Modify: `bridge-tests/blueprint_harness.py`, `docs/automations.md`

**Interfaces:**
- Vacuum away: template trigger "no person in `persons` is `home`" for `away_delay`. Conditions: vacuum `docked` or `idle`; weekday in `days`; not quiet; not (Saturday/Sunday before `weekend_start`); `last_triggered` older than `min_hours_between`. Action: `vacuum.start` + optional notify. If `return_on_arrival`: `wait_for_trigger` any person `home` (timeout 3 h) → `vacuum.return_to_base` when it is `cleaning`.
- Vacuum care: triggers: each attention sensor `on` for 5 min; consumable `numeric_state` below threshold; vacuum state `error` for 5 min. `{item}` = friendly name minus the device name prefix (`device_attr(device_id(e), 'name')`). With Cuest: `add_quest` per the Blueprints table (the error quest uses the preset title "Rescue the robot vacuum" so it joins Cuest's own vacuum quest). Without Cuest: notify (skipped in quiet hours). `mode: queued`, `max: 10`.
- Leaving home: same presence trigger with `away_delay`; `light.turn_off` on `lights`; `homeassistant.turn_off` on `also_off`; if any `windows` are `on`: notify with friendly names joined per Copy. No quiet check (you just left).
- Smoke: trigger any `smoke_sensors` `on`. Actions run in `parallel`: lights `light.turn_on` `brightness_pct: 100`, `color_temp_kelvin: 4000`; `media_player.media_pause` for players that are `playing`; `siren.turn_on` if set; critical notify `data: { push: { sound: { name: default, critical: 1, volume: 1.0 } }, ttl: 0, priority: high, channel: alarm_stream, tag: cuest-smoke }`. Then `wait_for_trigger` all off for 1 min (timeout 2 h) → "All clear" notify (not critical, same tag). `mode: single`. Never calls `cuest.*`.

- [ ] **Step 1: Write the failing tests:**
  - `test_vacuum_starts_when_everyone_leaves`: two persons go `not_home`, vacuum `docked`, Tuesday 11:00 → `vacuum.start` after 10 min, not before; one person `home` → nothing; Saturday 09:00 → nothing, Saturday 10:30 → start; a second leave 2 h later → no second start (20 h spacing); vacuum `unavailable` → nothing; with `return_on_arrival`, a person arrives while `cleaning` → `vacuum.return_to_base`.
  - `test_vacuum_care_quests`: `binary_sensor.robo_water_shortage` (friendly name "Robo Water shortage", device "Robo") `on` for 5 min → `add_quest` title "Robot care: Water shortage", key `vacuum:binary_sensor.robo_water_shortage:2026-W50`; `sensor.robo_filter_time_left` 8 → "Robot care: Filter time left"; vacuum `error` for 5 min → title "Rescue the robot vacuum"; without Cuest → messages "Water shortage needs a hand."; empty `consumable_sensors` and `attention_sensors` validate (harness minimal).
  - `test_leaving_home`: everyone away 5 min → `light.turn_off` with `lights`; Küche window open → message "Lights are off. Still open: Küche Fenster."; no window open → no message; `also_off` → `homeassistant.turn_off`.
  - `test_smoke_alarm`: sensor `on` at 03:00 (quiet hours) → lights 100 %, playing player paused (paused player untouched), critical notify with `critical: 1`, message "Smoke detected: Feuermelder Rauch. Lights are on full. Check the house and get safe."; all off for 1 min → "All clear"; no `cuest` calls even with `mock_cuest`.
  - `EXAMPLES` entries for all four.
- [ ] **Step 2: RED:** `.venv-bridge/bin/pytest bridge-tests/test_bp_vacuum.py bridge-tests/test_bp_home.py bridge-tests/test_blueprints.py -q` → FAIL.
- [ ] **Step 3: Implement** the four blueprints and their doc sections (vacuum care: which Roborock entities to pick; Cuest's own vacuum suggestion joins by title).
- [ ] **Step 4: GREEN:** `.venv-bridge/bin/pytest -q` → all pass.
- [ ] **Step 5: Commit**

```bash
git add blueprints/automation/cuest bridge-tests docs/automations.md
git commit -m "feat(blueprints): vacuum while away and robot care, leaving home, smoke alarm"
```

### Task 7: Evening wind-down and device care digest blueprints

**Files:**
- Create: `blueprints/automation/cuest/evening_wind_down.yaml`, `device_care_digest.yaml`, `bridge-tests/test_bp_care.py`, `bridge-tests/test_bp_winddown.py`
- Modify: `bridge-tests/blueprint_harness.py`, `docs/automations.md`

**Interfaces:**
- Wind-down: time trigger; conditions `days` and, when `persons` is set, someone is `home`. Actions: `light.turn_on` on `lights` with `brightness_pct`, `color_temp_kelvin` and `transition`, but only for lights that are `on` (it never switches dark rooms on); `scene.turn_on` if set; notify (skipped in quiet hours); with Cuest and `tidy_quest`, `add_quest` per the Blueprints table.
- Device care: time trigger; one `variables` step builds `items` (list of `{kind, entity, name, title, minutes, xp}`) from the detection rules in Exact values, in kind order critical → problem → temperature → low and then by name. `name` = device `name_by_user` / `name`, else friendly name minus a trailing " Battery"/" Batterie"/" Temperature"/" Temperatur". `exclude` and `exclude_text` apply. Nothing found → no message, no quests. Otherwise one notify (`{n}`, `{items}` = titles) and, with Cuest, one `add_quest` per item (`repeat: for_each`) with key `care:{kind}:{entity}:{%G-W%V}`.

- [ ] **Step 1: Write the failing tests** (states set directly; registry devices for the name rule):
  - `test_care_digest_items`: `sensor.thermostat_buero_battery` 0 % (device "Thermostat Büro") + `sensor.thermostat_buero_local_temperature` −327.68 on the same device → one item "Change the Thermostat Büro battery" (xp 30, minutes 5) and no temperature item; `sensor.lamp_battery` 14 → "Charge or change the Lamp battery" (xp 5); `binary_sensor.washer_error_state` (device_class problem, `on`, device "Waschmaschine") → "Check Waschmaschine" (xp 20, minutes 10); `sensor.plc_slow` state `on` with attribute `device_class: problem` → "Check TP-Link WPA"; `sensor.attic` 212 °F → "Check the Attic sensor"; battery `unknown` → skipped; `exclude_text: ["macbook"]` drops `sensor.macbook_battery`; message "5 small things for your devices: Change the Thermostat Büro battery; Check Waschmaschine; …" in kind order; one `add_quest` per item with key `care:battery_critical:sensor.thermostat_buero_battery:2026-W50`.
  - `test_care_nothing_found`: no message, no calls.
  - `test_wind_down`: 21:30 → lights that are `on` dimmed (`brightness_pct: 40`, `color_temp_kelvin: 2700`, `transition: 300`), lights that are off untouched; `add_quest` "Quick evening tidy: 5 things back" `{minutes: 2, xp: 10, dedupe_key: "winddown:2026-12-08", expires: <2026-12-09T00:00 local>}`; nobody home with `persons` set → nothing.
  - No-cuest and cuest-down cases; `EXAMPLES` entries.
- [ ] **Step 2: RED:** `.venv-bridge/bin/pytest bridge-tests/test_bp_care.py bridge-tests/test_bp_winddown.py bridge-tests/test_blueprints.py -q` → FAIL.
- [ ] **Step 3: Implement** both blueprints and their doc sections (wind-down notes that motion-light automations may raise the brightness again).
- [ ] **Step 4: GREEN:** `.venv-bridge/bin/pytest -q` → all pass.
- [ ] **Step 5: Commit**

```bash
git add blueprints/automation/cuest bridge-tests docs/automations.md
git commit -m "feat(blueprints): evening wind-down and daily device care digest"
```

### Task 8: Daily quest nudge, weekly recap, and wrap-up docs

**Files:**
- Create: `blueprints/automation/cuest/daily_quest_nudge.yaml`, `weekly_recap.yaml`, `bridge-tests/test_bp_daily.py`
- Modify: `bridge-tests/blueprint_harness.py`, `docs/automations.md` (two sections + "Cuest only" note), `README.md` (status "Plans 1–6 implemented"; line "House automations (blueprints): docs/automations.md"), `docs/install-home-assistant.md` (new "## House automations" section with the link, before "Optional: finish a quest with an NFC tag"), `docs/superpowers/specs/2026-11-24-cuest-design.md` (Status line "Plans 1–6"; §2.9 replace "HA automations creating quests" in *considered but not chosen* with a line under §2.10: "HA automations can add quests with `cuest.add_quest` (plan 6 blueprints)")

**Interfaces:**
- Consumes: Task 2 attributes `quest_of_day`, `quests`, `done_today`, `stats_day`, `done_week`, `xp_week`.
- Daily: morning trigger: if `quest_of_day` → "Quest of the day" message; else if `quests` is non-empty → the waiting-count message; else nothing when `skip_when_empty`. Evening trigger (with `evening_nudge`): only when `stats_day` equals today, `done_today == 0`, `quests` is non-empty and it is not quiet → one message naming `quest_of_day` or the first of `quests`. Cuest sensor `unavailable` → nothing.
- Weekly: `time` trigger with condition weekday `sun`; message per Copy; `{hero}` from `level_sensor` (`player_name`, state); `done_week == 0` → "A quiet week. Rest counts too."

- [ ] **Step 1: Write the failing tests:**
  - `test_morning_quest_of_day`: `quest_of_day: "Unload the dishwasher"` at 08:30 → "Unload the dishwasher gives triple XP today."; none + 3 quests → "3 quests are waiting. Pick any, even a tiny one."; nothing open → no message.
  - `test_evening_nudge_only_when_nothing_done`: `done_today: 0`, quests open → "Still time for one small quest today: Unload the dishwasher. Just 2 minutes counts."; `done_today: 1` → none; `stats_day` = yesterday → none; `quiet_start: "19:00:00"` → none.
  - `test_weekly_recap`: Sunday 19:00, `done_week: 12`, `xp_week: 340`, level sensor `5` with `player_name: "Ada"` → "This week: 12 quests and 340 XP. Ada is level 5."; Saturday → nothing; `done_week: 0` → "A quiet week. Rest counts too."
  - The harness `test_docs_list_every_blueprint` now covers all 14 files; add a test in `test_blueprints.py` that `len(blueprint_files()) == 14`.
- [ ] **Step 2: RED:** `.venv-bridge/bin/pytest bridge-tests/test_bp_daily.py bridge-tests/test_blueprints.py -q` → FAIL.
- [ ] **Step 3: Implement** both blueprints and the doc changes.
- [ ] **Step 4: GREEN, full verification:**
  - `.venv-bridge/bin/pytest -q` → all pass
  - `npm run typecheck && npm test` → all pass
  - `npm run build -w frontend && git diff --exit-code custom_components/cuest/frontend` → no diff (no frontend change in this plan)
  - `git status --short` → only intended files
- [ ] **Step 5: Commit**

```bash
git add blueprints/automation/cuest bridge-tests docs README.md
git commit -m "feat(blueprints): quest of the day nudge and weekly recap; docs for house automations"
```

---

## Owner rollout (after the branch is merged)

Order: server first, then safety, then what the house already has, then the parts waiting on hardware. Person and phone are written as placeholders here (`person.<you>`, phone "<your iPhone>"); pick them in the selectors.

**1. Cuest server and integration: done**
- The server runs from the Portainer stack (`docs/install-home-assistant.md` Part 1), the *Cuest* integration is installed from HACS and set up, and the old jsDelivr card resource is removed.
- After the merge, before importing any blueprint, update both sides (`docs/install-home-assistant.md` "House automations"):
  1. Server: wait until the *Publish server image* run for the merge commit has finished, then in Portainer open the `cuest` stack and **Pull and redeploy** with re-pulling the image. A GitOps poll may already have redeployed the merge commit with the old `:latest` image, so do this once by hand.
  2. Integration: update *Cuest* from HACS and restart Home Assistant, so the new `cuest.add_quest` action and the sensor attributes are there.
  3. Check: in Developer tools → States, `sensor.cuest_open_quests` shows `stats_day` (today's date), `stats_week` and `quest_keys`. Without `stats_day` the blueprints skip every Cuest step (only the plain part runs), and `cuest.add_quest` refuses with "server too old" while the server is the older one.
- In Configure → People, **do not tick the washer** in *Devices found* (the laundry blueprint handles it); tick the robot vacuum once the Saros is set up.

**2. Waste calendar: done**
- Local Calendar `calendar.muell`, imported from one `.ics` file built from the municipality's PDFs (all-day events with summaries `Restmüll`, `Biotonne`, `Papiertonne`, `Gelber Sack`).
- Every December, when the new PDFs arrive: build next year's `.ics`, delete the Local Calendar entry and add it again with the same name and the new file. The id `calendar.muell` stays, so the automation keeps working.
- Waste Collection Schedule (`ics` source) stays a supported alternative if Timelkam data ever becomes available online.

**3. Set up now (entities exist today)**

| Blueprint | Inputs |
|---|---|
| Smoke alarm (first) | `smoke_sensors: binary_sensor.0x0015bc00310108a7_smoke`; `lights: light.alle_lichter_im_haus`; `media_players`: the Music Assistant players + `media_player.wohnzimmer` (TV); `notify_devices`: <your iPhone> |
| Waste pickup | `calendar: calendar.muell`; `include_types`: Restmüll, Biotonne, Papiertonne, Gelber Sack; `evening_time 18:00`; `keep_days 2`; German wording: `and_word: "und"`, evening title "Mülltonnen morgen", message "Morgen: {types}. Heute Abend rausstellen.", quest title "{types} rausstellen"; `cuest_sensor: sensor.cuest_open_quests` |
| Laundry | `done_entity: binary_sensor.waschmaschine_run_completed` (done state `on`); stop with the **Done button** on the Companion app notification, `done_button: "Erledigt"`; no `stop_entity` (the washer powers itself off after the cycle, so power-off never means the laundry is out); `door_sensor` stays empty for now (a contact on the washer door can be added later); `repeat_minutes 30`, `max_reminders 3`; `appliance_name: Waschmaschine`; NFC tag at the washer → `nfc_complete_quest` with `quest_key: "laundry:*"` |
| Device care digest | `time 10:00`; `battery_threshold 20`; `max_items 10`; `exclude_text: [macbook, iphone]` (the MacBook and iPhone batteries are not house chores). It picks up the Büro thermostat battery and reading, the three valve alarms, `binary_sensor.waschmaschine_error_state`, `binary_sensor.rpi_power_status` and `sensor.keller_tp_link_wpa_plc_unter_100_mbit_s` |
| Evening wind-down | `time 21:30`; `lights: light.wohnzimmer, light.wohnzimmer_spots`; optional `scene: scene.tv_beleuchtung`; `persons: person.<you>`. The motion-light automations `automation.licht_wohnzimmer_sensor_an/_aus` may raise the brightness again; adjust them if that bothers you |
| Leaving home | `persons: person.<you>`; `lights: light.alle_lichter_im_haus`; `also_off: media_player.wohnzimmer`; `windows`: add on Wednesday |
| Daily quest nudge, weekly recap | `cuest_sensor: sensor.cuest_open_quests`, `level_sensor`: your Cuest level sensor; `notify_devices`: <your iPhone> |
| NFC / button completion | waste: an NFC tag by the door or bins with `quest_key: "waste:*"` |

**4. Waits for hardware**
- **Wednesday, window contacts (4 rooms):** `window_open_pause_heating` for each room that has a thermostat. Wohnzimmer: `climate.0x54ef4410009a9a50` + `climate.0x54ef4410009a9abc`; Küche: `climate.0x54ef441000a5b789`; Büro: `climate.thermostat_buero`. Pick them by name after the re-pairing/renaming, because the ids will change. In a room where a thermostat is sometimes switched off by hand, `pause_mode: frost` is the safer choice: only thermostats at the frost temperature count as resting, so restart recovery never switches a hand-off thermostat on. Then add the contacts to *Leaving home* `windows` (and later to the airing automations' `windows`). The thermostats' own window detection (`switch.*_window_detection`) can stay on.
- **Temperature/humidity sensors (ordered):** there is no humidity sensor in the house yet, so no airing automation is set up now. When the sensors arrive: one `airing_reminder` per room with its new humidity sensor (threshold 65 %). No CO2 sensors in the house, so leave `co2_sensor` empty.
- **Washer door contact (optional, later):** if a Zigbee contact goes on the washer door, set it as the laundry automation's `door_sensor`; opening the door then also ends the reminders.
- **Roborock Saros 20 Sonic:** add the core *Roborock* integration, then `vacuum_when_away` (`persons: person.<you>`, `weekend_start 10:00`) and `vacuum_care` with its water-tank/mop/dock binary sensors and brush/filter time-left sensors. Add the robot's entity-id name (for example `saros_20`) to the device care digest's `exclude_text`, so its problem sensors and battery are not listed there a second time. Remove the old MONSGA entities from dashboards and automations.

## Open questions for the owner

None right now. The washer stop signal (Done button, no power-off stop) and the airing room (wait for the new sensors) are decided above.
