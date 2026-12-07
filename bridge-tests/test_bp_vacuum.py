"""Robot vacuum blueprints: clean while everyone is away, and robot care reminders (+ Cuest quests)."""

from __future__ import annotations

import asyncio

import pytest

from homeassistant.core import ServiceCall, SupportsResponse
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr, entity_registry as er
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_mock_service

from custom_components.cuest.services import ADD_SCHEMA

from blueprint_harness import (
    CUEST_SENSOR,
    add_automation,
    at,
    automation_warnings,
    mock_cuest,
    mock_phone,
    record_service_calls,
    set_cuest_state,
    settle,
)

AWAY = "vacuum_when_away.yaml"
CARE = "vacuum_care.yaml"
VAC = "vacuum.robo"
ADA = "person.ada"
BEN = "person.ben"
CLEANING = "The robot is cleaning while you're out."


def _messages(phone) -> list[str]:
    return [c.data["message"] for c in phone if c.data["message"] != "clear_notification"]


async def _set(hass, freezer, when: str, entity: str, state: str, attrs=None) -> None:
    await at(hass, freezer, when)
    old = hass.states.get(entity)
    hass.states.async_set(entity, state, attrs if attrs is not None else (old.attributes if old else {}))
    await settle(hass)


# --- vacuum while away --------------------------------------------------------


async def _away(hass, freezer, *, start="2026-12-08 10:00", vacuum="docked", **inputs):
    await at(hass, freezer, start)
    device, phone = mock_phone(hass)
    starts = async_mock_service(hass, "vacuum", "start")
    returns = async_mock_service(hass, "vacuum", "return_to_base")
    hass.states.async_set(VAC, vacuum)
    for person in (ADA, BEN):
        hass.states.async_set(person, "home")
    config = {"vacuum": VAC, "persons": [ADA, BEN], "notify_devices": [device]}
    config.update(inputs)
    await add_automation(hass, AWAY, config)
    return phone, starts, returns


async def _leave(hass, freezer, when: str, *persons: str, state: str = "not_home") -> None:
    await at(hass, freezer, when)
    for person in persons or (ADA, BEN):
        hass.states.async_set(person, state)
    await settle(hass)


