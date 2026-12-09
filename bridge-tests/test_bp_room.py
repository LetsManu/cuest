"""Room climate blueprint: hold a target helper, bedtime hold, rest band, room sensor feed."""

from __future__ import annotations

from homeassistant.core import ServiceCall

from blueprint_harness import add_automation, at, automation_warnings, settle

ROOM = "room_climate.yaml"
A = "climate.schlafzimmer"
B = "climate.schlafzimmer_2"
TARGET = "input_number.heizung_schlafzimmer"
HOLD = "input_number.heizung_schlafzimmer_nacht"
SENSOR = "sensor.schlafzimmer_temperatur"
EXT = "number.thermostat_schlafzimmer_external_temperature_input"
SEL = "select.thermostat_schlafzimmer_sensor"
ECO = "input_boolean.heizung_eco"


def mock_world(hass, climates: dict[str, tuple], target: float = 20, hold: float | None = None):
    """Climates (mode, setpoint, current), helpers and the services that change them.

    Returns all calls as (service, entity, value) in call order.
    """
    for entity, (mode, temp, cur) in climates.items():
        hass.states.async_set(entity, mode, {"temperature": temp, "current_temperature": cur,
                                             "min_temp": 5, "max_temp": 30,
                                             "hvac_modes": ["off", "heat"]})
    hass.states.async_set(TARGET, str(target), {"min": 5, "max": 28, "step": 0.5})
    if hold is not None:
        hass.states.async_set(HOLD, str(hold), {"min": 5, "max": 28, "step": 0.5})
    calls: list[tuple] = []

    def handler(service: str, key: str):
        async def handle(call: ServiceCall) -> None:
            ids = call.data["entity_id"]
            for entity in [ids] if isinstance(ids, str) else ids:
                value = call.data[key]
                calls.append((service, entity, value))
                old = hass.states.get(entity)
                attrs = dict(old.attributes) if old else {}
                if service == "climate.set_temperature":
                    attrs["temperature"] = value
                    hass.states.async_set(entity, old.state, attrs)
                else:
                    hass.states.async_set(entity, str(value), attrs)

        return handle

    for service, key in (("climate.set_temperature", "temperature"),
                         ("input_number.set_value", "value"),
                         ("number.set_value", "value"),
                         ("select.select_option", "option")):
        domain, name = service.split(".")
        hass.services.async_register(domain, name, handler(service, key))
    return calls


async def _setup(hass, freezer, *, start="2026-12-08 10:00", climates=None, target=20,
                 hold=None, **inputs):
    await at(hass, freezer, start)
    climates = climates or {A: ("heat", 20, 19.0)}
    calls = mock_world(hass, climates, target, hold)
    config = {"climates": list(climates), "target": TARGET, **inputs}
    await add_automation(hass, ROOM, config)
    return calls


def _climate(hass, entity: str, mode: str | None = None, **attrs) -> None:
    old = hass.states.get(entity)
    hass.states.async_set(entity, mode or old.state, {**old.attributes, **attrs})


async def test_dial_is_set_back_to_the_target(blueprints, freezer, caplog) -> None:
    hass = blueprints
    calls = await _setup(hass, freezer)
    _climate(hass, A, temperature=24)
    await settle(hass)
    assert calls == [("climate.set_temperature", A, 20.0)]
    assert hass.states.get(A).attributes["temperature"] == 20.0
    assert automation_warnings(caplog) == []


