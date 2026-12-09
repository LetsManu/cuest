"""Airing reminder blueprint: stale air → reminder (+ Cuest quest) that completes itself when aired."""

from __future__ import annotations

import datetime as dt

import pytest

from homeassistant.exceptions import HomeAssistantError
from homeassistant.util import dt as dt_util

from blueprint_harness import (
    CUEST_SENSOR,
    TZ,
    add_automation,
    at,
    automation_warnings,
    mock_cuest,
    mock_phone,
    record_service_calls,
    set_cuest_state,
    settle,
)

AIRING = "airing_reminder.yaml"
HUM = "sensor.bedroom_humidity"
CO2 = "sensor.bedroom_co2"
WIN = "binary_sensor.bedroom_window"
KEY = "airing:schlafzimmer:2026-12-08T09"
# M4: airing completes the newest live airing quest of the room, also an
# older one the server joined by title (it keeps its own key).
PREFIX = "airing:schlafzimmer:*"
FIRST = "The Schlafzimmer air is a bit heavy (68 %). 5 minutes with the window open helps."
REPEAT = "Fresh air for the Schlafzimmer whenever it suits you."
TAG = "cuest-airing-t"


def _local(text: str) -> dt.datetime:
    return dt_util.parse_datetime(text).replace(tzinfo=dt_util.get_time_zone(TZ))


QUEST = {
    "title": "Air the Schlafzimmer for 5 minutes",
    "minutes": 5,
    "xp": 10,
    "energy": "low",
    "dedupe_key": KEY,
    "expires": _local("2026-12-08 15:00"),
}


def _messages(phone) -> list[str]:
    return [c.data["message"] for c in phone if c.data["message"] != "clear_notification"]


def _clears(phone) -> list[dict]:
    return [c.data for c in phone if c.data["message"] == "clear_notification"]


async def _setup(hass, freezer, *, cuest=True, cuest_kwargs=None, start="2026-12-08 08:40",
                 humidity="50", co2=None, windows=(WIN,), **inputs):
    await at(hass, freezer, start)
    device, phone = mock_phone(hass)
    calls = mock_cuest(hass, **(cuest_kwargs or {}))
    config = {"room_name": "Schlafzimmer", "notify_devices": [device]}
    if humidity is not None:
        hass.states.async_set(HUM, humidity, {"unit_of_measurement": "%"})
        config["humidity_sensor"] = HUM
    if co2 is not None:
        hass.states.async_set(CO2, co2, {"unit_of_measurement": "ppm"})
        config["co2_sensor"] = CO2
    for w in windows:
        hass.states.async_set(w, "off")
    if windows:
        config["windows"] = list(windows)
    if cuest:
        config["cuest_sensor"] = CUEST_SENSOR
    config.update(inputs)
    await add_automation(hass, AIRING, config)
    return phone, calls


async def _set(hass, freezer, when: str, entity: str, state: str) -> None:
    await at(hass, freezer, when)
    hass.states.async_set(entity, state)
    await settle(hass)


async def test_airing_reminds_and_autocompletes(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    order = record_service_calls(hass)
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "67.6")
    await at(hass, freezer, "2026-12-08 08:59")
    assert phone == []
    await at(hass, freezer, "2026-12-08 09:00")
    # F1: the reminder goes out before Cuest is called.
    assert order == ["notify.mobile_app_test_phone", "cuest.add_quest"]
    assert [c.data for c in calls["add_quest"]] == [QUEST]
    assert [(c.data["title"], c.data["message"]) for c in phone] == [("Fresh air", FIRST)]
    assert phone[0].data["data"]["tag"] == TAG
    await _set(hass, freezer, "2026-12-08 09:10", WIN, "on")
    await at(hass, freezer, "2026-12-08 09:14")
    assert calls["complete_quest"] == []
    await at(hass, freezer, "2026-12-08 09:15")
    assert [c.data for c in calls["complete_quest"]] == [{"dedupe_key": PREFIX}]
    assert _clears(phone) == [{"message": "clear_notification", "data": {"tag": TAG}}]
    await at(hass, freezer, "2026-12-08 10:30")
    assert _messages(phone) == [FIRST]
    assert not automation_warnings(caplog)


