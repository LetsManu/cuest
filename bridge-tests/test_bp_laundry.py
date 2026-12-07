"""Laundry done reminder blueprint: remind until the laundry is handled, plus a Cuest quest."""

from __future__ import annotations

import pytest

from homeassistant.exceptions import HomeAssistantError

from blueprint_harness import (
    CUEST_SENSOR,
    NOTIFY_ACTION_EVENT,
    add_automation,
    at,
    automation_warnings,
    mock_cuest,
    mock_phone,
    record_service_calls,
    set_cuest_state,
    settle,
    tap_action,
)

LAUNDRY = "laundry_done_reminder.yaml"
DONE = "binary_sensor.washer_done"
DOOR = "binary_sensor.washer_door"
KEY = "laundry:binary_sensor.washer_done:2026-12-08T10:00"
ACTION = "CUEST_LAUNDRY_DONE_binary_sensor_washer_done"  # one per washer
FIRST = "The washer finished. Hanging it up now keeps it fresh."
REPEAT = "The laundry is still waiting. Even 2 minutes counts."
QUEST = {
    "title": "Hang up the laundry",
    "minutes": 5,
    "xp": 30,
    "energy": "low",
    "dedupe_key": KEY,
}


def _messages(phone) -> list[str]:
    return [c.data["message"] for c in phone if c.data["message"] != "clear_notification"]


def _clears(phone) -> list[dict]:
    return [c.data for c in phone if c.data["message"] == "clear_notification"]


async def _setup(hass, freezer, *, cuest=True, cuest_kwargs=None, start="2026-12-08 09:00",
                 done_entity=DONE, initial="off", **inputs):
    await at(hass, freezer, start)
    device, phone = mock_phone(hass)
    calls = mock_cuest(hass, **(cuest_kwargs or {}))
    hass.states.async_set(done_entity, initial)
    hass.states.async_set(DOOR, "off")
    config = {"done_entity": done_entity, "door_sensor": DOOR, "notify_devices": [device]}
    if cuest:
        config["cuest_sensor"] = CUEST_SENSOR
    config.update(inputs)
    await add_automation(hass, LAUNDRY, config)
    return phone, calls


async def _finish(hass, freezer, when="2026-12-08 10:00", entity=DONE, state="on") -> None:
    await at(hass, freezer, when)
    hass.states.async_set(entity, state)
    await settle(hass)


