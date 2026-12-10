"""Leaving home (lights off, open windows) and smoke alarm blueprints."""

from __future__ import annotations

import pytest

from homeassistant.core import ServiceCall
from homeassistant.exceptions import HomeAssistantError
from pytest_homeassistant_custom_component.common import async_mock_service

from blueprint_harness import (
    add_automation,
    at,
    automation_warnings,
    mock_cuest,
    mock_old_phone,
    mock_phone,
    record_service_calls,
    settle,
)

LEAVING = "leaving_home.yaml"
SMOKE = "smoke_alarm.yaml"
ADA = "person.ada"
BEN = "person.ben"
LIGHTS = ["light.kueche", "light.wohnzimmer"]
KUECHE = "binary_sensor.kueche_fenster"
BAD = "binary_sensor.bad_fenster"
DOOR = "binary_sensor.balkontuer"


def _messages(phone) -> list[str]:
    return [c.data["message"] for c in phone if c.data["message"] != "clear_notification"]


def failing_service(hass, domain: str, service: str) -> list[ServiceCall]:
    calls: list[ServiceCall] = []

    async def handle(call: ServiceCall) -> None:
        calls.append(call)
        raise HomeAssistantError("light bridge unreachable")

    hass.services.async_register(domain, service, handle)
    return calls


# --- leaving home ---------------------------------------------------------------


REMOVED_PHONE = "0123456789abcdef0123456789abcdef"  # a device id no longer in the registry


def _phones(hass, device: str, old_phones: bool) -> list[str]:
    """The phone list; with old_phones an old and a removed phone come first."""
    return [mock_old_phone(hass), REMOVED_PHONE, device] if old_phones else [device]


async def _leaving(hass, freezer, *, start="2026-12-08 10:00", windows=(KUECHE, BAD), lights_fail=False,
                   old_phones=False, **inputs):
    await at(hass, freezer, start)
    device, phone = mock_phone(hass)
    if lights_fail:
        off = failing_service(hass, "light", "turn_off")
    else:
        off = async_mock_service(hass, "light", "turn_off")
    also = async_mock_service(hass, "homeassistant", "turn_off")
    for person in (ADA, BEN):
        hass.states.async_set(person, "home")
    names = {KUECHE: "Küche Fenster", BAD: "Bad Fenster", DOOR: "Balkontür"}
    for w in windows:
        hass.states.async_set(w, "off", {"friendly_name": names[w]})
    config = {"persons": [ADA, BEN], "lights": LIGHTS,
              "notify_devices": _phones(hass, device, old_phones)}
    if windows:
        config["windows"] = list(windows)
    config.update(inputs)
    await add_automation(hass, LEAVING, config)
    return phone, off, also


async def _away(hass, freezer, when: str, *persons: str, state: str = "not_home") -> None:
    await at(hass, freezer, when)
    for person in persons or (ADA, BEN):
        hass.states.async_set(person, state)
    await settle(hass)


async def _open(hass, *windows: str, state: str = "on") -> None:
    for w in windows:
        hass.states.async_set(w, state, hass.states.get(w).attributes)
    await settle(hass)


