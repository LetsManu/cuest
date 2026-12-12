"""Door devices: the doorbell (vibration sensor on an old gong)."""

from __future__ import annotations

import pytest

from pytest_homeassistant_custom_component.common import async_mock_service

from blueprint_harness import (
    add_automation,
    at,
    automation_warnings,
    mock_old_phone,
    mock_phone,
    settle,
)

DOORBELL = "doorbell_vibration.yaml"
BELL = "binary_sensor.gong_vibration"
DOOR = "binary_sensor.eingang"
ADA = "person.ada"
BEN = "person.ben"
CHIME = "http://homeassistant.local:8123/cuest/doorbell.wav"
REMOVED_PHONE = "0123456789abcdef0123456789abcdef"  # a device id no longer in the registry


async def _speakers(hass, **states: str) -> list[str]:
    """Set media player states (kueche="playing" -> media_player.kueche); return the ids."""
    ids = []
    for name, state in states.items():
        entity = f"media_player.{name}"
        hass.states.async_set(entity, state)
        ids.append(entity)
    return ids


def _mocks(hass):
    announce = async_mock_service(hass, "music_assistant", "play_announcement")
    logbook = async_mock_service(hass, "logbook", "log")
    return announce, logbook


async def _doorbell(hass, freezer, *, start="2026-12-12 15:00:00", doors=(), persons=(),
                    person_state="home", **inputs):
    """A doorbell with a phone, kueche (playing), bad (idle) and tv (off) speakers."""
    # The doors have been still for a long while.
    await at(hass, freezer, "2026-12-12 12:00:00")
    for door in doors:
        hass.states.async_set(door, "off")
    await at(hass, freezer, start)
    device, phone = mock_phone(hass)
    announce, logbook = _mocks(hass)
    speakers = await _speakers(hass, kueche="playing", bad="idle", tv="off")
    hass.states.async_set(BELL, "off")
    for person in persons:
        hass.states.async_set(person, person_state)
    config = {
        "bell_sensor": BELL,
        "notify_devices": [device],
        "speakers": speakers,
        "chime_url": CHIME,
    }
    if doors:
        config["door_contacts"] = list(doors)
    if persons:
        config["persons"] = list(persons)
    config.update(inputs)
    await add_automation(hass, DOORBELL, config)
    return phone, announce, logbook


async def _ring(hass) -> None:
    hass.states.async_set(BELL, "on")
    await settle(hass)


def _texts(phone) -> list[tuple[str, str]]:
    return [(c.data["title"], c.data["message"]) for c in phone]


