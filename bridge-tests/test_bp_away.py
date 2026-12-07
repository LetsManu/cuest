"""Heating eco while away: eco switch on when everyone is away, off at home or on the way home."""

from __future__ import annotations

from blueprint_harness import add_automation, at, automation_warnings, settle

AWAY = "heating_away.yaml"
P1 = "person.manuel"
P2 = "person.alex"
ECO = "input_boolean.heizung_eco"
DIR = "sensor.home_nearest_direction_of_travel"
DIST = "sensor.home_nearest_distance"


async def _setup(hass, freezer, *, persons=(P1,), proximity=False, start="2026-12-08 07:00", **inputs):
    await at(hass, freezer, start)
    for p in persons:
        hass.states.async_set(p, "home")
    hass.states.async_set(ECO, "off")
    config = {"persons": list(persons), "eco_switch": ECO, **inputs}
    if proximity:
        hass.states.async_set(DIR, "stationary")
        hass.states.async_set(DIST, "0", {"unit_of_measurement": "m"})
        config.update(direction=[DIR], distance=[DIST])
    calls: list[str] = []

    async def on(call):
        calls.append("on")
        hass.states.async_set(ECO, "on")

    async def off(call):
        calls.append("off")
        hass.states.async_set(ECO, "off")

    hass.services.async_register("input_boolean", "turn_on", on)
    hass.services.async_register("input_boolean", "turn_off", off)
    await add_automation(hass, AWAY, config)
    return calls


async def _state(hass, freezer, when, entity, state, attrs=None):
    await at(hass, freezer, when)
    hass.states.async_set(entity, state, attrs or {})
    await settle(hass)


async def test_eco_after_everyone_is_away_and_off_at_home(blueprints, freezer, caplog) -> None:
    hass = blueprints
    calls = await _setup(hass, freezer)
    await _state(hass, freezer, "2026-12-08 07:30", P1, "not_home")
    await at(hass, freezer, "2026-12-08 07:40")
    assert calls == []
    await at(hass, freezer, "2026-12-08 07:45")
    assert calls == ["on"]
    await _state(hass, freezer, "2026-12-08 17:00", P1, "home")
    assert calls == ["on", "off"]
    assert automation_warnings(caplog) == []


async def test_one_person_home_keeps_it_warm(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _setup(hass, freezer, persons=(P1, P2))
    await _state(hass, freezer, "2026-12-08 07:30", P1, "not_home")
    await at(hass, freezer, "2026-12-08 09:00")
    assert calls == []
    await _state(hass, freezer, "2026-12-08 09:00", P2, "not_home")
    await at(hass, freezer, "2026-12-08 09:15")
    assert calls == ["on"]


async def test_on_the_way_home_warms_up(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _setup(hass, freezer, proximity=True)
    await _state(hass, freezer, "2026-12-08 07:30", P1, "not_home")
    await _state(hass, freezer, "2026-12-08 07:31", DIR, "away_from")
    await _state(hass, freezer, "2026-12-08 07:50", DIST, "30000", {"unit_of_measurement": "m"})
    await _state(hass, freezer, "2026-12-08 08:00", DIR, "stationary")
    await at(hass, freezer, "2026-12-08 08:20")
    assert calls == ["on"]
    # Heading home, still far: eco stays.
    await _state(hass, freezer, "2026-12-08 16:30", DIR, "towards")
    assert calls == ["on"]
    # Closer than 25 km: warm up.
    await _state(hass, freezer, "2026-12-08 16:40", DIST, "24000", {"unit_of_measurement": "m"})
    assert calls == ["on", "off"]
    # A traffic light: no flip back.
    await _state(hass, freezer, "2026-12-08 16:45", DIR, "stationary")
    await at(hass, freezer, "2026-12-08 16:55")
    assert calls == ["on", "off"]
    # A long stop: eco again after 20 minutes.
    await at(hass, freezer, "2026-12-08 17:05")
    assert calls == ["on", "off", "on"]


async def test_distance_in_km(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _setup(hass, freezer, proximity=True, near_km=10)
    hass.states.async_set(ECO, "on")
    hass.states.async_set(P1, "not_home")
    await _state(hass, freezer, "2026-12-08 12:00", DIST, "12", {"unit_of_measurement": "km"})
    await _state(hass, freezer, "2026-12-08 12:01", DIR, "towards")
    assert calls == []
    await _state(hass, freezer, "2026-12-08 12:05", DIST, "9.5", {"unit_of_measurement": "km"})
    assert calls == ["off"]