async def test_new_target_reaches_every_heating_thermostat(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _setup(hass, freezer, climates={A: ("heat", 20, 19), B: ("off", 20, 19)})
    hass.states.async_set(TARGET, "21.5", {"min": 5, "max": 28, "step": 0.5})
    await settle(hass)
    # B is off (an open window, summer): left alone.
    assert calls == [("climate.set_temperature", A, 21.5)]


async def test_thermostat_back_on_gets_the_target(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _setup(hass, freezer, climates={A: ("off", 20, 19)})
    hass.states.async_set(TARGET, "22", {"min": 5, "max": 28, "step": 0.5})
    await settle(hass)
    assert calls == []
    _climate(hass, A, "heat")
    await settle(hass)
    assert calls == [("climate.set_temperature", A, 22.0)]


async def test_target_is_kept_inside_the_thermostat_range(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _setup(hass, freezer)
    hass.states.async_set(TARGET, "35", {"min": 5, "max": 40, "step": 0.5})
    await settle(hass)
    assert calls == [("climate.set_temperature", A, 30.0)]


async def test_bedtime_hold(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _setup(hass, freezer, start="2026-12-08 21:00", hold=5, night_hold=HOLD)
    await at(hass, freezer, "2026-12-08 22:00:00")
    # The current target is stored for the night; the room already has it.
    assert calls == [("input_number.set_value", HOLD, 20.0)]
    calls.clear()
    # A dashboard change overnight waits for the morning.
    await at(hass, freezer, "2026-12-08 23:00")
    hass.states.async_set(TARGET, "18", {"min": 5, "max": 28, "step": 0.5})
    await settle(hass)
    assert calls == []
    # The dial is set back to the bedtime value, not the new target.
    await at(hass, freezer, "2026-12-09 02:00")
    _climate(hass, A, temperature=25)
    await settle(hass)
    assert calls == [("climate.set_temperature", A, 20.0)]
    calls.clear()
    await at(hass, freezer, "2026-12-09 05:30:00")
    # Morning: the hold is cleared and the new target applies.
    assert calls == [("input_number.set_value", HOLD, 5.0), ("climate.set_temperature", A, 18.0)]


async def test_bedtime_hold_after_a_missed_bedtime(blueprints, freezer) -> None:
    """Home Assistant was down at bedtime: the first run of the night stores the hold."""
    hass = blueprints
    calls = await _setup(hass, freezer, start="2026-12-08 23:05", hold=5, night_hold=HOLD)
    await at(hass, freezer, "2026-12-08 23:10")
    assert calls == [("input_number.set_value", HOLD, 20.0)]
    hass.states.async_set(TARGET, "18", {"min": 5, "max": 28, "step": 0.5})
    await settle(hass)
    assert len(calls) == 1


async def test_old_hold_is_cleared_by_day(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _setup(hass, freezer, start="2026-12-08 12:05", hold=16, night_hold=HOLD)
    await at(hass, freezer, "2026-12-08 12:10")
    assert calls == [("input_number.set_value", HOLD, 5.0)]


async def test_no_bedtime_hold_without_helper(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _setup(hass, freezer, start="2026-12-08 23:00")
    hass.states.async_set(TARGET, "18", {"min": 5, "max": 28, "step": 0.5})
    await settle(hass)
    assert calls == [("climate.set_temperature", A, 18.0)]


async def test_rest_band(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _setup(hass, freezer, climates={A: ("heat", 20, 19.0)}, rest_band=1)
    _climate(hass, A, current_temperature=20.0)
    await settle(hass)
    assert calls == [("climate.set_temperature", A, 5.0)]
    # Cooling inside the band: still resting.
    _climate(hass, A, current_temperature=19.4)
    await settle(hass)
    assert len(calls) == 1
    # The dial while resting is set back to rest.
    _climate(hass, A, temperature=22)
    await settle(hass)
    assert calls[-1] == ("climate.set_temperature", A, 5.0)
    # One degree below the target: heat again.
    _climate(hass, A, current_temperature=19.0)
    await settle(hass)
    assert calls[-1] == ("climate.set_temperature", A, 20.0)
    # Warming inside the band: keeps heating.
    _climate(hass, A, current_temperature=19.6)
    await settle(hass)
    assert calls[-1] == ("climate.set_temperature", A, 20.0) and len(calls) == 3


async def test_room_sensor_feeds_the_thermostat(blueprints, freezer) -> None:
    hass = blueprints
    hass.states.async_set(SENSOR, "18.0", {"device_class": "temperature"})
    hass.states.async_set(EXT, "0")
    hass.states.async_set(SEL, "internal")
    calls = await _setup(hass, freezer, climates={A: ("heat", 20, 23.0)}, rest_band=1,
                         room_sensor=[SENSOR], external_inputs=[EXT], sensor_selects=[SEL])
    hass.states.async_set(SENSOR, "18.4", {"device_class": "temperature"})
    await settle(hass)
    assert calls == [("select.select_option", SEL, "external"), ("number.set_value", EXT, 18.4)]
    calls.clear()
    # The room sensor, not the warm thermostat reading, decides the rest band.
    hass.states.async_set(SENSOR, "20.1", {"device_class": "temperature"})
    await settle(hass)
    assert calls == [("number.set_value", EXT, 20.1), ("climate.set_temperature", A, 5.0)]
    calls.clear()
    # Repeated every 10 minutes.
    await at(hass, freezer, "2026-12-08 10:10:00")
    assert calls == [("number.set_value", EXT, 20.1)]
    calls.clear()
    # No reading: the thermostat goes back to its own sensor.
    hass.states.async_set(SENSOR, "unavailable", {"device_class": "temperature"})
    await settle(hass)
    assert calls[0] == ("select.select_option", SEL, "internal")


async def test_nothing_to_do_when_in_line(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _setup(hass, freezer)
    await at(hass, freezer, "2026-12-08 10:10:00")
    _climate(hass, A, current_temperature=19.5)
    await settle(hass)
    assert calls == []


async def test_rest_on_a_thermostat_that_clamps(blueprints, freezer) -> None:
    """Minimum 7 and step 0.5: rest is sent as 7 and still counts as resting."""
    hass = blueprints
    calls = await _setup(hass, freezer, climates={A: ("heat", 20, 19.0)}, rest_band=1)
    _climate(hass, A, min_temp=7)
    await settle(hass)
    _climate(hass, A, current_temperature=20.2)
    await settle(hass)
    assert calls == [("climate.set_temperature", A, 7.0)]
    _climate(hass, A, current_temperature=19.5)
    await settle(hass)
    assert len(calls) == 1


async def test_target_on_the_thermostat_step(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _setup(hass, freezer)
    hass.states.async_set(TARGET, "20.3", {"min": 5, "max": 28, "step": 0.1})
    await settle(hass)
    assert calls == [("climate.set_temperature", A, 20.5)]
    await at(hass, freezer, "2026-12-08 10:10:00")
    assert len(calls) == 1


async def test_raised_target_ends_a_rest(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _setup(hass, freezer, climates={A: ("heat", 20, 19.0)}, rest_band=1)
    _climate(hass, A, current_temperature=20.5)
    await settle(hass)
    assert calls == [("climate.set_temperature", A, 5.0)]
    hass.states.async_set(TARGET, "21", {"min": 5, "max": 28, "step": 0.5})
    await settle(hass)
    assert calls[-1] == ("climate.set_temperature", A, 21.0)


async def test_removed_room_sensor_returns_to_internal(blueprints, freezer) -> None:
    hass = blueprints
    hass.states.async_set(SEL, "external")
    calls = await _setup(hass, freezer, sensor_selects=[SEL])
    await at(hass, freezer, "2026-12-08 10:10:00")
    assert calls == [("select.select_option", SEL, "internal")]


async def test_eco_lowers_the_room(blueprints, freezer) -> None:
    hass = blueprints
    hass.states.async_set(ECO, "off")
    calls = await _setup(hass, freezer, eco_switch=[ECO], eco_drop=3)
    hass.states.async_set(ECO, "on")
    await settle(hass)
    assert calls == [("climate.set_temperature", A, 17.0)]
    # The dial is set back to the eco value.
    _climate(hass, A, temperature=22)
    await settle(hass)
    assert calls[-1] == ("climate.set_temperature", A, 17.0)
    hass.states.async_set(ECO, "off")
    await settle(hass)
    assert calls[-1] == ("climate.set_temperature", A, 20.0)


async def test_eco_at_bedtime_stores_the_plain_target(blueprints, freezer) -> None:
    hass = blueprints
    hass.states.async_set(ECO, "on")
    calls = await _setup(hass, freezer, start="2026-12-08 21:55", hold=5, night_hold=HOLD,
                         eco_switch=[ECO], eco_drop=3)
    await at(hass, freezer, "2026-12-08 22:00:00")
    assert ("input_number.set_value", HOLD, 20.0) in calls
    assert calls[-1] == ("climate.set_temperature", A, 17.0)
    # Home at night: back to the bedtime value, not a dashboard change.
    hass.states.async_set(TARGET, "18", {"min": 5, "max": 28, "step": 0.5})
    await settle(hass)
    hass.states.async_set(ECO, "off")
    await settle(hass)
    assert calls[-1] == ("climate.set_temperature", A, 20.0)


VAC = "input_boolean.heizung_urlaub"


async def test_vacation_caps_the_room(blueprints, freezer) -> None:
    hass = blueprints
    hass.states.async_set(VAC, "off")
    hass.states.async_set(ECO, "off")
    calls = await _setup(hass, freezer, eco_switch=[ECO], eco_drop=3,
                         vacation_switch=[VAC], vacation_temperature=16)
    hass.states.async_set(VAC, "on")
    await settle(hass)
    assert calls == [("climate.set_temperature", A, 16.0)]
    # Eco on top of vacation: the lower one wins.
    hass.states.async_set(ECO, "on")
    await settle(hass)
    assert calls[-1] == ("climate.set_temperature", A, 16.0)
    hass.states.async_set(VAC, "off")
    await settle(hass)
    assert calls[-1] == ("climate.set_temperature", A, 17.0)
    hass.states.async_set(ECO, "off")
    await settle(hass)
    assert calls[-1] == ("climate.set_temperature", A, 20.0)


async def test_vacation_never_raises_a_cool_room(blueprints, freezer) -> None:
    hass = blueprints
    hass.states.async_set(VAC, "on")
    calls = await _setup(hass, freezer, target=15, vacation_switch=[VAC], vacation_temperature=16)
    _climate(hass, A, temperature=22)
    await settle(hass)
    assert calls[-1] == ("climate.set_temperature", A, 15.0)
