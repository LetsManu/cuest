"""Window-open heating pause blueprint: rest the heating while a window is open, restore it after."""

from __future__ import annotations

import pytest

from homeassistant.core import ServiceCall

from blueprint_harness import (
    add_automation,
    at,
    automation_warnings,
    ha_started,
    mock_phone,
    settle,
)

HEATING = "window_open_pause_heating.yaml"
WIN = "binary_sensor.bedroom_window"
WIN2 = "binary_sensor.bedroom_door"
A = "climate.bedroom"
B = "climate.bedroom_2"
MESSAGE = (
    "The Schlafzimmer window is open, so its heating is resting. "
    "It picks up again when the window closes."
)


class ClimateCalls(list):
    """Climate service calls as (service, entity, value), plus state saves."""

    saves: int = 0


def mock_climates(hass, states: dict[str, tuple], on_call=None, ignore=(), manual_on_temp=()):
    """Climate entities plus set_hvac_mode / set_temperature that update them.

    `states` maps entity -> (mode, temperature[, extra attributes]). Returns
    the calls as (service, entity, value) in call order; `.saves` counts
    homeassistant.save_persistent_states. `on_call` runs after each call (to
    change the world mid-run). Calls listed in `ignore` are recorded but not
    applied, once each (a sleepy thermostat). Entities in `manual_on_temp`
    leave `auto` for `heat` when their temperature is set (schedule override).
    """
    for entity, (mode, temp, *extra) in states.items():
        attrs = {"temperature": temp, "hvac_modes": ["off", "heat", "auto"], **(extra[0] if extra else {})}
        hass.states.async_set(entity, mode, attrs)
    calls = ClimateCalls()
    pending_ignores = list(ignore)

    def handler(service: str, key: str):
        async def handle(call: ServiceCall) -> None:
            entities = call.data["entity_id"]
            for entity in [entities] if isinstance(entities, str) else entities:
                call_ = (service, entity, call.data[key])
                calls.append(call_)
                if call_ in pending_ignores:
                    pending_ignores.remove(call_)
                    continue
                old = hass.states.get(entity)
                attrs = dict(old.attributes)
                if service == "set_hvac_mode":
                    hass.states.async_set(entity, call.data[key], attrs)
                else:
                    attrs["temperature"] = call.data[key]
                    mode = "heat" if entity in manual_on_temp and old.state == "auto" else old.state
                    hass.states.async_set(entity, mode, attrs)
            if on_call is not None:
                on_call()

        return handle

    async def save(call: ServiceCall) -> None:
        calls.saves += 1

    hass.services.async_register("climate", "set_hvac_mode", handler("set_hvac_mode", "hvac_mode"))
    hass.services.async_register("climate", "set_temperature", handler("set_temperature", "temperature"))
    hass.services.async_register("homeassistant", "save_persistent_states", save)
    return calls


async def _setup(hass, freezer, *, climates=None, windows=(WIN,), phone=False, on_call=None,
                 start="2026-12-08 10:00", quirks=None, **inputs):
    await at(hass, freezer, start)
    calls = mock_climates(hass, climates or {A: ("heat", 21), B: ("off", 20)}, on_call,
                          **(quirks or {}))
    for w in windows:
        hass.states.async_set(w, "off")
    config = {"windows": list(windows), "climates": list((climates or {A: 0, B: 0}).keys()),
              "room_name": "Schlafzimmer"}
    messages = None
    if phone:
        device, messages = mock_phone(hass)
        config["notify_devices"] = [device]
    config.update(inputs)
    await add_automation(hass, HEATING, config)
    return calls, messages


async def _set(hass, freezer, when: str, entity: str, state: str) -> None:
    await at(hass, freezer, when)
    hass.states.async_set(entity, state, dict(hass.states.get(entity).attributes)
                          if hass.states.get(entity) else {})
    await settle(hass)


