# Door Devices Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a doorbell chime sound and three Cuest blueprints (flat-door bell via vibration sensor, intercom ring with an Open button, front-door lock guard) so the owner's new Nuki/Aqara devices only need instances once paired.

**Architecture:** Each blueprint is one YAML file under `blueprints/automation/cuest/`, validated and run as a real automation by the existing pytest harness (`bridge-tests/blueprint_harness.py`), documented in `docs/automations.md`. The chime is a generated WAV served by the integration next to the fanfare.

**Tech Stack:** Home Assistant blueprints (YAML + Jinja), pytest-homeassistant-custom-component, Python stdlib `wave`.

**Spec:** `docs/superpowers/specs/2026-12-12-door-devices-design.md`

## Global Constraints

- Every blueprint: `homeassistant.min_version: "2024.10.0"`, `source_url: https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/<file>`, `domain: automation`.
- English defaults for all copy inputs (owner's German wording goes into instances). Copy must pass `test_copy_is_kind` (no shame words).
- No literal entity ids in blueprints (`test_no_literal_entity_ids`).
- Phones: `notify_devices` device input; loop only over loaded `mobile_app` devices with the exact phone-filter pattern of `leaving_home.yaml` (`test_phone_loops_skip_removed_phones` enforces it).
- Speakers: chime only on chosen `media_player`s whose state is not in `off`, `standby`, `unavailable`, `unknown`; call `music_assistant.play_announcement` with `url: <chime_url>`, `use_pre_announce: false`, `announce_volume: <chime_volume>`; one failing speaker must not stop the run (`continue_on_error: true`). Empty `chime_url` or no speakers → no announce call.
- Quiet hours inputs `quiet_start` (default `"22:00:00"`) / `quiet_end` (default `"07:00:00"`): speakers silent, phones still notified.
- Logbook: one `logbook.log` per ring with `name` = notification title, `message` = notification message.
- Each blueprint gets an `EXAMPLES` entry (minimal + full) in `bridge-tests/blueprint_harness.py` and a section in `docs/automations.md` (table + section order per `test_docs_follow_table_order_with_completion_last`).
- Never lock or open by itself: only on a button tap (spec non-goals).
- Chime URL in the integration: `DOORBELL_URL = "/cuest/doorbell.wav"`.

## Review Focus

1. A ring entity restored from `unavailable`/`unknown` (HA restart, Nuki Hub reconnect) must not ring — tested in Task 3.
2. Lock `unavailable`/`unknown` at night or when everyone left must say nothing (device care covers dead devices) — tested in Task 4.
3. A removed or old phone in `notify_devices` must not stop the ring for the others — tested in Tasks 2–4 (shared helper `mock_old_phone`).
4. Empty `chime_url` or every speaker off: no `play_announcement` call, phones still told — tested in Task 2.
5. A tap on the lock button while the door is open must not call `lock.lock` — tested in Task 4.

---

### Task 1: Doorbell chime sound

**Files:**
- Create: `tools/make_doorbell.py`, `custom_components/cuest/frontend/doorbell.wav` (generated, committed)
- Modify: `custom_components/cuest/__init__.py` (static path next to the fanfare, around lines 35 and 53-58)
- Test: `bridge-tests/test_bard.py` (beside `test_fanfare_wav`), `bridge-tests/test_init.py` (beside the `/cuest/fanfare.wav` GET)

**Interfaces:**
- Produces: `DOORBELL_URL = "/cuest/doorbell.wav"` exported from `custom_components/cuest/__init__.py`; served file `custom_components/cuest/frontend/doorbell.wav`.

- [ ] **Step 1: Write the failing tests**

```python
def test_doorbell_wav(tmp_path):
    path = ROOT / "custom_components/cuest/frontend/doorbell.wav"
    with wave.open(str(path)) as w:
        assert (w.getnchannels(), w.getsampwidth(), w.getframerate()) == (1, 2, 22050)
        assert 1.2 <= w.getnframes() / w.getframerate() <= 2.0
    out = tmp_path / "d.wav"
    subprocess.run([sys.executable, str(ROOT / "tools/make_doorbell.py"), str(out)], check=True)
    assert out.read_bytes() == path.read_bytes()  # deterministic, committed file is current
```
and in `test_init.py` a GET of `/cuest/doorbell.wav` returns 200 with `audio/x-wav` (or `audio/wav`, whatever the fanfare test accepts).

- [ ] **Step 2: Run, expect FAIL** — `.venv-bridge/bin/pytest bridge-tests/test_bard.py::test_doorbell_wav bridge-tests/test_init.py -q` (file missing / 404).

- [ ] **Step 3: Implement** `tools/make_doorbell.py` in the style of `tools/make_fanfare.py` (stdlib only, deterministic, same RATE 22050 mono 16-bit, `DEFAULT_OUT` = the frontend path): a soft two-tone "ding-dong" — sine tones E5 659.25 Hz then C5 523.25 Hz, each with a 5 ms attack and exponential decay, total ≈ 1.5 s, peak amplitude ≤ 9000. Generate the WAV with it. Register `StaticPathConfig(DOORBELL_URL, str(DOORBELL_PATH), cache_headers=False)` beside the fanfare.

- [ ] **Step 4: Run, expect PASS** — same command, then the full `.venv-bridge/bin/pytest bridge-tests -q`.

- [ ] **Step 5: Commit** — `feat(bridge): doorbell chime sound served at /cuest/doorbell.wav`

### Task 2: Doorbell blueprint (vibration sensor)

**Files:**
- Create: `blueprints/automation/cuest/doorbell_vibration.yaml`, `bridge-tests/test_bp_door.py`
- Modify: `bridge-tests/blueprint_harness.py` (`EXAMPLES`), `docs/automations.md`

**Interfaces:**
- Consumes: `DOORBELL_URL` only as the documented example chime URL (`http://<ha>:8123/cuest/doorbell.wav`).
- Produces: blueprint `doorbell_vibration.yaml` named "Cuest - doorbell (vibration sensor)"; test module `bridge-tests/test_bp_door.py` with helpers reused by Tasks 3–4: `async def _speakers(hass, **states) -> list[str]` (sets media_player states, returns ids) and `announce = async_mock_service(hass, "music_assistant", "play_announcement")`, `logbook = async_mock_service(hass, "logbook", "log")`.

Inputs (names fixed): `bell_sensor` (binary_sensor, required), `door_contacts` (binary_sensor, multiple, default `[]`), `ignore_seconds` (number 0–60, default 10), `cooldown` (number seconds 0–300, default 30), `persons` (person, multiple, default `[]`), `notify_devices` (device mobile_app, multiple, default `[]`), `speakers` (media_player, multiple, default `[]`), `chime_url` (text, default `""`), `chime_volume` (number 0–100, default 60), `quiet_start`, `quiet_end`, `title` (default `Doorbell`), `message` (default `Someone is at the door.`), `away_message` (default `Someone rang the doorbell while nobody was home.`).

Behaviour: trigger `bell_sensor` to `on` (not from `unavailable`/`unknown`); `mode: single`, `max_exceeded: silent`. Stop if any door contact's `last_changed` is within `ignore_seconds` before the trigger; otherwise `wait_for_trigger` any door contact state change with `timeout: ignore_seconds` — stop if it fired. Then ring (phones, speakers unless quiet hours or everyone in `persons` is away, logbook), then `delay: cooldown`. Everyone away (all persons not `home`, persons non-empty) → phones get `away_message`, no speakers. Notification `data.tag`: `cuest-doorbell`.

- [ ] **Step 1: Write the failing tests** in `bridge-tests/test_bp_door.py`:
  - `test_doorbell_rings`: phone + speakers `media_player.kueche` playing, `media_player.bad` idle, `media_player.tv` off; vibration on at 2026-12-12 15:00:00; at +9 s nothing sent; at +10 s phone got `("Doorbell", "Someone is at the door.")`, `announce` called once with `entity_id` == the playing and idle speakers (not `tv`), `url` == the input, `use_pre_announce` False, `announce_volume` 60; `logbook` called once with `name` "Doorbell"; no automation warnings.
  - `test_doorbell_door_changed_just_before_is_ignored`: door `binary_sensor.eingang` turns on at 15:00:00, vibration at 15:00:05 → nothing at +20 s.
  - `test_doorbell_door_opened_right_after_is_ignored`: vibration 15:00:00, door changes at 15:00:04 → nothing.
  - `test_doorbell_cooldown`: two vibrations 15:00:00 and 15:00:15 → one ring; vibration at 15:01:00 → second ring.
  - `test_doorbell_quiet_hours_phone_only`: ring at 23:30 → phone yes, `announce` empty.
  - `test_doorbell_everyone_away`: persons Ada and Ben `not_home` → phone message == away_message, `announce` empty, logbook still called.
  - `test_doorbell_no_chime_url_or_speakers_still_tells_phone` (parametrize: empty `chime_url`; every speaker off) → phone yes, `announce` empty.
  - `test_doorbell_old_phone_does_not_stop_the_ring`: `notify_devices` = [old phone, removed id, real phone] → real phone notified.
  - `test_doorbell_from_unavailable_does_not_ring`: sensor `unavailable` → `on` → nothing.
  Add `EXAMPLES["doorbell_vibration.yaml"]` (minimal: `bell_sensor` only; full: every input).
- [ ] **Step 2: Run, expect FAIL** — `.venv-bridge/bin/pytest bridge-tests/test_bp_door.py bridge-tests/test_blueprints.py -q`.
- [ ] **Step 3: Implement** the blueprint and its `docs/automations.md` section (what it does, inputs, the door-slam filter, how to pick the chime URL, sensitivity tip: start with Zigbee2MQTT sensitivity "low").
- [ ] **Step 4: Run, expect PASS** — same command, then `.venv-bridge/bin/pytest bridge-tests -q`.
- [ ] **Step 5: Commit** — `feat(blueprints): doorbell via vibration sensor`

### Task 3: Intercom ring blueprint

**Files:**
- Create: `blueprints/automation/cuest/intercom_ring.yaml`
- Modify: `bridge-tests/test_bp_door.py`, `bridge-tests/blueprint_harness.py` (`EXAMPLES`), `docs/automations.md`

**Interfaces:**
- Consumes: Task 2's test helpers in `test_bp_door.py`; `tap_action(hass, call, title)` from the harness.
- Produces: blueprint `intercom_ring.yaml` named "Cuest - intercom ring"; action id `CUEST_INTERCOM_OPEN_<ring entity with . → _>`.

Inputs: `ring_entity` (entity, domains binary_sensor/event/sensor, required), `door_opener` (entity, domains lock/button, optional, default `""`), `open_window` (number minutes 1–15, default 3), `persons`, `notify_devices`, `speakers`, `chime_url`, `chime_volume`, `quiet_start`, `quiet_end`, `title` (default `Intercom`), `message` (default `Someone is ringing downstairs.`), `open_button` (default `Open`), `opened_message` (default `Door opened.`), `too_late_message` (default `That ring was a while ago, so the door stays closed.`).

Behaviour: `mode: parallel` (max 5). Ring trigger: any state change of `ring_entity` where the old state is not `unavailable`/`unknown` and the new state is: `on` for binary_sensor; anything except `unavailable`/`unknown` for event and sensor. Ring run: phones (with the Open button only when `door_opener` is set), speakers as in Task 2 (no away rule: someone downstairs may be a delivery), logbook. Tap trigger (`mobile_app_notification_action` with the action id): if `now() - states[ring_entity].last_changed` ≤ `open_window` minutes → `lock.open` (lock) or `button.press` (button) on `door_opener`, then phones get `opened_message`; else phones get `too_late_message` and nothing opens. Notification tag `cuest-intercom`.

- [ ] **Step 1: Write the failing tests**:
  - `test_intercom_ring_binary_sensor` — `binary_sensor.opener_ring` off→on: phone `("Intercom", "Someone is ringing downstairs.")` with one button titled "Open", announce + logbook called.
  - `test_intercom_ring_event_entity` — `event.opener_ring` state changes to a new timestamp twice → two notifications.
  - `test_intercom_from_unavailable_does_not_ring` (parametrize binary_sensor/event).
  - `test_intercom_open_with_lock` — opener `lock.opener`; tap "Open" 1 min after ring → `lock.open` called with `entity_id: lock.opener`, phone gets "Door opened.".
  - `test_intercom_open_with_button` — opener `button.opener_open` → `button.press`.
  - `test_intercom_tap_too_late` — tap 4 min after ring → no `lock.open`, phone gets the too-late message.
  - `test_intercom_without_opener_has_no_button`.
  - `test_intercom_quiet_hours_phone_only`.
  Add `EXAMPLES["intercom_ring.yaml"]`.
- [ ] **Step 2: Run, expect FAIL** — `.venv-bridge/bin/pytest bridge-tests/test_bp_door.py bridge-tests/test_blueprints.py -q`.
- [ ] **Step 3: Implement** blueprint + docs section (mention Nuki Hub names the ring entity after pairing; pick whichever of binary_sensor/event it creates).
- [ ] **Step 4: Run, expect PASS** — same, then full `bridge-tests`.
- [ ] **Step 5: Commit** — `feat(blueprints): intercom ring with an Open button`

### Task 4: Front-door lock blueprint

**Files:**
- Create: `blueprints/automation/cuest/front_door_lock.yaml`
- Modify: `bridge-tests/test_bp_door.py`, `bridge-tests/blueprint_harness.py` (`EXAMPLES`), `docs/automations.md`

**Interfaces:**
- Consumes: Task 2 helpers, `tap_action`.
- Produces: blueprint `front_door_lock.yaml` named "Cuest - front door lock"; action id `CUEST_LOCK_<lock entity with . → _>`.

Inputs: `lock` (lock, required), `door_contact` (binary_sensor, optional, default `""`), `persons` (default `[]`), `away_delay` (duration, default 10 min), `night_time` (time, default `"23:00:00"`), `notify_devices`, `title` (default `Front door`), `night_message` (default `The front door is not locked yet.`), `away_message` (default `Everyone is out and the front door is not locked.`), `open_message` (default `The front door is still open.`), `jammed_message` (default `The front door lock is stuck. Please have a look.`), `lock_button` (default `Lock`), `locked_message` (default `Front door locked.`).

Behaviour: `mode: queued`. Triggers: time `night_time`; every person away (`persons` non-empty, all not `home`) for `away_delay`; lock to `jammed`; tap action. Night/away: only when lock state is a real "not locked" state (`unlocked`, `open`, `opening`, `unlocking`); `locked`/`locking`/`unavailable`/`unknown` → nothing. If `door_contact` is `on` → `open_message`, no button; else night/away message with the Lock button. Jammed → `jammed_message`, no button. Tap: door open → `open_message`, no `lock.lock`; else `lock.lock` then `locked_message`. Tag `cuest-front-door`.

- [ ] **Step 1: Write the failing tests**:
  - `test_lock_night_unlocked` — 23:00, `lock.haustuer` unlocked → `("Front door", "The front door is not locked yet.")` with button "Lock"; tap → `lock.lock` on `lock.haustuer`, phone gets "Front door locked.".
  - `test_lock_night_locked_says_nothing`.
  - `test_lock_unavailable_says_nothing` (parametrize `unavailable`, `unknown`; night and away paths).
  - `test_lock_everyone_away` — persons away at 10:00, 9 min → nothing, 10 min → away message with button.
  - `test_lock_door_open_no_button` — door contact on at 23:00 → open message, no buttons.
  - `test_lock_tap_with_door_open_does_not_lock` — notification sent with door closed, door opens, tap → no `lock.lock`, phone gets open message.
  - `test_lock_jammed_alert`.
  - `test_lock_old_phone_does_not_stop_the_message`.
  Add `EXAMPLES["front_door_lock.yaml"]`.
- [ ] **Step 2: Run, expect FAIL** — `.venv-bridge/bin/pytest bridge-tests/test_bp_door.py bridge-tests/test_blueprints.py -q`.
- [ ] **Step 3: Implement** blueprint + docs section.
- [ ] **Step 4: Run, expect PASS** — same, then full `bridge-tests`.
- [ ] **Step 5: Commit** — `feat(blueprints): front-door lock guard`
