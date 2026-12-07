"""Evening wind-down blueprint: warm, dim lights that are on, a message and a small tidy quest."""

from __future__ import annotations

import datetime as dt

import pytest

from homeassistant.exceptions import HomeAssistantError
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import async_mock_service

from blueprint_harness import (
    CUEST_SENSOR,
    TZ,
    add_automation,
    at,
    automation_warnings,
    mock_cuest,
    mock_old_phone,
    mock_phone,
    record_service_calls,
    set_cuest_state,
    strict_add_quest,
)

WIND = "evening_wind_down.yaml"
ADA = "person.ada"
BEN = "person.ben"
KITCHEN = "light.kueche"
LIVING = "light.wohnzimmer"
BEDROOM = "light.schlafzimmer"
MESSAGE = "The lights are getting cozy. Time to slow down."
DIM = {"brightness_pct": 40, "color_temp_kelvin": 2700, "transition": 300}


def _local(text: str) -> dt.datetime:
    return dt_util.parse_datetime(text).replace(tzinfo=dt_util.get_time_zone(TZ))


def _messages(phone) -> list[str]:
    return [c.data["message"] for c in phone]


def _tidy(day: str, expires: str) -> dict:
    return {"title": "Quick evening tidy: 5 things back", "minutes": 2, "xp": 10,
            "energy": "low", "dedupe_key": f"winddown:{day}", "expires": _local(expires)}


async def _setup(hass, freezer, *, start="2026-12-08 12:00", cuest=True, cuest_kwargs=None,
                 light_states=None, old_phone=False, **inputs):
    """Lights (kitchen and living room on, bedroom off), a phone and Cuest at `start`."""
    await at(hass, freezer, start)
    device, phone = mock_phone(hass)
    calls = mock_cuest(hass, **(cuest_kwargs or {}))
    on = async_mock_service(hass, "light", "turn_on")
    scenes = async_mock_service(hass, "scene", "turn_on")
    states = light_states if light_states is not None else {KITCHEN: "on", LIVING: "on", BEDROOM: "off"}
    for entity, state in states.items():
        if isinstance(state, tuple):
            hass.states.async_set(entity, state[0], state[1])
        else:
            hass.states.async_set(entity, state)
    for person in (ADA, BEN):
        hass.states.async_set(person, "home")
    phones = [mock_old_phone(hass), device] if old_phone else [device]
    config = {"lights": [KITCHEN, LIVING, BEDROOM], "notify_devices": phones}
    if cuest:
        config["cuest_sensor"] = CUEST_SENSOR
    config.update(inputs)
    await add_automation(hass, WIND, config)
    return phone, calls, on, scenes


def _calls(on) -> list[dict]:
    """light.turn_on data, entity ids sorted."""
    return [{**c.data, "entity_id": sorted(c.data["entity_id"])} for c in on]