async def test_window_pauses_and_restores(blueprints, freezer) -> None:
    hass = blueprints
    calls, _ = await _setup(hass, freezer)
    await _set(hass, freezer, "2026-12-08 10:00:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:00:30")
    assert calls == []
    await at(hass, freezer, "2026-12-08 10:01:00")
    assert calls == [("set_hvac_mode", A, "off")]
    # Minor 1: last_triggered is stored right away (power cut during the pause).
    assert calls.saves == 1
    await _set(hass, freezer, "2026-12-08 10:10:00", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:10:29")
    assert len(calls) == 1
    await at(hass, freezer, "2026-12-08 10:10:30")
    assert calls == [("set_hvac_mode", A, "off"), ("set_hvac_mode", A, "heat")]
    assert hass.states.get(A).state == "heat" and hass.states.get(B).state == "off"


async def test_frost_mode(blueprints, freezer) -> None:
    hass = blueprints
    calls, _ = await _setup(hass, freezer, pause_mode="frost")
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    assert calls == [("set_temperature", A, 7)]
    await _set(hass, freezer, "2026-12-08 10:10:00", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:10:30")
    assert calls == [("set_temperature", A, 7), ("set_temperature", A, 21)]
    assert hass.states.get(A).state == "heat"


async def test_frost_mode_custom_temperature(blueprints, freezer) -> None:
    hass = blueprints
    calls, _ = await _setup(hass, freezer, climates={A: ("heat", 22.5), B: ("heat", 6)},
                            pause_mode="frost", frost_temperature=8)
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    # B is already below the frost temperature: nothing to rest.
    assert calls == [("set_temperature", A, 8)]
    await _set(hass, freezer, "2026-12-08 10:10:00", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:10:30")
    assert calls[-1] == ("set_temperature", A, 22.5)


async def test_two_windows(blueprints, freezer) -> None:
    hass = blueprints
    calls, _ = await _setup(hass, freezer, windows=(WIN, WIN2))
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await _set(hass, freezer, "2026-12-08 10:00:20", WIN2, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    assert calls == [("set_hvac_mode", A, "off")]
    await _set(hass, freezer, "2026-12-08 10:05", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:08")
    assert len(calls) == 1
    await _set(hass, freezer, "2026-12-08 10:09", WIN2, "off")
    await at(hass, freezer, "2026-12-08 10:09:30")
    assert calls[-1] == ("set_hvac_mode", A, "heat") and len(calls) == 2


async def test_window_reopened_during_close_delay(blueprints, freezer) -> None:
    hass = blueprints
    calls, _ = await _setup(hass, freezer)
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    await _set(hass, freezer, "2026-12-08 10:05:00", WIN, "off")
    await _set(hass, freezer, "2026-12-08 10:05:20", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:05:30")
    await at(hass, freezer, "2026-12-08 10:07")
    assert len(calls) == 1
    await _set(hass, freezer, "2026-12-08 10:08:00", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:08:30")
    assert calls[-1] == ("set_hvac_mode", A, "heat") and len(calls) == 2


async def test_window_closed_while_pausing_still_restores(blueprints, freezer) -> None:
    """F5 (a): the close is a level check, so a close before the wait starts counts."""
    hass = blueprints
    closed = []

    def close_window() -> None:
        if not closed:
            closed.append(True)
            hass.states.async_set(WIN, "off")

    calls, _ = await _setup(hass, freezer, on_call=close_window)
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    assert calls == [("set_hvac_mode", A, "off")]
    await at(hass, freezer, "2026-12-08 10:01:30")
    assert calls[-1] == ("set_hvac_mode", A, "heat")


async def test_summer_no_action(blueprints, freezer) -> None:
    hass = blueprints
    calls, _ = await _setup(hass, freezer, climates={A: ("off", 20), B: ("off", 20)})
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:05")
    await _set(hass, freezer, "2026-12-08 10:10", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:15")
    assert calls == []
    assert hass.states.get("automation.t").attributes["last_triggered"] is None


async def test_unavailable_climate_is_left_alone(blueprints, freezer) -> None:
    hass = blueprints
    calls, _ = await _setup(hass, freezer, climates={A: ("unavailable", None), B: ("heat", 20)})
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    assert calls == [("set_hvac_mode", B, "off")]


async def test_heating_changed_by_hand_during_the_pause_is_kept(blueprints, freezer) -> None:
    hass = blueprints
    calls, _ = await _setup(hass, freezer, climates={A: ("heat", 21), B: ("auto", 20)})
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    assert calls == [("set_hvac_mode", A, "off"), ("set_hvac_mode", B, "off")]
    # Someone turns A back on by hand while the window is still open.
    await _set(hass, freezer, "2026-12-08 10:03", A, "heat")
    await _set(hass, freezer, "2026-12-08 10:10", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:10:30")
    assert calls[2:] == [("set_hvac_mode", B, "auto")]


async def test_unavailable_window_counts_as_closed(blueprints, freezer) -> None:
    """A window sensor that drops out (battery) never keeps the heating off for good."""
    hass = blueprints
    calls, _ = await _setup(hass, freezer)
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    await _set(hass, freezer, "2026-12-08 10:05", WIN, "unavailable")
    await at(hass, freezer, "2026-12-08 10:05:30")
    assert calls[-1] == ("set_hvac_mode", A, "heat")


async def test_still_open_notification(blueprints, freezer) -> None:
    hass = blueprints
    calls, phone = await _setup(hass, freezer, phone=True, still_open_notify_after=15)
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    await at(hass, freezer, "2026-12-08 10:15")
    assert phone == []
    await at(hass, freezer, "2026-12-08 10:16")
    assert [(c.data["title"], c.data["message"]) for c in phone] == [("Window open", MESSAGE)]
    assert phone[0].data["data"]["tag"] == "cuest-heating-t"
    await at(hass, freezer, "2026-12-08 11:30")
    assert len(phone) == 1  # once
    await _set(hass, freezer, "2026-12-08 11:40", WIN, "off")
    await at(hass, freezer, "2026-12-08 11:40:30")
    assert calls[-1] == ("set_hvac_mode", A, "heat")
    assert [c.data for c in phone[1:]] == [
        {"message": "clear_notification", "data": {"tag": "cuest-heating-t"}}
    ]


async def test_still_open_notification_off_by_default(blueprints, freezer) -> None:
    hass = blueprints
    calls, phone = await _setup(hass, freezer, phone=True)
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 12:00")
    await _set(hass, freezer, "2026-12-08 12:10", WIN, "off")
    await at(hass, freezer, "2026-12-08 12:11")
    assert len(calls) == 2
    assert phone == []


async def test_still_open_notification_skipped_in_quiet_hours(blueprints, freezer) -> None:
    hass = blueprints
    calls, phone = await _setup(hass, freezer, phone=True, still_open_notify_after=10,
                                start="2026-12-08 22:30")
    await _set(hass, freezer, "2026-12-08 22:30", WIN, "on")
    await at(hass, freezer, "2026-12-08 22:31")
    await at(hass, freezer, "2026-12-08 22:45")
    assert len(calls) == 1
    assert [c.data["message"] for c in phone if c.data["message"] != "clear_notification"] == []


async def test_german_wording(blueprints, freezer) -> None:
    hass = blueprints
    _, phone = await _setup(
        hass, freezer, phone=True, still_open_notify_after=5,
        room_name="Bad", title="Fenster offen",
        message="Im {room} ist das Fenster offen, die Heizung ruht.",
    )
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    await at(hass, freezer, "2026-12-08 10:06")
    assert (phone[0].data["title"], phone[0].data["message"]) == (
        "Fenster offen", "Im Bad ist das Fenster offen, die Heizung ruht.")


# --- restarts (Review Focus 1) ----------------------------------------------


async def _pause_then_restart(hass, freezer, restart: str, window_at_restart: str,
                              climates=None, quirks=None, **inputs):
    """Pause at 10:01, then restart HA at `restart` (the waiting run is lost)."""
    calls, _ = await _setup(hass, freezer, climates=climates, quirks=quirks, **inputs)
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    assert len(calls) == 1
    await at(hass, freezer, restart)
    # Zigbee sensors come back a little after Home Assistant.
    hass.states.async_set(WIN, "unavailable")
    config = {"windows": [WIN], "climates": list((climates or {A: 0, B: 0}).keys()),
              "room_name": "Schlafzimmer", **inputs}
    await add_automation(hass, HEATING, config, starting=True)
    await ha_started(hass)
    hass.states.async_set(WIN, window_at_restart)
    await settle(hass)
    return calls


async def test_restart_recovery_restores_recent_pause(blueprints, freezer, caplog) -> None:
    hass = blueprints
    calls = await _pause_then_restart(hass, freezer, "2026-12-08 12:00:00", "off",
                                      climates={A: ("heat", 21)})
    assert len(calls) == 1
    await at(hass, freezer, "2026-12-08 12:00:30")
    assert calls[1:] == [("set_hvac_mode", A, "heat")]
    assert not automation_warnings(caplog)


async def test_restart_recovery_frost(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _pause_then_restart(hass, freezer, "2026-12-08 12:00:00", "off",
                                      climates={A: ("heat", 21)}, pause_mode="frost",
                                      fallback_temperature=19)
    assert calls == [("set_temperature", A, 7)]
    await at(hass, freezer, "2026-12-08 12:00:30")
    assert calls[1:] == [("set_temperature", A, 19)]


async def test_restart_recovery_turns_on_climates_that_were_off(blueprints, freezer) -> None:
    """F5 (c), documented: the saved list is lost, so every climate in the paused state comes back."""
    hass = blueprints
    calls = await _pause_then_restart(hass, freezer, "2026-12-08 12:00:00", "off",
                                      fallback_hvac_mode="auto")
    await at(hass, freezer, "2026-12-08 12:00:30")
    assert sorted(calls[1:]) == [("set_hvac_mode", A, "auto"), ("set_hvac_mode", B, "auto")]


async def test_restart_recovery_not_after_recover_hours(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _pause_then_restart(hass, freezer, "2026-12-08 20:30:00", "off")
    await at(hass, freezer, "2026-12-08 20:45")
    assert len(calls) == 1


async def test_restart_recovery_off_when_recover_hours_is_zero(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _pause_then_restart(hass, freezer, "2026-12-08 10:30:00", "off",
                                      recover_hours=0)
    await at(hass, freezer, "2026-12-08 10:45")
    assert len(calls) == 1


async def test_restart_recovery_waits_while_a_window_is_open(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _pause_then_restart(hass, freezer, "2026-12-08 12:00:00", "on",
                                      climates={A: ("heat", 21)})
    await at(hass, freezer, "2026-12-08 12:30")
    assert len(calls) == 1
    await _set(hass, freezer, "2026-12-08 13:00", WIN, "off")
    await at(hass, freezer, "2026-12-08 13:00:30")
    assert calls[1:] == [("set_hvac_mode", A, "heat")]


async def test_restart_recovery_waits_for_window_sensors(blueprints, freezer) -> None:
    """F5 (b): window sensors are unavailable right after a start."""
    hass = blueprints
    calls, _ = await _setup(hass, freezer, climates={A: ("heat", 21)})
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    hass.states.async_set(WIN, "unavailable")
    await add_automation(hass, HEATING, {"windows": [WIN], "climates": [A],
                                         "room_name": "Schlafzimmer"}, starting=True)
    await ha_started(hass)
    await at(hass, freezer, "2026-12-08 10:03")
    assert len(calls) == 1
    # The window is still open when its sensor reports back.
    await _set(hass, freezer, "2026-12-08 10:04", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:10")
    assert len(calls) == 1
    await _set(hass, freezer, "2026-12-08 10:20", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:20:30")
    assert calls[1:] == [("set_hvac_mode", A, "heat")]


async def test_restart_in_summer_does_nothing(blueprints, freezer) -> None:
    """Never triggered (or long ago): a start never turns heating on."""
    hass = blueprints
    calls = mock_climates(hass, {A: ("off", 20), B: ("off", 20)})
    hass.states.async_set(WIN, "off")
    await at(hass, freezer, "2026-07-08 10:00")
    await add_automation(hass, HEATING, {"windows": [WIN], "climates": [A, B],
                                         "room_name": "Schlafzimmer"}, starting=True)
    await ha_started(hass)
    await at(hass, freezer, "2026-07-08 10:10")
    assert calls == []
    assert hass.states.get("automation.t").attributes["last_triggered"] is None


@pytest.mark.parametrize("pause_mode", ["off", "frost"])
async def test_no_phones_needed(blueprints, freezer, pause_mode) -> None:
    hass = blueprints
    calls, _ = await _setup(hass, freezer, pause_mode=pause_mode, still_open_notify_after=5)
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:10")
    await _set(hass, freezer, "2026-12-08 10:20", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:20:30")
    assert len(calls) == 2


# --- fix round 1 ------------------------------------------------------------


async def test_restart_after_a_finished_pause_does_nothing(blueprints, freezer) -> None:
    """Important 1: B is off on purpose; a finished pause must not arm recovery."""
    hass = blueprints
    calls, _ = await _setup(hass, freezer)
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    await _set(hass, freezer, "2026-12-08 10:10", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:10:30")
    assert calls == [("set_hvac_mode", A, "off"), ("set_hvac_mode", A, "heat")]
    await at(hass, freezer, "2026-12-08 14:00")
    await add_automation(hass, HEATING, {"windows": [WIN], "climates": [A, B],
                                         "room_name": "Schlafzimmer"}, starting=True)
    await ha_started(hass)
    await at(hass, freezer, "2026-12-08 14:10")
    assert len(calls) == 2 and hass.states.get(B).state == "off"


async def test_second_restart_does_not_chain(blueprints, freezer) -> None:
    """A recovery heats the room again, so the next restart finds nothing to recover."""
    hass = blueprints
    calls = await _pause_then_restart(hass, freezer, "2026-12-08 12:00:00", "off")
    await at(hass, freezer, "2026-12-08 12:00:30")
    assert sorted(calls[1:]) == [("set_hvac_mode", A, "heat"), ("set_hvac_mode", B, "heat")]
    # B is switched off on purpose again; another restart an hour later.
    await _set(hass, freezer, "2026-12-08 12:30", B, "off")
    await at(hass, freezer, "2026-12-08 13:00")
    await add_automation(hass, HEATING, {"windows": [WIN], "climates": [A, B],
                                         "room_name": "Schlafzimmer"}, starting=True)
    await ha_started(hass)
    await at(hass, freezer, "2026-12-08 13:10")
    assert len(calls) == 3 and hass.states.get(B).state == "off"


async def test_reload_during_a_pause_recovers(blueprints, freezer) -> None:
    """Important 2: saving the automation (a reload) mid-pause cuts off the run.

    20 minutes into the pause, so the open window is what lets the reload act.
    """
    hass = blueprints
    calls, _ = await _setup(hass, freezer, climates={A: ("heat", 21)})
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    assert calls == [("set_hvac_mode", A, "off")]
    await at(hass, freezer, "2026-12-08 10:20")
    await add_automation(hass, HEATING, {"windows": [WIN], "climates": [A],
                                         "room_name": "Schlafzimmer",
                                         "close_delay": {"hours": 0, "minutes": 1, "seconds": 0}})
    await at(hass, freezer, "2026-12-08 10:23")
    assert len(calls) == 1
    await _set(hass, freezer, "2026-12-08 10:25", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:25:30")
    assert len(calls) == 1  # the new close delay applies
    await at(hass, freezer, "2026-12-08 10:26")
    assert calls[1:] == [("set_hvac_mode", A, "heat")]


async def test_reload_after_a_finished_pause_leaves_a_room_off_by_hand(blueprints, freezer) -> None:
    """N1: editing some other automation 2 h later must not switch the room back on."""
    hass = blueprints
    calls, _ = await _setup(hass, freezer, climates={A: ("heat", 21)})
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    await _set(hass, freezer, "2026-12-08 10:10", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:10:30")
    assert len(calls) == 2
    await _set(hass, freezer, "2026-12-08 11:00", A, "off")  # switched off on purpose
    await at(hass, freezer, "2026-12-08 12:00")
    await add_automation(hass, HEATING, {"windows": [WIN2], "climates": [B],
                                         "room_name": "Bad"}, alias="other")
    hass.bus.async_fire("automation_reloaded")
    await settle(hass)
    await at(hass, freezer, "2026-12-08 12:10")
    assert len(calls) == 2 and hass.states.get(A).state == "off"


async def test_reload_right_after_a_pause_recovers(blueprints, freezer) -> None:
    """Window closed, then the automation is saved before the close delay ran out."""
    hass = blueprints
    calls, _ = await _setup(hass, freezer, climates={A: ("heat", 21)})
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    await _set(hass, freezer, "2026-12-08 10:05:00", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:05:10")
    await add_automation(hass, HEATING, {"windows": [WIN], "climates": [A],
                                         "room_name": "Schlafzimmer", "recover_hours": 5})
    await at(hass, freezer, "2026-12-08 10:05:40")
    assert calls[1:] == [("set_hvac_mode", A, "heat")]


async def test_other_reloads_do_not_disturb_a_pause(blueprints, freezer) -> None:
    hass = blueprints
    calls, _ = await _setup(hass, freezer, climates={A: ("heat", 21)})
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    await add_automation(hass, HEATING, {"windows": [WIN2], "climates": [B],
                                         "room_name": "Bad"}, alias="other")
    hass.bus.async_fire("automation_reloaded")
    await settle(hass)
    await _set(hass, freezer, "2026-12-08 10:10", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:10:30")
    assert calls == [("set_hvac_mode", A, "off"), ("set_hvac_mode", A, "heat")]


async def test_frost_respects_min_temp(blueprints, freezer) -> None:
    """Important 3: a thermostat that cannot go below 8 rests at 8 and is restored."""
    hass = blueprints
    calls, _ = await _setup(hass, freezer, climates={A: ("heat", 21, {"min_temp": 8})},
                            pause_mode="frost")
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    assert calls == [("set_temperature", A, 8)]
    await _set(hass, freezer, "2026-12-08 10:10", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:10:30")
    assert calls[1:] == [("set_temperature", A, 21)]


async def test_frost_restores_the_mode_first(blueprints, freezer) -> None:
    """A thermostat that leaves its schedule (auto) on a new target gets auto back."""
    hass = blueprints
    calls, _ = await _setup(hass, freezer, climates={A: ("auto", 21)}, pause_mode="frost",
                            quirks={"manual_on_temp": {A}})
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    assert calls == [("set_temperature", A, 7)]
    assert hass.states.get(A).state == "heat"  # left its schedule
    await _set(hass, freezer, "2026-12-08 10:10", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:10:30")
    assert calls[1:] == [("set_hvac_mode", A, "auto"), ("set_temperature", A, 21)]


async def test_frost_restart_counts_near_frost_as_resting(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _pause_then_restart(hass, freezer, "2026-12-08 12:00:00", "off",
                                      climates={A: ("heat", 21, {"min_temp": 7.5})},
                                      pause_mode="frost")
    assert calls[:1] == [("set_temperature", A, 7.5)]
    await at(hass, freezer, "2026-12-08 12:00:30")
    assert calls[1:] == [("set_temperature", A, 20)]


async def test_restore_is_retried_once(blueprints, freezer) -> None:
    """Minor 2: a sleepy thermostat that misses the restore gets one more try."""
    hass = blueprints
    calls, _ = await _setup(hass, freezer, climates={A: ("heat", 21)},
                            quirks={"ignore": [("set_hvac_mode", A, "heat")]})
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    await _set(hass, freezer, "2026-12-08 10:10", WIN, "off")
    await at(hass, freezer, "2026-12-08 10:10:30")
    assert calls[1:] == [("set_hvac_mode", A, "heat")]
    assert hass.states.get(A).state == "off"
    await at(hass, freezer, "2026-12-08 10:12:29")
    assert len(calls) == 2
    await at(hass, freezer, "2026-12-08 10:12:30")
    assert calls[1:] == [("set_hvac_mode", A, "heat"), ("set_hvac_mode", A, "heat")]
    assert hass.states.get(A).state == "heat"
    await at(hass, freezer, "2026-12-08 10:30")
    assert len(calls) == 3  # once only


async def test_restart_fallback_is_retried_once(blueprints, freezer) -> None:
    hass = blueprints
    calls = await _pause_then_restart(hass, freezer, "2026-12-08 12:00:00", "off",
                                      climates={A: ("heat", 21)},
                                      quirks={"ignore": [("set_hvac_mode", A, "heat")]})
    await at(hass, freezer, "2026-12-08 12:00:30")
    await at(hass, freezer, "2026-12-08 12:02:30")
    assert calls[1:] == [("set_hvac_mode", A, "heat"), ("set_hvac_mode", A, "heat")]
    assert hass.states.get(A).state == "heat"


async def test_cooling_is_left_alone(blueprints, freezer) -> None:
    """Minor 3: an air conditioner in cool is neither paused nor recovered."""
    hass = blueprints
    ac = "climate.bedroom_ac"
    calls, _ = await _setup(hass, freezer, climates={A: ("heat", 21), ac: ("cool", 24)})
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:01")
    assert calls == [("set_hvac_mode", A, "off")]
    await at(hass, freezer, "2026-12-08 12:00")
    hass.states.async_set(WIN, "unavailable")
    await add_automation(hass, HEATING, {"windows": [WIN], "climates": [A, ac],
                                         "room_name": "Schlafzimmer"}, starting=True)
    await ha_started(hass)
    await _set(hass, freezer, "2026-12-08 12:01", WIN, "off")
    await at(hass, freezer, "2026-12-08 12:01:30")
    assert calls[1:] == [("set_hvac_mode", A, "heat")]
    assert hass.states.get(ac).state == "cool"


async def test_cooling_only_room_does_nothing(blueprints, freezer) -> None:
    hass = blueprints
    calls, _ = await _setup(hass, freezer, climates={A: ("cool", 22)})
    await _set(hass, freezer, "2026-12-08 10:00", WIN, "on")
    await at(hass, freezer, "2026-12-08 10:05")
    assert calls == []
    assert hass.states.get("automation.t").attributes["last_triggered"] is None