async def test_doorbell_rings(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, announce, logbook = await _doorbell(hass, freezer)
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:00:09")
    assert phone == [] and announce == [] and logbook == []
    await at(hass, freezer, "2026-12-12 15:00:10")
    assert _texts(phone) == [("Doorbell", "Someone is at the door.")]
    assert phone[0].data["data"]["tag"] == "cuest-doorbell"
    assert len(announce) == 1
    data = announce[0].data
    assert sorted(data["entity_id"]) == ["media_player.bad", "media_player.kueche"]
    assert data["url"] == CHIME
    assert data["use_pre_announce"] is False
    assert data["announce_volume"] == 60
    assert len(logbook) == 1
    assert logbook[0].data["name"] == "Doorbell"
    assert logbook[0].data["message"] == "Someone is at the door."
    assert automation_warnings(caplog) == []


async def test_doorbell_door_changed_just_before_is_ignored(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook = await _doorbell(hass, freezer, doors=[DOOR])
    hass.states.async_set(DOOR, "on")
    await at(hass, freezer, "2026-12-12 15:00:05")
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:00:25")
    assert phone == [] and announce == [] and logbook == []


async def test_doorbell_door_opened_right_after_is_ignored(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook = await _doorbell(hass, freezer, doors=[DOOR])
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:00:04")
    hass.states.async_set(DOOR, "on")
    await settle(hass)
    await at(hass, freezer, "2026-12-12 15:00:20")
    assert phone == [] and announce == [] and logbook == []


async def test_doorbell_door_attribute_change_does_not_count(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook = await _doorbell(hass, freezer, doors=[DOOR])
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:00:04")
    hass.states.async_set(DOOR, "off", {"battery": 80})
    await settle(hass)
    await at(hass, freezer, "2026-12-12 15:00:10")
    assert len(phone) == 1


async def test_doorbell_door_far_from_ring_still_rings(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook = await _doorbell(hass, freezer, doors=[DOOR])
    hass.states.async_set(DOOR, "on")
    await at(hass, freezer, "2026-12-12 15:00:30")
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:00:40")
    assert len(phone) == 1 and len(announce) == 1


async def test_doorbell_cooldown(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook = await _doorbell(hass, freezer)
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:00:10")
    assert len(phone) == 1
    await at(hass, freezer, "2026-12-12 15:00:14")
    hass.states.async_set(BELL, "off")
    await at(hass, freezer, "2026-12-12 15:00:15")
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:00:30")
    assert len(phone) == 1
    await at(hass, freezer, "2026-12-12 15:00:50")
    hass.states.async_set(BELL, "off")
    await at(hass, freezer, "2026-12-12 15:01:00")
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:01:10")
    assert len(phone) == 2 and len(announce) == 2 and len(logbook) == 2


async def test_doorbell_quiet_hours_phone_only(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook = await _doorbell(hass, freezer, start="2026-12-12 23:30:00")
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 23:30:10")
    assert _texts(phone) == [("Doorbell", "Someone is at the door.")]
    assert announce == []
    assert len(logbook) == 1


async def test_doorbell_everyone_away(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook = await _doorbell(
        hass, freezer, persons=[ADA, BEN], person_state="not_home")
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:00:10")
    assert _texts(phone) == [("Doorbell", "Someone rang the doorbell while nobody was home.")]
    assert announce == []
    assert len(logbook) == 1
    assert logbook[0].data["message"] == "Someone rang the doorbell while nobody was home."


async def test_doorbell_someone_home_still_chimes(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook = await _doorbell(hass, freezer, persons=[ADA, BEN])
    hass.states.async_set(BEN, "not_home")
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:00:10")
    assert _texts(phone) == [("Doorbell", "Someone is at the door.")]
    assert len(announce) == 1


@pytest.mark.parametrize("case", ["no_chime_url", "speakers_off"])
async def test_doorbell_no_chime_url_or_speakers_still_tells_phone(blueprints, freezer, case) -> None:
    hass = blueprints
    inputs = {"chime_url": ""} if case == "no_chime_url" else {}
    phone, announce, logbook = await _doorbell(hass, freezer, **inputs)
    if case == "speakers_off":
        await _speakers(hass, kueche="off", bad="standby", tv="unavailable")
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:00:10")
    assert len(phone) == 1
    assert announce == []
    assert len(logbook) == 1


async def test_doorbell_old_phone_does_not_stop_the_ring(blueprints, freezer, caplog) -> None:
    hass = blueprints
    await at(hass, freezer, "2026-12-12 15:00:00")
    device, phone = mock_phone(hass)
    announce, logbook = _mocks(hass)
    speakers = await _speakers(hass, kueche="playing")
    hass.states.async_set(BELL, "off")
    await add_automation(hass, DOORBELL, {
        "bell_sensor": BELL,
        "notify_devices": [mock_old_phone(hass), REMOVED_PHONE, device],
        "speakers": speakers,
        "chime_url": CHIME,
    })
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:00:10")
    assert len(phone) == 1
    assert len(announce) == 1 and len(logbook) == 1
    assert automation_warnings(caplog) == []


async def test_doorbell_from_unavailable_does_not_ring(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook = await _doorbell(hass, freezer)
    hass.states.async_set(BELL, "unavailable")
    await settle(hass)
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:00:20")
    assert phone == [] and announce == [] and logbook == []