async def test_wind_down(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, calls, on, scenes = await _setup(hass, freezer)
    order = record_service_calls(hass)
    await at(hass, freezer, "2026-12-08 21:29")
    assert on == [] and phone == [] and calls["add_quest"] == []
    await at(hass, freezer, "2026-12-08 21:30")
    # Only lights that are on are dimmed: the dark bedroom stays dark.
    assert _calls(on) == [{"entity_id": [KITCHEN, LIVING], **DIM}]
    assert scenes == []
    assert [(c.data["title"], c.data["message"]) for c in phone] == [("Wind-down", MESSAGE)]
    assert phone[0].data["data"]["tag"] == "cuest-winddown-t"
    # F1/F12: lights and message first, the quest after them.
    assert order == ["light.turn_on", "notify.mobile_app_test_phone", "cuest.add_quest"]
    assert [c.data for c in calls["add_quest"]] == [_tidy("2026-12-08", "2026-12-09 00:00")]
    # The next evening again, with that day's key.
    await at(hass, freezer, "2026-12-09 21:30")
    assert len(on) == 2
    assert calls["add_quest"][-1].data == _tidy("2026-12-09", "2026-12-10 00:00")
    assert not automation_warnings(caplog)


async def test_wind_down_nobody_home(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls, on, _ = await _setup(hass, freezer, persons=[ADA, BEN])
    for person in (ADA, BEN):
        hass.states.async_set(person, "not_home")
    await at(hass, freezer, "2026-12-08 21:30")
    assert on == [] and phone == [] and calls["add_quest"] == []


async def test_wind_down_someone_home_is_enough(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls, on, _ = await _setup(hass, freezer, persons=[ADA, BEN])
    hass.states.async_set(ADA, "not_home")
    await at(hass, freezer, "2026-12-08 21:30")
    assert len(on) == 1 and _messages(phone) == [MESSAGE] and len(calls["add_quest"]) == 1


async def test_wind_down_without_persons_runs_anyway(blueprints, freezer) -> None:
    hass = blueprints
    phone, _, on, _ = await _setup(hass, freezer)
    for person in (ADA, BEN):
        hass.states.async_set(person, "not_home")
    await at(hass, freezer, "2026-12-08 21:30")
    assert len(on) == 1 and _messages(phone) == [MESSAGE]


async def test_wind_down_all_lights_off(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls, on, _ = await _setup(
        hass, freezer, light_states={KITCHEN: "off", LIVING: "unavailable", BEDROOM: "off"},
    )
    await at(hass, freezer, "2026-12-08 21:30")
    assert on == []
    assert _messages(phone) == [MESSAGE] and len(calls["add_quest"]) == 1


async def test_wind_down_never_brightens_a_dim_light(blueprints, freezer) -> None:
    """A light already at or below the target only gets the warm colour."""
    hass = blueprints
    _, _, on, _ = await _setup(hass, freezer, light_states={
        KITCHEN: ("on", {"brightness": 200}),
        LIVING: ("on", {"brightness": 25}),
        BEDROOM: ("on", {"brightness": 102}),  # exactly 40 %
    })
    await at(hass, freezer, "2026-12-08 21:30")
    assert _calls(on) == [
        {"entity_id": [KITCHEN], **DIM},
        {"entity_id": [BEDROOM, LIVING], "color_temp_kelvin": 2700, "transition": 300},
    ]


async def test_wind_down_opens_light_groups(blueprints, freezer) -> None:
    """A light group is opened up, so its members that are off stay off."""
    hass = blueprints
    assert await async_setup_component(hass, "light", {"light": [
        {"platform": "group", "name": "Erdgeschoss", "entities": [KITCHEN, BEDROOM]},
    ]})
    await hass.async_block_till_done()
    _, _, on, _ = await _setup(hass, freezer, light_states={KITCHEN: "on", BEDROOM: "off"},
                               lights=["light.erdgeschoss"])
    assert hass.states.get("light.erdgeschoss").state == "on"
    await at(hass, freezer, "2026-12-08 21:30")
    assert _calls(on) == [{"entity_id": [KITCHEN], **DIM}]


async def test_wind_down_inputs(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls, on, scenes = await _setup(
        hass, freezer, time="20:45:00", brightness_pct=25, color_temp_kelvin=2200, transition=60,
        scene="scene.abendlicht", days=["mon", "tue", "wed", "thu", "fri"],
    )
    await at(hass, freezer, "2026-12-08 20:45")  # Tuesday
    assert _calls(on) == [{"entity_id": [KITCHEN, LIVING], "brightness_pct": 25,
                                     "color_temp_kelvin": 2200, "transition": 60}]
    assert [c.data for c in scenes] == [{"entity_id": ["scene.abendlicht"]}]
    await at(hass, freezer, "2026-12-12 20:45")  # Saturday
    assert len(on) == 1 and len(scenes) == 1 and len(phone) == 1 and len(calls["add_quest"]) == 1


async def test_wind_down_quiet_hours_skip_the_message(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls, on, _ = await _setup(hass, freezer, time="22:15:00")
    await at(hass, freezer, "2026-12-08 22:15")
    assert len(on) == 1 and phone == []
    assert [c.data for c in calls["add_quest"]] == [_tidy("2026-12-08", "2026-12-09 00:00")]


async def test_wind_down_tidy_quest_off(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls, on, _ = await _setup(hass, freezer, tidy_quest=False)
    await at(hass, freezer, "2026-12-08 21:30")
    assert len(on) == 1 and _messages(phone) == [MESSAGE] and calls["add_quest"] == []


async def test_wind_down_german_wording(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls, _, _ = await _setup(
        hass, freezer, title="Feierabend", message="Das Licht wird gemütlich.",
        quest_title="Kurz aufräumen: 5 Dinge zurück",
    )
    await at(hass, freezer, "2026-12-08 21:30")
    assert [(c.data["title"], c.data["message"]) for c in phone] == [
        ("Feierabend", "Das Licht wird gemütlich.")
    ]
    assert calls["add_quest"][0].data["title"] == "Kurz aufräumen: 5 Dinge zurück"


async def test_wind_down_quest_title_is_clamped(blueprints, freezer) -> None:
    hass = blueprints
    _, calls, _, _ = await _setup(hass, freezer, quest_title="  ")
    await at(hass, freezer, "2026-12-08 21:30")
    assert calls["add_quest"][0].data["title"] == "Quick evening tidy: 5 things back"


async def test_wind_down_without_cuest(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls, on, _ = await _setup(hass, freezer, cuest=False)
    await at(hass, freezer, "2026-12-08 21:30")
    assert len(on) == 1 and _messages(phone) == [MESSAGE] and calls["add_quest"] == []


async def test_wind_down_cuest_sensor_unavailable(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls, on, _ = await _setup(hass, freezer)
    set_cuest_state(hass, state="unavailable")
    await at(hass, freezer, "2026-12-08 21:30")
    assert len(on) == 1 and _messages(phone) == [MESSAGE] and calls["add_quest"] == []


@pytest.mark.parametrize("kwargs,log", [
    ({"raise_exception": HomeAssistantError("not connected")}, "not connected"),
    ({"unregistered": ("add_quest",)}, "Service not found"),
])
async def test_wind_down_cuest_down(blueprints, freezer, caplog, kwargs, log) -> None:
    """Review Focus 2 / F1: lights and message are done before Cuest is asked."""
    hass = blueprints
    phone, _, on, _ = await _setup(hass, freezer, cuest_kwargs=kwargs)
    await at(hass, freezer, "2026-12-08 21:30")
    assert len(on) == 1 and _messages(phone) == [MESSAGE]
    assert log in caplog.text
    assert hass.states.get("automation.t").state == "on"


async def test_wind_down_quest_already_there_is_fine(blueprints, freezer, caplog) -> None:
    """Review Focus 3: two wind-down automations share one quest per day."""
    hass = blueprints
    _, calls, _, _ = await _setup(hass, freezer, cuest_kwargs={"created": False})
    await at(hass, freezer, "2026-12-08 21:30")
    assert len(calls["add_quest"]) == 1
    assert not automation_warnings(caplog)


async def test_wind_down_lights_that_fail_still_tell_you(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls, _, _ = await _setup(hass, freezer)

    async def fail(call):
        raise HomeAssistantError("light bridge unreachable")

    hass.services.async_register("light", "turn_on", fail)
    await at(hass, freezer, "2026-12-08 21:30")
    assert _messages(phone) == [MESSAGE] and len(calls["add_quest"]) == 1


async def test_wind_down_without_phones(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls, on, _ = await _setup(hass, freezer, notify_devices=[])
    await at(hass, freezer, "2026-12-08 21:30")
    assert len(on) == 1 and phone == [] and len(calls["add_quest"]) == 1


async def test_wind_down_old_phone_is_skipped(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, calls, _, _ = await _setup(hass, freezer, old_phone=True)
    await at(hass, freezer, "2026-12-08 21:30")
    assert _messages(phone) == [MESSAGE] and len(calls["add_quest"]) == 1
    assert not automation_warnings(caplog)


async def test_wind_down_skips_deconz_groups(blueprints, freezer) -> None:
    """I1: a deCONZ group is one light to Home Assistant; dimming it would wake its dark lights."""
    hass = blueprints
    _, _, on, _ = await _setup(hass, freezer, light_states={
        KITCHEN: "on", "light.deconz_wohnzimmer": ("on", {"is_deconz_group": True}),
    }, lights=[KITCHEN, "light.deconz_wohnzimmer"])
    await at(hass, freezer, "2026-12-08 21:30")
    assert _calls(on) == [{"entity_id": [KITCHEN], **DIM}]


async def test_wind_down_after_midnight_uses_the_local_date(blueprints, freezer) -> None:
    """00:30 in Vienna is still the previous day in UTC: the key and expiry follow local time."""
    hass = blueprints
    _, calls, on, _ = await _setup(hass, freezer, time="00:30:00")
    await at(hass, freezer, "2026-12-09 00:30")
    assert len(on) == 1
    assert [c.data for c in calls["add_quest"]] == [_tidy("2026-12-09", "2026-12-10 00:00")]


async def test_wind_down_scene_and_phone_that_fail(blueprints, freezer, caplog) -> None:
    hass = blueprints
    _, calls, on, _ = await _setup(hass, freezer, scene="scene.abendlicht")

    async def fail(call):
        raise HomeAssistantError(f"{call.domain} unreachable")

    hass.services.async_register("scene", "turn_on", fail)
    hass.services.async_register("notify", "mobile_app_test_phone", fail)
    await at(hass, freezer, "2026-12-08 21:30")
    assert len(on) == 1 and len(calls["add_quest"]) == 1
    assert "scene unreachable" in caplog.text and "notify unreachable" in caplog.text


async def test_wind_down_blueprint_clamps_the_title_itself(blueprints, freezer) -> None:
    """F1: an older bridge without the clamp still gets a title of at most 120 characters."""
    hass = blueprints
    await _setup(hass, freezer, quest_title="  " + "x" * 200)
    calls = strict_add_quest(hass)
    await at(hass, freezer, "2026-12-08 21:30")
    assert [c.data["title"] for c in calls] == ["x" * 120]