async def test_airing_short_airing_does_not_count(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:00")
    await _set(hass, freezer, "2026-12-08 09:10", WIN, "on")
    await _set(hass, freezer, "2026-12-08 09:13", WIN, "off")
    await at(hass, freezer, "2026-12-08 09:20")
    assert calls["complete_quest"] == [] and _clears(phone) == []
    await at(hass, freezer, "2026-12-08 09:45")
    assert _messages(phone) == [FIRST, REPEAT]


async def test_airing_window_opened_just_before_a_repeat_counts(blueprints, freezer) -> None:
    """The window check is a level check: airing that began in the last wait still counts."""
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:00")
    await _set(hass, freezer, "2026-12-08 09:42", WIN, "on")
    await at(hass, freezer, "2026-12-08 09:45")
    await at(hass, freezer, "2026-12-08 09:47")
    assert [c.data for c in calls["complete_quest"]] == [{"dedupe_key": PREFIX}]
    assert len(_clears(phone)) == 1


async def test_airing_caps_and_spacing(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, windows=())
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    for minute in range(0, 106, 15):
        await at(hass, freezer, f"2026-12-08 {9 + minute // 60:02d}:{minute % 60:02d}")
    assert _messages(phone) == [FIRST, REPEAT]
    assert phone[1].data["data"]["tag"] == TAG
    # High again 3 h after the run: 6 h spacing, no new run.
    await _set(hass, freezer, "2026-12-08 11:30", HUM, "50")
    await _set(hass, freezer, "2026-12-08 11:50", HUM, "70")
    await at(hass, freezer, "2026-12-08 12:00")
    await at(hass, freezer, "2026-12-08 13:00")
    assert len(_messages(phone)) == 2 and len(calls["add_quest"]) == 1
    # 7 h later: a new run with a new key.
    await _set(hass, freezer, "2026-12-08 15:00", HUM, "50")
    await _set(hass, freezer, "2026-12-08 15:50", HUM, "70")
    await at(hass, freezer, "2026-12-08 16:00")
    assert _messages(phone)[-1] == FIRST.replace("68 %", "70 %")
    assert calls["add_quest"][-1].data["dedupe_key"] == "airing:schlafzimmer:2026-12-08T16"


async def test_airing_max_reminders_and_repeat_minutes(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _setup(hass, freezer, max_reminders=3, repeat_minutes=20)
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    for when in ("09:00", "09:20", "09:40", "10:00", "11:00"):
        await at(hass, freezer, f"2026-12-08 {when}")
    assert _messages(phone) == [FIRST, REPEAT, REPEAT]


async def test_airing_stops_when_the_air_is_fresh_again(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:00")
    await _set(hass, freezer, "2026-12-08 09:10", HUM, "61")  # not below 65 - 5
    await at(hass, freezer, "2026-12-08 09:25")
    assert _clears(phone) == []
    await _set(hass, freezer, "2026-12-08 09:30", HUM, "59")
    await at(hass, freezer, "2026-12-08 09:39")
    assert _clears(phone) == []
    await at(hass, freezer, "2026-12-08 09:40")
    assert len(_clears(phone)) == 1
    await at(hass, freezer, "2026-12-08 10:30")
    assert _messages(phone) == [FIRST]
    assert calls["complete_quest"] == []


async def test_airing_no_repeat_when_already_fresh(blueprints, freezer) -> None:
    """Fresh air seen right before a repeat ends the reminders (level check)."""
    hass = blueprints
    phone, _ = await _setup(hass, freezer)
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:00")
    await _set(hass, freezer, "2026-12-08 09:40", HUM, "55")
    await at(hass, freezer, "2026-12-08 09:45")
    assert _messages(phone) == [FIRST]
    assert len(_clears(phone)) == 1


async def test_airing_unavailable_humidity(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, humidity="unavailable")
    await at(hass, freezer, "2026-12-08 09:30")
    assert phone == []
    await _set(hass, freezer, "2026-12-08 10:00", HUM, "70")
    await at(hass, freezer, "2026-12-08 10:09")
    assert phone == []
    await at(hass, freezer, "2026-12-08 10:10")
    assert _messages(phone) == [FIRST.replace("68 %", "70 %")]


@pytest.mark.parametrize("state", ["unavailable", "unknown", "", "high"])
async def test_airing_odd_readings_never_fire(blueprints, freezer, state) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, co2="800")
    await _set(hass, freezer, "2026-12-08 09:00", HUM, state)
    await _set(hass, freezer, "2026-12-08 09:00", CO2, state)
    await at(hass, freezer, "2026-12-08 10:00")
    assert phone == [] and calls["add_quest"] == []


async def test_airing_co2(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, co2="800")
    await _set(hass, freezer, "2026-12-08 08:50", CO2, "1350")
    await at(hass, freezer, "2026-12-08 09:00")
    assert _messages(phone) == [FIRST.replace("68 %", "1350 ppm")]
    assert calls["add_quest"][0].data["dedupe_key"] == KEY


async def test_airing_co2_only(blueprints, freezer) -> None:
    """No humidity sensor yet: CO2 alone works (and the CO2 threshold is an input)."""
    hass = blueprints
    phone, _ = await _setup(hass, freezer, humidity=None, co2="800", co2_threshold=1000)
    await _set(hass, freezer, "2026-12-08 08:50", CO2, "1049.6")
    await at(hass, freezer, "2026-12-08 09:00")
    assert _messages(phone) == [FIRST.replace("68 %", "1050 ppm")]
    # Fresh again below 1000 - 5 for 10 minutes.
    await _set(hass, freezer, "2026-12-08 09:10", CO2, "990")
    await at(hass, freezer, "2026-12-08 09:20")
    assert len(_clears(phone)) == 1


async def test_airing_humidity_threshold_input(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _setup(hass, freezer, humidity_threshold=70)
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:30")
    assert phone == []
    await _set(hass, freezer, "2026-12-08 09:30", HUM, "71")
    await at(hass, freezer, "2026-12-08 09:40")
    assert len(_messages(phone)) == 1


async def test_airing_not_while_a_window_is_open(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    await _set(hass, freezer, "2026-12-08 08:45", WIN, "on")
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:30")
    assert phone == [] and calls["add_quest"] == []
    assert hass.states.get("automation.t").attributes["last_triggered"] is None


async def test_airing_without_windows_input(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, windows=())
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:00")
    await at(hass, freezer, "2026-12-08 09:45")
    await at(hass, freezer, "2026-12-08 11:00")
    assert _messages(phone) == [FIRST, REPEAT]
    assert len(calls["add_quest"]) == 1 and calls["complete_quest"] == []


async def test_airing_quiet_hours_waits_until_morning(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, start="2026-12-08 22:30")
    await _set(hass, freezer, "2026-12-08 23:00", HUM, "68")
    await at(hass, freezer, "2026-12-08 23:10")
    await at(hass, freezer, "2026-12-09 06:59")
    assert phone == [] and calls["add_quest"] == []
    await at(hass, freezer, "2026-12-09 07:00")
    assert _messages(phone) == [FIRST]
    assert calls["add_quest"][0].data["dedupe_key"] == "airing:schlafzimmer:2026-12-09T07"
    assert calls["add_quest"][0].data["expires"] == _local("2026-12-09 13:00")


async def test_airing_quiet_wait_still_watches_the_window(blueprints, freezer) -> None:
    """F3: aired during the night: no message and no quest in the morning."""
    hass = blueprints
    phone, calls = await _setup(hass, freezer, start="2026-12-08 22:30")
    await _set(hass, freezer, "2026-12-08 23:00", HUM, "68")
    await at(hass, freezer, "2026-12-08 23:10")
    await _set(hass, freezer, "2026-12-08 23:30", WIN, "on")
    await at(hass, freezer, "2026-12-08 23:35")
    # Closed again long before the morning: only the quiet wait can have seen it.
    await _set(hass, freezer, "2026-12-08 23:40", WIN, "off")
    await at(hass, freezer, "2026-12-09 07:00")
    assert _messages(phone) == []
    assert calls["add_quest"] == [] and calls["complete_quest"] == []


async def test_airing_quiet_wait_still_watches_the_reading(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, start="2026-12-08 22:30")
    await _set(hass, freezer, "2026-12-08 23:00", HUM, "68")
    await at(hass, freezer, "2026-12-08 23:10")
    await _set(hass, freezer, "2026-12-09 02:00", HUM, "55")
    await at(hass, freezer, "2026-12-09 02:10")
    await at(hass, freezer, "2026-12-09 07:00")
    assert _messages(phone) == [] and calls["add_quest"] == []


async def test_airing_german_wording_and_person(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(
        hass, freezer, room_name="Wohnzimmer Süd", credit_person="person.you",
        title="Frische Luft",
        first_message="Die Luft im {room} ist dick ({reading}). 5 Minuten lüften hilft.",
        quest_title="{room} 5 Minuten lüften",
    )
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:00")
    assert (phone[0].data["title"], phone[0].data["message"]) == (
        "Frische Luft", "Die Luft im Wohnzimmer Süd ist dick (68 %). 5 Minuten lüften hilft.")
    added = calls["add_quest"][0].data
    assert added["title"] == "Wohnzimmer Süd 5 Minuten lüften"
    assert added["dedupe_key"] == "airing:wohnzimmer_sud:2026-12-08T09"
    await _set(hass, freezer, "2026-12-08 09:10", WIN, "on")
    await at(hass, freezer, "2026-12-08 09:15")
    assert [c.data for c in calls["complete_quest"]] == [
        {"dedupe_key": "airing:wohnzimmer_sud:*", "person": "person.you"}
    ]


async def test_airing_quest_title_is_clamped(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, quest_title="   ")
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:00")
    assert calls["add_quest"][0].data["title"] == "Air the Schlafzimmer for 5 minutes"


# --- without Cuest / Cuest down (Review Focus 2) ------------------------------


async def test_airing_without_cuest(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, cuest=False)
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:00")
    await _set(hass, freezer, "2026-12-08 09:10", WIN, "on")
    await at(hass, freezer, "2026-12-08 09:15")
    assert _messages(phone) == [FIRST] and len(_clears(phone)) == 1
    assert calls["add_quest"] == [] and calls["complete_quest"] == []


async def test_airing_cuest_sensor_unavailable(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    set_cuest_state(hass, state="unavailable")
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:00")
    assert _messages(phone) == [FIRST]
    assert calls["add_quest"] == []


async def test_airing_cuest_down(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, calls = await _setup(
        hass, freezer, cuest_kwargs={"raise_exception": HomeAssistantError("not connected")},
    )
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:00")
    assert len(calls["add_quest"]) == 1
    assert "not connected" in caplog.text
    await at(hass, freezer, "2026-12-08 09:45")
    assert _messages(phone) == [FIRST, REPEAT]
    await _set(hass, freezer, "2026-12-08 09:50", WIN, "on")
    await at(hass, freezer, "2026-12-08 09:55")
    assert len(calls["complete_quest"]) == 1 and len(_clears(phone)) == 1
    assert hass.states.get("automation.t").state == "on"


async def test_airing_cuest_without_add_quest(blueprints, freezer, caplog) -> None:
    """F1: the first message goes out before an old Cuest without add_quest stops the run."""
    hass = blueprints
    phone, _ = await _setup(hass, freezer, cuest_kwargs={"unregistered": ("add_quest",)})
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:00")
    assert _messages(phone) == [FIRST]
    assert "Service not found" in caplog.text
    assert hass.states.get("automation.t").state == "on"


async def test_airing_quest_already_there_is_fine(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, cuest_kwargs={"created": False})
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:00")
    await at(hass, freezer, "2026-12-08 09:45")
    assert _messages(phone) == [FIRST, REPEAT]
    assert not automation_warnings(caplog)


async def test_airing_without_phones(blueprints, freezer) -> None:
    hass = blueprints
    _, calls = await _setup(hass, freezer, notify_devices=[])
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:00")
    assert [c.data for c in calls["add_quest"]] == [QUEST]


GATE = "binary_sensor.luften_sinnvoll"


async def test_airing_waits_for_drier_outside_air(blueprints, freezer) -> None:
    hass = blueprints
    hass.states.async_set(GATE, "off")
    phone, calls = await _setup(hass, freezer, airing_ok=[GATE])
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:30")
    assert phone == [] and calls["add_quest"] == []
    # The outside air gets drier while the room is still damp: remind now.
    await _set(hass, freezer, "2026-12-08 09:40", GATE, "on")
    assert _messages(phone) == [FIRST]
    assert len(calls["add_quest"]) == 1


async def test_airing_gate_on_with_dry_room_does_nothing(blueprints, freezer) -> None:
    hass = blueprints
    hass.states.async_set(GATE, "off")
    phone, calls = await _setup(hass, freezer, airing_ok=[GATE])
    await _set(hass, freezer, "2026-12-08 09:40", GATE, "on")
    await at(hass, freezer, "2026-12-08 10:30")
    assert phone == [] and calls["add_quest"] == []


async def test_airing_no_repeat_once_outside_air_is_wet(blueprints, freezer) -> None:
    hass = blueprints
    hass.states.async_set(GATE, "on")
    phone, calls = await _setup(hass, freezer, airing_ok=[GATE])
    await _set(hass, freezer, "2026-12-08 08:50", HUM, "68")
    await at(hass, freezer, "2026-12-08 09:00")
    await _set(hass, freezer, "2026-12-08 09:10", GATE, "off")
    await at(hass, freezer, "2026-12-08 11:00")
    assert _messages(phone) == [FIRST]