async def test_leaving_home(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, off, also = await _leaving(hass, freezer)
    await _open(hass, KUECHE)
    await _away(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:04")
    assert off == [] and phone == []
    await at(hass, freezer, "2026-12-08 11:05")
    assert [c.data for c in off] == [{"entity_id": LIGHTS}]
    assert also == []
    assert [(c.data["title"], c.data["message"]) for c in phone] == [
        ("Everyone left", "Lights are off. Still open: Küche Fenster.")
    ]
    assert phone[0].data["data"]["tag"] == "cuest-leaving-t"
    assert not automation_warnings(caplog)


async def test_leaving_no_window_open_no_message(blueprints, freezer) -> None:
    hass = blueprints
    phone, off, _ = await _leaving(hass, freezer)
    await _open(hass, BAD, state="unavailable")
    await _away(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:05")
    assert len(off) == 1 and phone == []


@pytest.mark.parametrize("open_,and_word,text", [
    ((KUECHE, BAD), None, "Küche Fenster and Bad Fenster"),
    ((KUECHE, BAD, DOOR), None, "Küche Fenster, Bad Fenster and Balkontür"),
    ((KUECHE, DOOR), "und", "Küche Fenster und Balkontür"),
])
async def test_leaving_names_open_windows(blueprints, freezer, open_, and_word, text) -> None:
    hass = blueprints
    inputs = {"and_word": and_word} if and_word else {}
    phone, _, _ = await _leaving(hass, freezer, windows=(KUECHE, BAD, DOOR), **inputs)
    await _open(hass, *open_)
    await _away(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:05")
    assert _messages(phone) == [f"Lights are off. Still open: {text}."]


async def test_leaving_also_off(blueprints, freezer) -> None:
    hass = blueprints
    others = ["switch.kaffeemaschine", "media_player.wohnzimmer"]
    _, off, also = await _leaving(hass, freezer, also_off=others)
    await _away(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:05")
    assert len(off) == 1
    assert [c.data for c in also] == [{"entity_id": others}]


async def test_leaving_not_while_someone_is_home(blueprints, freezer) -> None:
    hass = blueprints
    phone, off, _ = await _leaving(hass, freezer)
    await _open(hass, KUECHE)
    await _away(hass, freezer, "2026-12-08 11:00", ADA)
    await at(hass, freezer, "2026-12-08 12:00")
    assert off == [] and phone == []


async def test_leaving_short_trip_does_nothing(blueprints, freezer) -> None:
    hass = blueprints
    _, off, _ = await _leaving(hass, freezer)
    await _away(hass, freezer, "2026-12-08 11:00")
    await _away(hass, freezer, "2026-12-08 11:03", ADA, state="home")
    await at(hass, freezer, "2026-12-08 12:00")
    assert off == []


async def test_leaving_away_delay_input(blueprints, freezer) -> None:
    hass = blueprints
    _, off, _ = await _leaving(hass, freezer, away_delay={"hours": 0, "minutes": 15, "seconds": 0})
    await _away(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:14")
    assert off == []
    await at(hass, freezer, "2026-12-08 11:15")
    assert len(off) == 1


async def test_leaving_at_night_has_no_quiet_hours(blueprints, freezer) -> None:
    hass = blueprints
    phone, off, _ = await _leaving(hass, freezer, start="2026-12-08 23:00")
    await _open(hass, BAD)
    await _away(hass, freezer, "2026-12-08 23:30")
    await at(hass, freezer, "2026-12-08 23:35")
    assert len(off) == 1 and _messages(phone) == ["Lights are off. Still open: Bad Fenster."]


async def test_leaving_without_windows_or_phones(blueprints, freezer) -> None:
    hass = blueprints
    phone, off, _ = await _leaving(hass, freezer, windows=(), notify_devices=[])
    await _away(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:05")
    assert len(off) == 1 and phone == []


async def test_leaving_lights_that_fail_still_tell_you(blueprints, freezer) -> None:
    hass = blueprints
    phone, off, _ = await _leaving(hass, freezer, lights_fail=True)
    await _open(hass, KUECHE)
    await _away(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:05")
    assert len(off) == 1
    assert _messages(phone) == ["Lights are off. Still open: Küche Fenster."]


async def test_leaving_old_phone_does_not_stop_the_message(blueprints, freezer) -> None:
    """I2: an old and a removed phone listed first are skipped; the working phone still hears."""
    hass = blueprints
    phone, _, _ = await _leaving(hass, freezer, old_phones=True)
    await _open(hass, KUECHE)
    await _away(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:05")
    assert _messages(phone) == ["Lights are off. Still open: Küche Fenster."]


async def test_leaving_german_wording(blueprints, freezer) -> None:
    hass = blueprints
    phone, _, _ = await _leaving(
        hass, freezer, title="Alle weg", message="Licht ist aus. Noch offen: {windows}.",
        and_word="und",
    )
    await _open(hass, KUECHE, BAD)
    await _away(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:05")
    assert [(c.data["title"], c.data["message"]) for c in phone] == [
        ("Alle weg", "Licht ist aus. Noch offen: Küche Fenster und Bad Fenster.")
    ]


# --- smoke alarm ------------------------------------------------------------------

RAUCH = "binary_sensor.feuermelder_rauch"
RAUCH2 = "binary_sensor.keller_rauch"
PLAYING = "media_player.kueche"
PAUSED = "media_player.wohnzimmer"
SIREN = "siren.flur"
ALARM = "Smoke detected: Feuermelder Rauch. Lights are on full. Check the house and get safe."
CLEAR = "Feuermelder Rauch stopped. All clear."
CRITICAL = {
    "push": {"sound": {"name": "default", "critical": 1, "volume": 1.0}},
    "ttl": 0,
    "priority": "high",
    "channel": "alarm_stream",
    "tag": "cuest-smoke",
}


class Services(dict):
    """Mocked smoke alarm services by name."""


async def _smoke(hass, freezer, *, start="2026-12-09 02:00", lights_fail=False, old_phones=False,
                 **inputs):
    await at(hass, freezer, start)
    device, phone = mock_phone(hass)
    calls = Services()
    if lights_fail:
        calls["light_on"] = failing_service(hass, "light", "turn_on")
    else:
        calls["light_on"] = async_mock_service(hass, "light", "turn_on")
    calls["pause"] = async_mock_service(hass, "media_player", "media_pause")
    calls["siren_on"] = async_mock_service(hass, "siren", "turn_on")
    calls["siren_off"] = async_mock_service(hass, "siren", "turn_off")
    hass.states.async_set(RAUCH, "off", {"friendly_name": "Feuermelder Rauch", "device_class": "smoke"})
    hass.states.async_set(RAUCH2, "off", {"friendly_name": "Keller Rauch", "device_class": "smoke"})
    hass.states.async_set(PLAYING, "playing")
    hass.states.async_set(PAUSED, "paused")
    config = {
        "smoke_sensors": [RAUCH, RAUCH2],
        "lights": LIGHTS,
        "media_players": [PLAYING, PAUSED],
        "siren": [SIREN],
        "notify_devices": _phones(hass, device, old_phones),
    }
    config.update(inputs)
    await add_automation(hass, SMOKE, config)
    return phone, calls


async def _smoke_set(hass, freezer, when: str, entity: str, state: str) -> None:
    await at(hass, freezer, when)
    hass.states.async_set(entity, state, hass.states.get(entity).attributes)
    await settle(hass)


async def test_smoke_alarm(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, calls = await _smoke(hass, freezer)
    cuest = mock_cuest(hass)
    order = record_service_calls(hass)
    await _smoke_set(hass, freezer, "2026-12-09 03:00", RAUCH, "on")  # quiet hours
    assert [c.data for c in calls["light_on"]] == [
        {"entity_id": LIGHTS, "brightness_pct": 100, "color_temp_kelvin": 4000}
    ]
    assert [c.data for c in calls["pause"]] == [{"entity_id": [PLAYING]}]
    assert [c.data for c in calls["siren_on"]] == [{"entity_id": [SIREN]}]
    assert [(c.data["title"], c.data["message"]) for c in phone] == [("Smoke alarm", ALARM)]
    assert phone[0].data["data"] == CRITICAL
    # Still smoky: no all clear.
    await at(hass, freezer, "2026-12-09 03:30")
    assert len(phone) == 1
    await _smoke_set(hass, freezer, "2026-12-09 03:40", RAUCH, "off")
    await at(hass, freezer, "2026-12-09 03:40:30")
    assert len(phone) == 1
    await at(hass, freezer, "2026-12-09 03:41")
    await at(hass, freezer, "2026-12-09 03:42")
    assert [(c.data["title"], c.data["message"]) for c in phone][1:] == [("All clear", CLEAR)]
    assert phone[1].data["data"] == {"tag": "cuest-smoke"}
    assert [c.data for c in calls["siren_off"]] == [{"entity_id": [SIREN]}]
    # Alarms are not games: Cuest is never called.
    assert all(not s.startswith("cuest.") for s in order)
    assert all(c == [] for c in cuest.values())
    assert not automation_warnings(caplog)


async def test_smoke_all_clear_needs_one_quiet_minute(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _smoke(hass, freezer)
    await _smoke_set(hass, freezer, "2026-12-09 03:00", RAUCH, "on")
    await _smoke_set(hass, freezer, "2026-12-09 03:10", RAUCH, "off")
    await _smoke_set(hass, freezer, "2026-12-09 03:10:40", RAUCH, "on")
    await at(hass, freezer, "2026-12-09 03:20")
    assert _messages(phone) == [ALARM]
    await _smoke_set(hass, freezer, "2026-12-09 03:25", RAUCH, "off")
    await at(hass, freezer, "2026-12-09 03:27")
    assert _messages(phone) == [ALARM, CLEAR]


async def test_smoke_all_clear_needs_every_sensor_off(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _smoke(hass, freezer)
    await _smoke_set(hass, freezer, "2026-12-09 03:00", RAUCH, "on")
    await _smoke_set(hass, freezer, "2026-12-09 03:02", RAUCH2, "on")
    await _smoke_set(hass, freezer, "2026-12-09 03:10", RAUCH, "off")
    await at(hass, freezer, "2026-12-09 03:20")
    assert _messages(phone) == [ALARM]
    await _smoke_set(hass, freezer, "2026-12-09 03:30", RAUCH2, "off")
    await at(hass, freezer, "2026-12-09 03:32")
    assert _messages(phone) == [ALARM, CLEAR]


async def test_smoke_sensor_gone_is_never_all_clear(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _smoke(hass, freezer)
    await _smoke_set(hass, freezer, "2026-12-09 03:00", RAUCH, "on")
    await _smoke_set(hass, freezer, "2026-12-09 03:10", RAUCH, "unavailable")
    await at(hass, freezer, "2026-12-09 04:00")
    await at(hass, freezer, "2026-12-09 05:01")
    assert _messages(phone) == [ALARM] and calls["siren_off"] == []
    # After 2 h the run ends; a new alarm sounds again.
    await _smoke_set(hass, freezer, "2026-12-09 05:10", RAUCH, "on")
    assert _messages(phone) == [ALARM, ALARM]


async def test_smoke_names_every_sensor_on(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _smoke(hass, freezer)
    await at(hass, freezer, "2026-12-09 03:00")
    hass.states.async_set(RAUCH2, "on", hass.states.get(RAUCH2).attributes)
    hass.states.async_set(RAUCH, "on", hass.states.get(RAUCH).attributes)
    await settle(hass)
    assert _messages(phone) == [
        "Smoke detected: Feuermelder Rauch and Keller Rauch. Lights are on full. "
        "Check the house and get safe."
    ]


async def test_smoke_minimal_inputs(blueprints, freezer) -> None:
    """No players, no siren, no phones: the lights still go on."""
    hass = blueprints
    phone, calls = await _smoke(hass, freezer, media_players=[], siren=[], notify_devices=[])
    await _smoke_set(hass, freezer, "2026-12-09 03:00", RAUCH, "on")
    assert len(calls["light_on"]) == 1
    assert calls["pause"] == [] and calls["siren_on"] == [] and phone == []
    await _smoke_set(hass, freezer, "2026-12-09 03:10", RAUCH, "off")
    await at(hass, freezer, "2026-12-09 03:12")
    assert calls["siren_off"] == []


async def test_smoke_no_player_playing(blueprints, freezer) -> None:
    hass = blueprints
    _, calls = await _smoke(hass, freezer)
    hass.states.async_set(PLAYING, "idle")
    await _smoke_set(hass, freezer, "2026-12-09 03:00", RAUCH, "on")
    assert calls["pause"] == []


async def test_smoke_lights_that_fail_still_alert(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _smoke(hass, freezer, lights_fail=True)
    await _smoke_set(hass, freezer, "2026-12-09 03:00", RAUCH, "on")
    assert len(calls["light_on"]) == 1
    assert _messages(phone) == [ALARM] and len(calls["siren_on"]) == 1
    await _smoke_set(hass, freezer, "2026-12-09 03:10", RAUCH, "off")
    await at(hass, freezer, "2026-12-09 03:12")
    assert _messages(phone) == [ALARM, CLEAR]


async def test_smoke_old_phone_listed_first(blueprints, freezer, caplog) -> None:
    """I2: an old phone (entry not loaded) and a removed one never silence the others."""
    hass = blueprints
    phone, calls = await _smoke(hass, freezer, old_phones=True)
    await _smoke_set(hass, freezer, "2026-12-09 03:00", RAUCH, "on")
    assert _messages(phone) == [ALARM]
    assert phone[0].data["data"] == CRITICAL
    await _smoke_set(hass, freezer, "2026-12-09 03:10", RAUCH, "off")
    await at(hass, freezer, "2026-12-09 03:12")
    assert _messages(phone) == [ALARM, CLEAR]
    assert len(calls["siren_off"]) == 1
    assert "Service not found" not in caplog.text


async def test_smoke_a_player_that_cannot_pause(blueprints, freezer) -> None:
    """M1: one player refusing to pause does not keep the others playing."""
    hass = blueprints
    _, calls = await _smoke(hass, freezer)
    paused: list[str] = []

    async def pause(call: ServiceCall) -> None:
        entity = call.data["entity_id"][0]
        if entity == "media_player.tv":
            raise HomeAssistantError("Entity does not support this action")
        paused.append(entity)

    hass.services.async_register("media_player", "media_pause", pause)
    hass.states.async_set("media_player.tv", "playing")
    await add_automation(hass, SMOKE, {
        "smoke_sensors": [RAUCH], "lights": LIGHTS,
        "media_players": ["media_player.tv", PLAYING, PAUSED],
    })
    await _smoke_set(hass, freezer, "2026-12-09 03:00", RAUCH, "on")
    assert paused == [PLAYING]


async def test_smoke_german_wording(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _smoke(
        hass, freezer, title="Rauchalarm", message="Rauch: {sensors}. Licht ist an. Raus hier.",
        clear_title="Entwarnung", clear_message="{sensors}: kein Rauch mehr.", and_word="und",
    )
    await _smoke_set(hass, freezer, "2026-12-09 03:00", RAUCH, "on")
    await _smoke_set(hass, freezer, "2026-12-09 03:10", RAUCH, "off")
    await at(hass, freezer, "2026-12-09 03:12")
    assert [(c.data["title"], c.data["message"]) for c in phone] == [
        ("Rauchalarm", "Rauch: Feuermelder Rauch. Licht ist an. Raus hier."),
        ("Entwarnung", "Feuermelder Rauch: kein Rauch mehr."),
    ]


async def test_leaving_runs_once_while_a_phone_flickers(blueprints, freezer) -> None:
    """A phone that drops to unknown for a second must not count as a new leave."""
    hass = blueprints
    from homeassistant.setup import async_setup_component
    assert await async_setup_component(hass, "zone", {})
    phone, off, _ = await _leaving(hass, freezer)
    await _open(hass, KUECHE)
    await _away(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:05")
    assert len(off) == 1 and len(_messages(phone)) == 1
    for minute in ("11:20", "11:40", "12:00"):
        await _away(hass, freezer, f"2026-12-08 {minute}", ADA, state="unknown")
        await _away(hass, freezer, f"2026-12-08 {minute}", ADA)
        await at(hass, freezer, f"2026-12-08 {minute[:3]}{int(minute[3:]) + 6:02d}")
    assert len(off) == 1 and len(_messages(phone)) == 1


async def test_leaving_again_after_coming_home(blueprints, freezer) -> None:
    hass = blueprints
    from homeassistant.setup import async_setup_component
    assert await async_setup_component(hass, "zone", {})
    _, off, _ = await _leaving(hass, freezer)
    await _away(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:05")
    await _away(hass, freezer, "2026-12-08 15:00", ADA, state="home")
    await _away(hass, freezer, "2026-12-08 16:00", ADA)
    await at(hass, freezer, "2026-12-08 16:05")
    assert len(off) == 2


async def test_leaving_also_off_skips_what_is_already_off(blueprints, freezer) -> None:
    """Samsung TVs toggle power on "off": an already-off TV must not get the call."""
    hass = blueprints
    tv, coffee, plug = "media_player.tv", "switch.kaffeemaschine", "switch.plug"
    hass.states.async_set(tv, "off")
    hass.states.async_set(coffee, "on")
    hass.states.async_set(plug, "unavailable")
    _, _, also = await _leaving(hass, freezer, also_off=[tv, coffee, plug])
    await _away(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:05")
    assert [c.data for c in also] == [{"entity_id": [coffee]}]


async def test_leaving_also_off_all_off_makes_no_call(blueprints, freezer) -> None:
    hass = blueprints
    hass.states.async_set("media_player.tv", "standby")
    _, off, also = await _leaving(hass, freezer, also_off=["media_player.tv"])
    await _away(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:05")
    assert len(off) == 1 and also == []