async def test_vacuum_starts_when_everyone_leaves(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, starts, _ = await _away(hass, freezer)
    await _leave(hass, freezer, "2026-12-08 10:55", ADA)
    await _leave(hass, freezer, "2026-12-08 11:00", BEN)
    await at(hass, freezer, "2026-12-08 11:09")
    assert starts == [] and phone == []
    await at(hass, freezer, "2026-12-08 11:10")
    assert [c.data for c in starts] == [{"entity_id": [VAC]}]
    assert [(c.data["title"], c.data["message"]) for c in phone] == [("Robot is cleaning", CLEANING)]
    assert phone[0].data["data"]["tag"] == "cuest-vacuum-t"
    # Back home and out again 2 h later: 20 h between runs, no second start.
    await _leave(hass, freezer, "2026-12-08 12:30", ADA, state="home")
    await _leave(hass, freezer, "2026-12-08 13:00", ADA)
    await at(hass, freezer, "2026-12-08 13:30")
    assert len(starts) == 1
    # The next morning (22 h later) it cleans again.
    await _leave(hass, freezer, "2026-12-08 18:00", ADA, BEN, state="home")
    await _leave(hass, freezer, "2026-12-09 09:00")
    await at(hass, freezer, "2026-12-09 09:09")
    assert len(starts) == 1
    await at(hass, freezer, "2026-12-09 09:10")
    assert len(starts) == 2
    assert not automation_warnings(caplog)


async def test_vacuum_not_while_someone_is_home(blueprints, freezer) -> None:
    hass = blueprints
    phone, starts, _ = await _away(hass, freezer)
    await _leave(hass, freezer, "2026-12-08 11:00", ADA)
    await at(hass, freezer, "2026-12-08 12:00")
    assert starts == [] and phone == []


async def test_vacuum_short_trip_does_not_count(blueprints, freezer) -> None:
    hass = blueprints
    _, starts, _ = await _away(hass, freezer)
    await _leave(hass, freezer, "2026-12-08 11:00")
    await _leave(hass, freezer, "2026-12-08 11:05", BEN, state="home")
    await at(hass, freezer, "2026-12-08 11:30")
    assert starts == []


@pytest.mark.parametrize("state", ["work", "Arbeit"])
async def test_vacuum_a_zone_counts_as_away(blueprints, freezer, state) -> None:
    hass = blueprints
    _, starts, _ = await _away(hass, freezer)
    await _leave(hass, freezer, "2026-12-08 11:00", ADA, state=state)
    await _leave(hass, freezer, "2026-12-08 11:00", BEN)
    await at(hass, freezer, "2026-12-08 11:10")
    assert len(starts) == 1


async def test_vacuum_unknown_person_is_not_away(blueprints, freezer) -> None:
    hass = blueprints
    _, starts, _ = await _away(hass, freezer)
    await _leave(hass, freezer, "2026-12-08 11:00", ADA, state="unknown")
    await _leave(hass, freezer, "2026-12-08 11:00", BEN)
    await at(hass, freezer, "2026-12-08 12:00")
    assert starts == []


async def test_vacuum_weekend_waits_for_weekend_start(blueprints, freezer) -> None:
    """F22: a Saturday leave before 10:00 starts the robot at 10:00, not at once."""
    hass = blueprints
    phone, starts, _ = await _away(hass, freezer, start="2026-12-12 08:00")
    await _leave(hass, freezer, "2026-12-12 08:50")
    await at(hass, freezer, "2026-12-12 09:00")
    await at(hass, freezer, "2026-12-12 09:59")
    assert starts == []
    await at(hass, freezer, "2026-12-12 10:00")
    assert len(starts) == 1 and _messages(phone) == [CLEANING]


async def test_vacuum_weekend_after_weekend_start(blueprints, freezer) -> None:
    hass = blueprints
    _, starts, _ = await _away(hass, freezer, start="2026-12-12 10:00")
    await _leave(hass, freezer, "2026-12-12 10:20")
    await at(hass, freezer, "2026-12-12 10:29")
    assert starts == []
    await at(hass, freezer, "2026-12-12 10:30")
    assert len(starts) == 1


async def test_vacuum_retry_needs_everyone_away_long_enough(blueprints, freezer) -> None:
    hass = blueprints
    _, starts, _ = await _away(hass, freezer, start="2026-12-13 08:00")  # Sunday
    await _leave(hass, freezer, "2026-12-13 08:00", ADA)
    await _leave(hass, freezer, "2026-12-13 09:55", BEN)
    await at(hass, freezer, "2026-12-13 10:00")
    assert starts == []
    await at(hass, freezer, "2026-12-13 10:05")
    assert len(starts) == 1


async def test_vacuum_weekend_start_input(blueprints, freezer) -> None:
    hass = blueprints
    _, starts, _ = await _away(hass, freezer, start="2026-12-12 07:00", weekend_start="08:30:00")
    await _leave(hass, freezer, "2026-12-12 08:00")
    await at(hass, freezer, "2026-12-12 08:10")
    assert starts == []
    await at(hass, freezer, "2026-12-12 08:30")
    assert len(starts) == 1


async def test_vacuum_quiet_hours_wait_for_the_morning(blueprints, freezer) -> None:
    hass = blueprints
    phone, starts, _ = await _away(hass, freezer, start="2026-12-08 05:00")
    await _leave(hass, freezer, "2026-12-08 06:00")
    await at(hass, freezer, "2026-12-08 06:10")
    await at(hass, freezer, "2026-12-08 06:59")
    assert starts == []
    await at(hass, freezer, "2026-12-08 07:00")
    assert len(starts) == 1 and _messages(phone) == [CLEANING]


async def test_vacuum_night_leave_is_not_retried_without_away(blueprints, freezer) -> None:
    hass = blueprints
    _, starts, _ = await _away(hass, freezer, start="2026-12-08 05:00")
    await _leave(hass, freezer, "2026-12-08 06:00")
    await _leave(hass, freezer, "2026-12-08 06:30", ADA, state="home")
    await at(hass, freezer, "2026-12-08 07:00")
    await at(hass, freezer, "2026-12-08 10:00")
    assert starts == []


@pytest.mark.parametrize("hours", [20, 1])
async def test_vacuum_long_absence_cleans_once(blueprints, freezer, hours) -> None:
    """I1: the retries serve a leave that was not cleaned yet, not every day away."""
    hass = blueprints
    phone, starts, _ = await _away(hass, freezer, min_hours_between=hours)
    await _leave(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:10")
    assert len(starts) == 1
    for day in ("09", "10", "11"):
        for when in ("07:00", "10:00", "18:00"):
            await at(hass, freezer, f"2026-12-{day} {when}")
    assert len(starts) == 1 and _messages(phone) == [CLEANING]


async def test_vacuum_retry_serves_a_new_leave(blueprints, freezer) -> None:
    """After an earlier clean, a new weekend-morning leave is still picked up at 10:00."""
    hass = blueprints
    _, starts, _ = await _away(hass, freezer, start="2026-12-11 10:00")  # Friday
    await _leave(hass, freezer, "2026-12-11 11:00")
    await at(hass, freezer, "2026-12-11 11:10")
    await _leave(hass, freezer, "2026-12-11 18:00", state="home")
    await _leave(hass, freezer, "2026-12-12 08:50")
    await at(hass, freezer, "2026-12-12 09:59")
    assert len(starts) == 1
    await at(hass, freezer, "2026-12-12 10:00")
    assert len(starts) == 2


async def test_vacuum_retry_needs_known_persons(blueprints, freezer) -> None:
    """M3: an `unknown` person is not away at a retry either."""
    hass = blueprints
    _, starts, _ = await _away(hass, freezer, start="2026-12-08 05:00")
    await _leave(hass, freezer, "2026-12-08 06:00", ADA, state="unknown")
    await _leave(hass, freezer, "2026-12-08 06:00", BEN)
    await at(hass, freezer, "2026-12-08 07:00")
    await at(hass, freezer, "2026-12-08 08:00")
    assert starts == []


@pytest.mark.parametrize("state", ["unavailable", "unknown", "cleaning", "returning", "error"])
async def test_vacuum_only_from_the_dock(blueprints, freezer, state) -> None:
    hass = blueprints
    phone, starts, _ = await _away(hass, freezer, vacuum=state)
    await _leave(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 12:00")
    assert starts == [] and phone == []


async def test_vacuum_idle_counts(blueprints, freezer) -> None:
    hass = blueprints
    _, starts, _ = await _away(hass, freezer, vacuum="idle")
    await _leave(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:10")
    assert len(starts) == 1


async def test_vacuum_days(blueprints, freezer) -> None:
    hass = blueprints
    _, starts, _ = await _away(hass, freezer, days=["mon", "wed"])
    await _leave(hass, freezer, "2026-12-08 11:00")  # Tuesday
    await at(hass, freezer, "2026-12-08 12:00")
    assert starts == []
    await _leave(hass, freezer, "2026-12-08 18:00", state="home")
    await _leave(hass, freezer, "2026-12-09 09:00")  # Wednesday
    await at(hass, freezer, "2026-12-09 09:10")
    assert len(starts) == 1


async def test_vacuum_min_hours_between_input(blueprints, freezer) -> None:
    hass = blueprints
    _, starts, _ = await _away(hass, freezer, min_hours_between=2)
    await _leave(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:10")
    await _leave(hass, freezer, "2026-12-08 12:00", state="home")
    await _leave(hass, freezer, "2026-12-08 13:30")
    await at(hass, freezer, "2026-12-08 13:40")
    assert len(starts) == 2


async def test_vacuum_returns_when_someone_arrives(blueprints, freezer) -> None:
    hass = blueprints
    _, starts, returns = await _away(hass, freezer, return_on_arrival=True)
    await _leave(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:10")
    assert len(starts) == 1
    await _set(hass, freezer, "2026-12-08 11:11", VAC, "cleaning")
    await _leave(hass, freezer, "2026-12-08 11:40", ADA, state="home")
    assert [c.data for c in returns] == [{"entity_id": [VAC]}]


async def test_vacuum_arrival_after_cleaning_leaves_it_docked(blueprints, freezer) -> None:
    hass = blueprints
    _, starts, returns = await _away(hass, freezer, return_on_arrival=True)
    await _leave(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:10")
    await _set(hass, freezer, "2026-12-08 11:11", VAC, "cleaning")
    await _set(hass, freezer, "2026-12-08 12:00", VAC, "docked")
    await _leave(hass, freezer, "2026-12-08 12:30", ADA, state="home")
    assert len(starts) == 1 and returns == []


async def test_vacuum_arrival_without_return_on_arrival(blueprints, freezer) -> None:
    hass = blueprints
    _, starts, returns = await _away(hass, freezer)
    await _leave(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:10")
    await _set(hass, freezer, "2026-12-08 11:11", VAC, "cleaning")
    await _leave(hass, freezer, "2026-12-08 11:40", ADA, state="home")
    assert len(starts) == 1 and returns == []


async def test_vacuum_return_wait_ends_after_3_hours(blueprints, freezer) -> None:
    hass = blueprints
    _, starts, returns = await _away(hass, freezer, return_on_arrival=True, min_hours_between=1)
    await _leave(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:10")
    await _set(hass, freezer, "2026-12-08 11:11", VAC, "cleaning")
    await at(hass, freezer, "2026-12-08 14:11")
    await _leave(hass, freezer, "2026-12-08 14:20", ADA, state="home")
    assert returns == []
    # The run is over: the next leave starts the robot again.
    await _set(hass, freezer, "2026-12-08 14:30", VAC, "docked")
    await _leave(hass, freezer, "2026-12-08 15:00", ADA)
    await at(hass, freezer, "2026-12-08 15:10")
    assert len(starts) == 2


async def test_vacuum_without_phones(blueprints, freezer) -> None:
    hass = blueprints
    phone, starts, _ = await _away(hass, freezer, notify_devices=[])
    await _leave(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:10")
    assert len(starts) == 1 and phone == []


async def test_vacuum_german_wording(blueprints, freezer) -> None:
    hass = blueprints
    phone, _, _ = await _away(
        hass, freezer, title="Saugroboter", message="Der Saugroboter putzt, während ihr weg seid.",
    )
    await _leave(hass, freezer, "2026-12-08 11:00")
    await at(hass, freezer, "2026-12-08 11:10")
    assert [(c.data["title"], c.data["message"]) for c in phone] == [
        ("Saugroboter", "Der Saugroboter putzt, während ihr weg seid.")
    ]


# --- robot care -----------------------------------------------------------------

WATER = "binary_sensor.robo_water_shortage"
FILTER = "sensor.robo_filter_time_left"
BRUSH = "sensor.robo_main_brush_time_left"
DIRTY = "binary_sensor.robo_dock_dirty_water_box"
WATER_MSG = "Water shortage needs a hand."
STUCK = "The robot vacuum is stuck and would like some help."
WEEK = "2026-W50"


def _registry_entity(hass, entry, device, domain, key, object_id, state, name, **attrs) -> str:
    entity = er.async_get(hass).async_get_or_create(
        domain, "roborock", key, suggested_object_id=object_id,
        config_entry=entry, device_id=device.id if device else None,
    )
    hass.states.async_set(entity.entity_id, state, {"friendly_name": name, **attrs})
    return entity.entity_id


def mock_robot(hass, robot_name="Robo", name_by_user=None) -> None:
    """A Roborock-like vacuum: its device, the dock device and their entities."""
    entry = MockConfigEntry(domain="roborock", title="Roborock")
    entry.add_to_hass(hass)
    devices = dr.async_get(hass)
    robot = devices.async_get_or_create(
        config_entry_id=entry.entry_id, identifiers={("roborock", "robo")}, name=robot_name,
    )
    dock = devices.async_get_or_create(
        config_entry_id=entry.entry_id, identifiers={("roborock", "robo_dock")},
        name=f"{robot_name} Dock",
    )
    shown = robot_name
    if name_by_user:
        robot = devices.async_update_device(robot.id, name_by_user=name_by_user)
        shown = name_by_user
    _registry_entity(hass, entry, robot, "vacuum", "vac", "robo", "docked", shown)
    _registry_entity(hass, entry, robot, "binary_sensor", "water", "robo_water_shortage",
                     "off", f"{shown} Water shortage", device_class="problem")
    hours = {"unit_of_measurement": "h", "device_class": "duration"}
    _registry_entity(hass, entry, robot, "sensor", "filter", "robo_filter_time_left",
                     "120.5", f"{shown} Filter time left", **hours)
    _registry_entity(hass, entry, robot, "sensor", "brush", "robo_main_brush_time_left",
                     "250", f"{shown} Main brush time left", **hours)
    _registry_entity(hass, entry, dock, "binary_sensor", "dirty", "robo_dock_dirty_water_box",
                     "off", f"{robot_name} Dock Dirty water box", device_class="problem")


def _care_quest(item: str, entity: str) -> dict:
    return {"title": f"Robot care: {item}", "minutes": 5, "xp": 15, "energy": "low",
            "dedupe_key": f"vacuum:{entity}:{WEEK}"}


async def _care(hass, freezer, *, cuest=True, cuest_kwargs=None, start="2026-12-08 10:00",
                robot=None, **inputs):
    await at(hass, freezer, start)
    device, phone = mock_phone(hass)
    calls = mock_cuest(hass, **(cuest_kwargs or {}))
    mock_robot(hass, **(robot or {}))
    config = {
        "vacuum": VAC,
        "attention_sensors": [WATER, DIRTY],
        "consumable_sensors": [FILTER, BRUSH],
        "notify_devices": [device],
    }
    if cuest:
        config["cuest_sensor"] = CUEST_SENSOR
    config.update(inputs)
    await add_automation(hass, CARE, config)
    return phone, calls


async def test_vacuum_care_quests(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, calls = await _care(hass, freezer)
    order = record_service_calls(hass)
    await _set(hass, freezer, "2026-12-08 11:00", WATER, "on")
    await at(hass, freezer, "2026-12-08 11:04")
    assert phone == [] and calls["add_quest"] == []
    await at(hass, freezer, "2026-12-08 11:05")
    # F12: the plain notification also goes out with Cuest, before the quest (F1).
    assert order == ["notify.mobile_app_test_phone", "cuest.add_quest"]
    assert [(c.data["title"], c.data["message"]) for c in phone] == [("Robot care", WATER_MSG)]
    assert [c.data for c in calls["add_quest"]] == [_care_quest("Water shortage", WATER)]
    await _set(hass, freezer, "2026-12-08 11:30", FILTER, "8")
    assert calls["add_quest"][-1].data == _care_quest("Filter time left", FILTER)
    assert _messages(phone)[-1] == "Filter time left needs a hand."
    await _set(hass, freezer, "2026-12-08 12:00", VAC, "error")
    await at(hass, freezer, "2026-12-08 12:04")
    assert len(calls["add_quest"]) == 2
    await at(hass, freezer, "2026-12-08 12:05")
    assert calls["add_quest"][-1].data == {
        "title": "Rescue the robot vacuum", "minutes": 2, "xp": 15, "energy": "low",
        "dedupe_key": "vacuum:vacuum.robo:error:2026-12-08T12:00",
    }
    assert _messages(phone)[-1] == STUCK
    assert phone[-1].data["title"] == "Robot care"
    assert not automation_warnings(caplog)


async def test_vacuum_care_short_blips_do_nothing(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _care(hass, freezer)
    await _set(hass, freezer, "2026-12-08 11:00", WATER, "on")
    await _set(hass, freezer, "2026-12-08 11:03", WATER, "off")
    await _set(hass, freezer, "2026-12-08 12:00", VAC, "error")
    await _set(hass, freezer, "2026-12-08 12:02", VAC, "docked")
    await at(hass, freezer, "2026-12-08 13:00")
    assert phone == [] and calls["add_quest"] == []


@pytest.mark.parametrize("state", ["unavailable", "unknown", "", "12", "10"])
async def test_vacuum_care_consumable_odd_or_fine(blueprints, freezer, state) -> None:
    hass = blueprints
    phone, calls = await _care(hass, freezer)
    await _set(hass, freezer, "2026-12-08 11:00", FILTER, state)
    await at(hass, freezer, "2026-12-08 12:00")
    assert phone == [] and calls["add_quest"] == []


async def test_vacuum_care_threshold_input(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _care(hass, freezer, consumable_threshold=24)
    await _set(hass, freezer, "2026-12-08 11:00", BRUSH, "23.5")
    assert calls["add_quest"][0].data == _care_quest("Main brush time left", BRUSH)


async def test_vacuum_care_dock_and_renamed_device(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _care(hass, freezer, robot={"name_by_user": "Saugi"})
    await _set(hass, freezer, "2026-12-08 11:00", DIRTY, "on")
    await at(hass, freezer, "2026-12-08 11:05")
    await _set(hass, freezer, "2026-12-08 11:10", FILTER, "5")
    assert [c.data["title"] for c in calls["add_quest"]] == [
        "Robot care: Dirty water box", "Robot care: Filter time left",
    ]


async def test_vacuum_care_entity_without_device(blueprints, freezer) -> None:
    hass = blueprints
    hass.states.async_set("binary_sensor.bin_full", "off", {"friendly_name": "Dust bin full"})
    phone, calls = await _care(hass, freezer, attention_sensors=["binary_sensor.bin_full"])
    await _set(hass, freezer, "2026-12-08 11:00", "binary_sensor.bin_full", "on")
    await at(hass, freezer, "2026-12-08 11:05")
    assert _messages(phone) == ["Dust bin full needs a hand."]
    assert calls["add_quest"][0].data["dedupe_key"] == f"vacuum:binary_sensor.bin_full:{WEEK}"


async def test_vacuum_care_several_at_once(blueprints, freezer) -> None:
    """M2: two items while the first is still talking to Cuest: both are handled (queued)."""
    hass = blueprints
    phone, _ = await _care(hass, freezer)
    release = asyncio.Event()
    added: list[ServiceCall] = []

    async def slow_add_quest(call: ServiceCall) -> None:
        added.append(call)
        await release.wait()

    hass.services.async_register(
        "cuest", "add_quest", slow_add_quest, schema=ADD_SCHEMA,
        supports_response=SupportsResponse.OPTIONAL,
    )
    await at(hass, freezer, "2026-12-08 11:00")
    hass.states.async_set(WATER, "on", hass.states.get(WATER).attributes)
    await settle(hass)
    await at(hass, freezer, "2026-12-08 11:01")
    hass.states.async_set(DIRTY, "on", hass.states.get(DIRTY).attributes)
    await settle(hass)
    await at(hass, freezer, "2026-12-08 11:05")
    # The first run waits for Cuest while the second item fires.
    assert [c.data["title"] for c in added] == ["Robot care: Water shortage"]
    await at(hass, freezer, "2026-12-08 11:06")
    release.set()
    await settle(hass)
    assert [c.data["title"] for c in added] == [
        "Robot care: Water shortage", "Robot care: Dirty water box",
    ]
    assert _messages(phone) == [WATER_MSG, "Dirty water box needs a hand."]


async def test_vacuum_care_quiet_hours_skip_the_message(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _care(hass, freezer, start="2026-12-08 22:00")
    await _set(hass, freezer, "2026-12-08 23:00", WATER, "on")
    await at(hass, freezer, "2026-12-08 23:05")
    await at(hass, freezer, "2026-12-09 08:00")
    assert phone == []
    assert [c.data["title"] for c in calls["add_quest"]] == ["Robot care: Water shortage"]


async def test_vacuum_care_german_wording(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _care(
        hass, freezer, title="Saugroboter", message="{item}: bitte kurz nachsehen.",
        stuck_message="Der Saugroboter steckt fest.", quest_title="Saugroboter: {item}",
    )
    await _set(hass, freezer, "2026-12-08 11:00", FILTER, "3")
    await _set(hass, freezer, "2026-12-08 11:10", VAC, "error")
    await at(hass, freezer, "2026-12-08 11:15")
    assert [(c.data["title"], c.data["message"]) for c in phone] == [
        ("Saugroboter", "Filter time left: bitte kurz nachsehen."),
        ("Saugroboter", "Der Saugroboter steckt fest."),
    ]
    assert [c.data["title"] for c in calls["add_quest"]] == [
        "Saugroboter: Filter time left", "Rescue the robot vacuum",
    ]


async def test_vacuum_care_quest_title_is_clamped(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _care(hass, freezer, quest_title="  ", stuck_quest_title=" ")
    await _set(hass, freezer, "2026-12-08 11:00", FILTER, "3")
    await _set(hass, freezer, "2026-12-08 11:10", VAC, "error")
    await at(hass, freezer, "2026-12-08 11:15")
    assert [c.data["title"] for c in calls["add_quest"]] == [
        "Robot care: Filter time left", "Rescue the robot vacuum",
    ]


async def test_vacuum_care_empty_sensor_lists(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _care(hass, freezer, attention_sensors=[], consumable_sensors=[])
    await _set(hass, freezer, "2026-12-08 11:00", VAC, "error")
    await at(hass, freezer, "2026-12-08 11:05")
    assert _messages(phone) == [STUCK] and len(calls["add_quest"]) == 1


async def test_vacuum_care_without_cuest(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _care(hass, freezer, cuest=False)
    await _set(hass, freezer, "2026-12-08 11:00", WATER, "on")
    await at(hass, freezer, "2026-12-08 11:05")
    assert _messages(phone) == [WATER_MSG]
    assert calls["add_quest"] == []


async def test_vacuum_care_cuest_sensor_unavailable(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _care(hass, freezer)
    set_cuest_state(hass, state="unavailable")
    await _set(hass, freezer, "2026-12-08 11:00", WATER, "on")
    await at(hass, freezer, "2026-12-08 11:05")
    assert _messages(phone) == [WATER_MSG] and calls["add_quest"] == []


async def test_vacuum_care_cuest_down(blueprints, freezer, caplog) -> None:
    """F16: Cuest not connected: the message still goes out, the next item still runs."""
    hass = blueprints
    phone, calls = await _care(
        hass, freezer, cuest_kwargs={"raise_exception": HomeAssistantError("not connected")},
    )
    await _set(hass, freezer, "2026-12-08 11:00", WATER, "on")
    await at(hass, freezer, "2026-12-08 11:05")
    await _set(hass, freezer, "2026-12-08 11:10", FILTER, "4")
    assert _messages(phone) == [WATER_MSG, "Filter time left needs a hand."]
    assert len(calls["add_quest"]) == 2
    assert "not connected" in caplog.text
    assert hass.states.get("automation.t").state == "on"


async def test_vacuum_care_cuest_without_add_quest(blueprints, freezer, caplog) -> None:
    """F1: an old Cuest without add_quest: the message has already gone out."""
    hass = blueprints
    phone, _ = await _care(hass, freezer, cuest_kwargs={"unregistered": ("add_quest",)})
    await _set(hass, freezer, "2026-12-08 11:00", WATER, "on")
    await at(hass, freezer, "2026-12-08 11:05")
    assert _messages(phone) == [WATER_MSG]
    assert "Service not found" in caplog.text
    assert hass.states.get("automation.t").state == "on"


async def test_vacuum_care_quest_already_there_is_fine(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, calls = await _care(hass, freezer, cuest_kwargs={"created": False})
    await _set(hass, freezer, "2026-12-08 11:00", FILTER, "4")
    assert len(calls["add_quest"]) == 1
    assert not automation_warnings(caplog)


async def test_vacuum_care_without_phones(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _care(hass, freezer, notify_devices=[])
    await _set(hass, freezer, "2026-12-08 11:00", FILTER, "4")
    assert phone == [] and calls["add_quest"][0].data == _care_quest("Filter time left", FILTER)