async def test_laundry_reminds_until_door_opens(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    order = record_service_calls(hass)
    await _finish(hass, freezer)
    # F1: the reminder goes out before Cuest is called.
    assert order == ["notify.mobile_app_test_phone", "cuest.add_quest"]
    assert [c.data for c in calls["add_quest"]] == [QUEST]
    assert _messages(phone) == [FIRST]
    first = phone[0].data
    assert first["title"] == "Laundry is done"
    assert first["data"]["tag"] == "cuest-laundry-t"
    assert first["data"]["actions"] == [{"action": ACTION, "title": "Done"}]
    await at(hass, freezer, "2026-12-08 10:29")
    assert _messages(phone) == [FIRST]
    await at(hass, freezer, "2026-12-08 10:30")
    assert _messages(phone) == [FIRST, REPEAT]
    assert phone[1].data["data"]["tag"] == "cuest-laundry-t"
    await at(hass, freezer, "2026-12-08 10:40")
    hass.states.async_set(DOOR, "on")
    await settle(hass)
    assert _clears(phone) == [{"message": "clear_notification", "data": {"tag": "cuest-laundry-t"}}]
    await at(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:40")
    assert _messages(phone) == [FIRST, REPEAT]
    # The door ends the reminders only; the quest stays for Cuest.
    assert calls["complete_quest"] == []
    assert len(calls["add_quest"]) == 1


async def test_laundry_caps_reminders(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    await _finish(hass, freezer)
    for minute in range(10, 181, 10):
        await at(hass, freezer, f"2026-12-08 {10 + minute // 60:02d}:{minute % 60:02d}")
    assert _messages(phone) == [FIRST, REPEAT, REPEAT]
    assert _clears(phone) == []
    assert len(calls["add_quest"]) == 1


async def test_laundry_max_reminders_and_repeat_minutes(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _setup(hass, freezer, max_reminders=2, repeat_minutes=10)
    await _finish(hass, freezer)
    await at(hass, freezer, "2026-12-08 10:10")
    await at(hass, freezer, "2026-12-08 10:20")
    await at(hass, freezer, "2026-12-08 11:00")
    assert _messages(phone) == [FIRST, REPEAT]


@pytest.mark.parametrize("before,after,done_states,power_off,next_run", [
    ("-", "Ende", None, "-", "Waschen"),
    ("Running", "Run complete ", ["run complete"], "Power Off", "Running"),
    ("Washing", "FERTIG", None, "off", "Washing"),
    ("Initial", "End", None, "Initial", "Rinsing"),
])
async def test_laundry_state_text_normalised(
    blueprints, freezer, before, after, done_states, power_off, next_run
) -> None:
    hass = blueprints
    sensor = "sensor.washer_run_state"
    extra = {"done_states": done_states} if done_states else {}
    phone, calls = await _setup(hass, freezer, done_entity=sensor, initial=before, **extra)
    await _finish(hass, freezer, entity=sensor, state=after)
    assert _messages(phone) == [FIRST]
    assert calls["add_quest"][0].data["dedupe_key"] == "laundry:sensor.washer_run_state:2026-12-08T10:00"
    # The washer switches itself off: not a stop, the reminders go on.
    await _finish(hass, freezer, "2026-12-08 10:08", entity=sensor, state=power_off)
    await _finish(hass, freezer, "2026-12-08 10:09", entity=sensor, state="unavailable")
    await _finish(hass, freezer, "2026-12-08 10:10", entity=sensor, state=power_off)
    assert _clears(phone) == []
    await at(hass, freezer, "2026-12-08 10:30")
    assert _messages(phone) == [FIRST, REPEAT]
    # The next wash starts: the laundry is out.
    await _finish(hass, freezer, "2026-12-08 10:45", entity=sensor, state=next_run)
    assert len(_clears(phone)) == 1
    await at(hass, freezer, "2026-12-08 11:30")
    assert _messages(phone) == [FIRST, REPEAT]


async def test_laundry_other_states_do_not_trigger(blueprints, freezer) -> None:
    hass = blueprints
    sensor = "sensor.washer_run_state"
    phone, calls = await _setup(hass, freezer, done_entity=sensor, initial="-")
    for state in ("Waschen", "Spülen", "Schleudern", "-"):
        await _finish(hass, freezer, entity=sensor, state=state)
    assert phone == [] and calls["add_quest"] == []


async def test_laundry_unavailable_does_not_stop(blueprints, freezer) -> None:
    """A polling gap (unavailable) is not "the machine started again"."""
    hass = blueprints
    phone, _ = await _setup(hass, freezer)
    await _finish(hass, freezer)
    await _finish(hass, freezer, "2026-12-08 10:10", state="unavailable")
    await _finish(hass, freezer, "2026-12-08 10:20", state="on")
    await at(hass, freezer, "2026-12-08 10:30")
    assert _messages(phone) == [FIRST, REPEAT]
    assert _clears(phone) == []


@pytest.mark.parametrize("before", ["unavailable", "unknown", None])
async def test_laundry_restart_replay_is_ignored(blueprints, freezer, before) -> None:
    """After a restart the sensor comes back as on: that is not a new finish."""
    hass = blueprints
    if before is None:
        phone, calls = await _setup(hass, freezer, done_entity="binary_sensor.new_washer")
        hass.states.async_remove("binary_sensor.new_washer")
        await settle(hass)
        await _finish(hass, freezer, entity="binary_sensor.new_washer")
    else:
        phone, calls = await _setup(hass, freezer, initial=before)
        await _finish(hass, freezer)
    assert phone == [] and calls["add_quest"] == []


@pytest.mark.parametrize("door_events", [
    [("10:02", "on")],                    # opened at the beep, finish polled at 10:04
    [("10:01", "on"), ("10:03", "off")],  # opened and closed before the poll
])
async def test_laundry_door_before_the_finish_is_seen(blueprints, freezer, door_events) -> None:
    """Important 1: the cloud reports the finish minutes late."""
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    for when, state in door_events:
        await _finish(hass, freezer, f"2026-12-08 {when}", entity=DOOR, state=state)
    await _finish(hass, freezer, "2026-12-08 10:04")
    await at(hass, freezer, "2026-12-08 11:30")
    assert _messages(phone) == []
    assert calls["add_quest"] == [] and calls["complete_quest"] == []
    assert len(_clears(phone)) == 1


async def test_laundry_door_long_before_the_finish_does_not_count(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _setup(hass, freezer)
    await _finish(hass, freezer, "2026-12-08 09:40", entity=DOOR, state="off")
    await _finish(hass, freezer, "2026-12-08 10:04")
    assert _messages(phone) == [FIRST]


@pytest.mark.parametrize("set_at,reminded", [("10:01", False), ("08:00", True)])
async def test_laundry_stop_entity_before_the_finish_is_seen(
    blueprints, freezer, set_at, reminded
) -> None:
    """A stop state set just before the finish counts; one left from earlier does not."""
    hass = blueprints
    hass.states.async_set("input_boolean.laundry_hung_up", "off")
    phone, _ = await _setup(
        hass, freezer, start="2026-12-08 07:00",
        stop_entity="input_boolean.laundry_hung_up", stop_states=["on"],
    )
    await _finish(hass, freezer, f"2026-12-08 {set_at}",
                  entity="input_boolean.laundry_hung_up", state="on")
    await _finish(hass, freezer, "2026-12-08 10:04")
    assert _messages(phone) == ([FIRST] if reminded else [])


async def test_laundry_door_opened_before_a_night_finish_is_seen(blueprints, freezer) -> None:
    """The early check also runs after the quiet-hours wait."""
    hass = blueprints
    phone, calls = await _setup(hass, freezer, start="2026-12-08 20:00")
    await _finish(hass, freezer, "2026-12-08 23:27", entity=DOOR, state="on")
    await _finish(hass, freezer, "2026-12-08 23:28", entity=DOOR, state="off")
    await _finish(hass, freezer, "2026-12-08 23:30")
    await at(hass, freezer, "2026-12-09 07:00")
    assert _messages(phone) == [] and calls["add_quest"] == []


async def test_laundry_quiet_hours_waits_until_morning(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, start="2026-12-08 20:00")
    await _finish(hass, freezer, "2026-12-08 23:30")
    assert phone == [] and calls["add_quest"] == []
    await at(hass, freezer, "2026-12-09 03:00")
    await at(hass, freezer, "2026-12-09 06:59")
    assert phone == []
    await at(hass, freezer, "2026-12-09 07:00")
    assert _messages(phone) == [FIRST]
    # Added after the first message (F1), with the finish time as its key.
    assert [c.data["dedupe_key"] for c in calls["add_quest"]] == [
        "laundry:binary_sensor.washer_done:2026-12-08T23:30"
    ]
    assert phone[0].data["data"]["actions"][0]["action"] == ACTION
    await at(hass, freezer, "2026-12-09 07:30")
    assert _messages(phone) == [FIRST, REPEAT]


async def test_laundry_repeat_waits_out_quiet_hours(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _setup(hass, freezer, start="2026-12-08 20:00")
    await _finish(hass, freezer, "2026-12-08 21:30")
    await at(hass, freezer, "2026-12-08 22:00")
    await at(hass, freezer, "2026-12-08 22:30")
    assert _messages(phone) == [FIRST]
    await at(hass, freezer, "2026-12-09 07:00")
    assert _messages(phone) == [FIRST, REPEAT]


async def _stop_by(hass, freezer, how: str, phone) -> None:
    if how == "door":
        hass.states.async_set(DOOR, "on")
    elif how == "machine":
        hass.states.async_set(DONE, "off")
    elif how == "stop_entity":
        hass.states.async_set("sensor.laundry_basket", "Empty")
    elif how == "quest_key":
        hass.bus.async_fire("cuest_quest_done", {"title": "x", "dedupe_key": KEY_2130})
    elif how == "quest_title":
        hass.bus.async_fire("cuest_quest_done", {"title": "Hang up the laundry", "dedupe_key": None})
    elif how == "tap":
        await tap_action(hass, phone[0])
    await settle(hass)


KEY_2130 = "laundry:binary_sensor.washer_done:2026-12-08T21:30"
STOPS = ["door", "machine", "stop_entity", "quest_key", "quest_title", "tap"]


@pytest.mark.parametrize("how", STOPS)
async def test_laundry_quiet_wait_still_watches_stops(blueprints, freezer, how) -> None:
    """F3: handled at night (door, machine, quest, Done) means no message at 07:00."""
    hass = blueprints
    hass.states.async_set("sensor.laundry_basket", "Full")
    phone, calls = await _setup(
        hass, freezer, start="2026-12-08 20:00",
        stop_entity="sensor.laundry_basket", stop_states=["empty"],
    )
    await _finish(hass, freezer, "2026-12-08 21:30")
    await at(hass, freezer, "2026-12-08 22:00")  # second reminder waits for the morning
    assert _messages(phone) == [FIRST]
    await at(hass, freezer, "2026-12-08 23:45")
    await _stop_by(hass, freezer, how, phone)
    assert len(_clears(phone)) == 1
    await at(hass, freezer, "2026-12-09 07:00")
    await at(hass, freezer, "2026-12-09 08:00")
    assert _messages(phone) == [FIRST]


async def test_laundry_done_at_night_handled_before_any_message(blueprints, freezer) -> None:
    """F3: done 23:30, door 23:45: nothing at 07:00."""
    hass = blueprints
    phone, calls = await _setup(hass, freezer, start="2026-12-08 20:00")
    await _finish(hass, freezer, "2026-12-08 23:30")
    await at(hass, freezer, "2026-12-08 23:45")
    hass.states.async_set(DOOR, "on")
    await settle(hass)
    await at(hass, freezer, "2026-12-09 07:00")
    assert _messages(phone) == []
    assert calls["add_quest"] == []


@pytest.mark.parametrize("data", [
    {"title": "Something else", "dedupe_key": KEY},
    # Cuest's own washer quest, joined by title.
    {"title": "Hang up the laundry", "dedupe_key": None},
])
async def test_laundry_stops_on_cuest_done_event(blueprints, freezer, data) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    await _finish(hass, freezer)
    await at(hass, freezer, "2026-12-08 10:05")
    hass.bus.async_fire("cuest_quest_done", {"title": "Unrelated", "dedupe_key": "waste:x"})
    await settle(hass)
    assert _clears(phone) == []
    hass.bus.async_fire("cuest_quest_done", data)
    await settle(hass)
    assert len(_clears(phone)) == 1
    await at(hass, freezer, "2026-12-08 11:30")
    assert _messages(phone) == [FIRST]
    assert calls["complete_quest"] == []


async def test_laundry_stops_on_other_stop_entity(blueprints, freezer) -> None:
    hass = blueprints
    hass.states.async_set("sensor.laundry_basket", "Full")
    phone, _ = await _setup(
        hass, freezer, stop_entity="sensor.laundry_basket", stop_states=["Empty", "put away"],
    )
    await _finish(hass, freezer)
    await at(hass, freezer, "2026-12-08 10:10")
    hass.states.async_set("sensor.laundry_basket", "Put Away")
    await settle(hass)
    assert len(_clears(phone)) == 1
    await at(hass, freezer, "2026-12-08 11:30")
    assert _messages(phone) == [FIRST]


async def test_laundry_done_button_ends_and_completes(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    await _finish(hass, freezer)
    await at(hass, freezer, "2026-12-08 10:30")
    # The Done button on the repeat reminder works too.
    assert await tap_action(hass, phone[1]) == ACTION
    assert len(_clears(phone)) == 1
    assert [c.data for c in calls["complete_quest"]] == [
        {"dedupe_key": "laundry:binary_sensor.washer_done:*"}
    ]
    await at(hass, freezer, "2026-12-08 12:00")
    assert _messages(phone) == [FIRST, REPEAT]
    assert len(calls["complete_quest"]) == 1


PREFIX = "laundry:binary_sensor.washer_done:*"
ADA_USER = "0123456789abcdef0123456789abcd01"


def _people(hass) -> None:
    hass.states.async_set("person.ada", "home", {"user_id": ADA_USER})
    hass.states.async_set("person.ben", "home", {"user_id": "0123456789abcdef0123456789abcd02"})
    hass.states.async_set("person.guest", "home", {})  # a person without a login


@pytest.mark.parametrize("late", [False, True])
@pytest.mark.parametrize("user,person", [
    (ADA_USER, "person.ada"),
    ("ffffffffffffffffffffffffffffffff", None),  # a user without a person
    (None, None),
])
async def test_laundry_done_tap_credits_the_tapper(
    blueprints, freezer, caplog, late, user, person
) -> None:
    """M1: Done credits the person whose phone tapped it; unknown users leave it to Cuest."""
    hass = blueprints
    _people(hass)
    phone, calls = await _setup(hass, freezer, **({"max_reminders": 1} if late else {}))
    await _finish(hass, freezer)
    if late:  # the run is over; the tap starts a new run
        await at(hass, freezer, "2026-12-08 11:00")
    await tap_action(hass, phone[0], user_id=user)
    expected = {"dedupe_key": PREFIX} | ({"person": person} if person else {})
    assert [c.data for c in calls["complete_quest"]] == [expected]
    assert len(_clears(phone)) == 1
    assert not automation_warnings(caplog)


@pytest.mark.parametrize("late", [False, True])
async def test_laundry_credit_person_wins_over_the_tap(blueprints, freezer, late) -> None:
    hass = blueprints
    _people(hass)
    phone, calls = await _setup(
        hass, freezer, credit_person="person.ben", **({"max_reminders": 1} if late else {}),
    )
    await _finish(hass, freezer)
    if late:
        await at(hass, freezer, "2026-12-08 11:00")
    await tap_action(hass, phone[0], user_id=ADA_USER)
    assert [c.data for c in calls["complete_quest"]] == [
        {"dedupe_key": PREFIX, "person": "person.ben"}
    ]


async def test_laundry_done_tap_at_night_credits_the_tapper(blueprints, freezer) -> None:
    """The quiet-hours wait hands the tap on too."""
    hass = blueprints
    _people(hass)
    phone, calls = await _setup(hass, freezer, start="2026-12-08 20:00")
    await _finish(hass, freezer, "2026-12-08 21:30")
    await at(hass, freezer, "2026-12-08 22:00")
    await at(hass, freezer, "2026-12-08 23:00")
    await tap_action(hass, phone[0], user_id=ADA_USER)
    assert [c.data for c in calls["complete_quest"]] == [
        {"dedupe_key": PREFIX, "person": "person.ada"}
    ]


async def test_laundry_done_button_german(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(
        hass, freezer, done_button="Erledigt", appliance_name="Waschmaschine",
        title="Wäsche ist fertig", first_message="Die {appliance} ist fertig.",
        repeat_message="Die Wäsche wartet noch.", quest_title="Wäsche aufhängen",
    )
    await _finish(hass, freezer)
    assert phone[0].data["title"] == "Wäsche ist fertig"
    assert _messages(phone) == ["Die Waschmaschine ist fertig."]
    assert calls["add_quest"][0].data["title"] == "Wäsche aufhängen"
    await at(hass, freezer, "2026-12-08 10:30")
    assert _messages(phone) == ["Die Waschmaschine ist fertig.", "Die Wäsche wartet noch."]
    await tap_action(hass, phone[1], title="Erledigt")
    assert len(_clears(phone)) == 1 and len(calls["complete_quest"]) == 1


def _traces(hass) -> int:
    """Runs of automation.t that left a trace (also those stopped by a condition)."""
    return len(hass.data["trace"].get("automation.t", {}))


async def test_laundry_other_buttons_do_not_trigger(blueprints, freezer) -> None:
    hass = blueprints
    await _setup(hass, freezer)
    for action in (ACTION + "_2", "CUEST_LAUNDRY_DONE_binary_sensor_dryer_done", "OTHER"):
        hass.bus.async_fire(NOTIFY_ACTION_EVENT, {"action": action})
    hass.bus.async_fire(NOTIFY_ACTION_EVENT, {})
    await settle(hass)
    assert _traces(hass) == 0
    hass.bus.async_fire(NOTIFY_ACTION_EVENT, {"action": ACTION})
    await settle(hass)
    assert _traces(hass) == 1


async def test_laundry_other_buttons_are_ignored(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    await _finish(hass, freezer)
    for action in (ACTION + "_1000", ACTION + "_2", "OTHER"):
        hass.bus.async_fire(NOTIFY_ACTION_EVENT, {"action": action})
    await settle(hass)
    assert _clears(phone) == [] and calls["complete_quest"] == []
    await at(hass, freezer, "2026-12-08 10:30")
    assert _messages(phone) == [FIRST, REPEAT]


async def test_laundry_late_done_tap_after_reminders(blueprints, freezer) -> None:
    """The last reminder stays on the phone: its Done button works after the run ended."""
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    await _finish(hass, freezer)
    for when in ("10:30", "11:00", "11:30", "14:00"):
        await at(hass, freezer, f"2026-12-08 {when}")
    assert _messages(phone) == [FIRST, REPEAT, REPEAT]
    await tap_action(hass, phone[2])
    assert len(_clears(phone)) == 1
    assert [c.data for c in calls["complete_quest"]] == [
        {"dedupe_key": "laundry:binary_sensor.washer_done:*"}
    ]
    # Other buttons are not ours: another automation's (also one named "t 2"),
    # or anything else.
    for action in ("CUEST_LAUNDRY_DONE_binary_sensor_dryer_done",
                   ACTION + "_2", "OTHER"):
        hass.bus.async_fire(NOTIFY_ACTION_EVENT, {"action": action})
    hass.bus.async_fire(NOTIFY_ACTION_EVENT, {})
    await settle(hass)
    assert len(_clears(phone)) == 1 and len(calls["complete_quest"]) == 1


async def test_laundry_late_done_tap_without_cuest(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, cuest=False, max_reminders=1)
    await _finish(hass, freezer)
    await at(hass, freezer, "2026-12-08 11:00")
    await tap_action(hass, phone[0])
    assert len(_clears(phone)) == 1
    assert calls["complete_quest"] == []


async def test_laundry_without_cuest(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, cuest=False)
    await _finish(hass, freezer)
    await at(hass, freezer, "2026-12-08 10:30")
    assert _messages(phone) == [FIRST, REPEAT]
    await tap_action(hass, phone[1])
    assert calls["add_quest"] == [] and calls["complete_quest"] == []
    assert len(_clears(phone)) == 1


async def test_laundry_cuest_sensor_unavailable(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    set_cuest_state(hass, state="unavailable")
    await _finish(hass, freezer)
    assert _messages(phone) == [FIRST]
    assert calls["add_quest"] == []


@pytest.mark.parametrize("old", ["bridge", "server"])
async def test_laundry_older_cuest_runs_plain(blueprints, freezer, caplog, old) -> None:
    """I1: an older bridge has no `stats_day` (and no add_quest), an older server
    leaves it None (and would drop the quest key): reminders only, no Cuest calls."""
    hass = blueprints
    phone, calls = await _setup(
        hass, freezer, cuest_kwargs={"unregistered": ("add_quest",)} if old == "bridge" else None,
    )
    state = hass.states.get(CUEST_SENSOR)
    attrs = {k: v for k, v in state.attributes.items() if k not in ("stats_day", "stats_week")}
    if old == "server":
        attrs.update(stats_day=None, stats_week=None)
    hass.states.async_set(CUEST_SENSOR, state.state, attrs)
    order = record_service_calls(hass)
    await _finish(hass, freezer)
    await at(hass, freezer, "2026-12-08 10:30")
    assert _messages(phone) == [FIRST, REPEAT]
    await tap_action(hass, phone[1])
    assert len(_clears(phone)) == 1
    assert not [c for c in order if c.startswith("cuest.")]
    assert calls["add_quest"] == [] and calls["complete_quest"] == []
    assert not automation_warnings(caplog)


async def test_laundry_cuest_down(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, calls = await _setup(
        hass, freezer, cuest_kwargs={"raise_exception": HomeAssistantError("not connected")},
    )
    await _finish(hass, freezer)
    assert len(calls["add_quest"]) == 1
    assert "not connected" in caplog.text
    await at(hass, freezer, "2026-12-08 10:30")
    assert _messages(phone) == [FIRST, REPEAT]
    await tap_action(hass, phone[1])
    assert len(_clears(phone)) == 1
    assert hass.states.get("automation.t").state == "on"


async def test_laundry_cuest_without_add_quest(blueprints, freezer, caplog) -> None:
    """F1: the first message goes out before an old Cuest without add_quest stops the run."""
    hass = blueprints
    phone, _ = await _setup(hass, freezer, cuest_kwargs={"unregistered": ("add_quest",)})
    await _finish(hass, freezer)
    assert _messages(phone) == [FIRST]
    assert "Service not found" in caplog.text
    assert hass.states.get("automation.t").state == "on"


async def test_laundry_quest_already_there_is_fine(blueprints, freezer, caplog) -> None:
    """F16: Cuest's washer quest came first; add_quest joins it (created: false)."""
    hass = blueprints
    phone, calls = await _setup(hass, freezer, cuest_kwargs={"created": False})
    await _finish(hass, freezer)
    await at(hass, freezer, "2026-12-08 10:30")
    assert _messages(phone) == [FIRST, REPEAT]
    assert len(calls["add_quest"]) == 1
    assert not automation_warnings(caplog)


async def test_laundry_without_phones(blueprints, freezer) -> None:
    hass = blueprints
    _, calls = await _setup(hass, freezer, notify_devices=[])
    await _finish(hass, freezer)
    assert [c.data for c in calls["add_quest"]] == [QUEST]


async def test_laundry_next_wash_starts_a_new_run(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    await _finish(hass, freezer)
    await _finish(hass, freezer, "2026-12-08 10:20", state="off")  # new wash starts
    await _finish(hass, freezer, "2026-12-08 12:05", state="on")
    assert [c.data["dedupe_key"] for c in calls["add_quest"]] == [
        KEY, "laundry:binary_sensor.washer_done:2026-12-08T12:05",
    ]
    # One Done action per automation; the tag replaces the older reminder.
    assert phone[-1].data["data"]["actions"][0]["action"] == ACTION
    assert phone[-1].data["data"]["tag"] == phone[0].data["data"]["tag"]
