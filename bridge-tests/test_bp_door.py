"""Door devices: the doorbell (vibration sensor on an old gong) and the intercom ring."""

from __future__ import annotations

import pytest

from homeassistant.exceptions import HomeAssistantError

from pytest_homeassistant_custom_component.common import async_mock_service

from blueprint_harness import (
    add_automation,
    at,
    automation_warnings,
    mock_old_phone,
    mock_phone,
    settle,
    tap_action,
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


# --- intercom ring ----------------------------------------------------------

INTERCOM = "intercom_ring.yaml"
RING_BS = "binary_sensor.opener_ring"
RING_EVENT = "event.opener_ring"
LOCK = "lock.opener"
BUTTON = "button.opener_open"


async def _intercom(hass, freezer, *, ring=RING_BS, initial="off", opener=LOCK,
                    start="2026-12-12 15:00:00", **inputs):
    """An intercom ring with a phone, kueche (playing), bad (idle) and tv (off) speakers."""
    await at(hass, freezer, start)
    device, phone = mock_phone(hass)
    announce, logbook = _mocks(hass)
    opened = {
        "lock": async_mock_service(hass, "lock", "open"),
        "button": async_mock_service(hass, "button", "press"),
    }
    speakers = await _speakers(hass, kueche="playing", bad="idle", tv="off")
    hass.states.async_set(ring, initial)
    config = {
        "ring_entity": ring,
        "notify_devices": [device],
        "speakers": speakers,
        "chime_url": CHIME,
    }
    if opener:
        config["door_opener"] = opener
    config.update(inputs)
    await add_automation(hass, INTERCOM, config)
    return phone, announce, logbook, opened


async def _press(hass, entity=RING_BS, state="on") -> None:
    hass.states.async_set(entity, state)
    await settle(hass)


async def test_intercom_ring_binary_sensor(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, announce, logbook, _ = await _intercom(hass, freezer)
    await _press(hass)
    assert _texts(phone) == [("Intercom", "Someone is ringing downstairs.")]
    data = phone[0].data["data"]
    assert data["tag"] == "cuest-intercom"
    assert [b["title"] for b in data["actions"]] == ["Open"]
    assert data["actions"][0]["action"] == "CUEST_INTERCOM_OPEN_binary_sensor_opener_ring"
    assert len(announce) == 1
    assert sorted(announce[0].data["entity_id"]) == ["media_player.bad", "media_player.kueche"]
    assert announce[0].data["url"] == CHIME
    assert announce[0].data["use_pre_announce"] is False
    assert len(logbook) == 1
    assert logbook[0].data["name"] == "Intercom"
    assert logbook[0].data["message"] == "Someone is ringing downstairs."
    assert automation_warnings(caplog) == []


async def test_intercom_binary_sensor_turning_off_does_not_ring(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook, _ = await _intercom(hass, freezer, initial="on")
    await _press(hass, state="off")
    assert phone == [] and announce == [] and logbook == []


async def test_intercom_attribute_change_does_not_ring(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook, _ = await _intercom(hass, freezer)
    await _press(hass)
    assert len(phone) == 1
    hass.states.async_set(RING_BS, "on", {"battery": 80})
    await settle(hass)
    assert len(phone) == 1


async def test_intercom_ring_event_entity(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook, _ = await _intercom(
        hass, freezer, ring=RING_EVENT, initial="2026-12-12T14:00:00.000+00:00")
    await _press(hass, RING_EVENT, "2026-12-12T14:05:00.000+00:00")
    await _press(hass, RING_EVENT, "2026-12-12T14:06:00.000+00:00")
    assert len(phone) == 2 and len(announce) == 2 and len(logbook) == 2


@pytest.mark.parametrize("ring", [RING_BS, RING_EVENT])
async def test_intercom_from_unavailable_does_not_ring(blueprints, freezer, ring) -> None:
    hass = blueprints
    phone, announce, logbook, _ = await _intercom(hass, freezer, ring=ring)
    await _press(hass, ring, "unavailable")
    await _press(hass, ring, "on" if ring == RING_BS else "2026-12-12T14:05:00.000+00:00")
    assert phone == [] and announce == [] and logbook == []


async def test_intercom_going_unavailable_does_not_ring(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook, _ = await _intercom(
        hass, freezer, ring=RING_EVENT, initial="2026-12-12T14:00:00.000+00:00")
    await _press(hass, RING_EVENT, "unavailable")
    assert phone == [] and announce == [] and logbook == []


async def test_intercom_open_with_lock(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook, opened = await _intercom(hass, freezer)
    await _press(hass)
    await at(hass, freezer, "2026-12-12 15:01:00")
    await tap_action(hass, phone[0], "Open")
    assert [c.data["entity_id"] for c in opened["lock"]] == [LOCK]
    assert opened["button"] == []
    assert _texts(phone)[1:] == [("Intercom", "Door opened.")]
    assert phone[1].data["data"]["tag"] == "cuest-intercom"
    assert "actions" not in phone[1].data["data"]
    assert len(phone) == 2


async def test_intercom_open_with_button(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook, opened = await _intercom(hass, freezer, opener=BUTTON)
    await _press(hass)
    await at(hass, freezer, "2026-12-12 15:01:00")
    await tap_action(hass, phone[0], "Open")
    assert [c.data["entity_id"] for c in opened["button"]] == [BUTTON]
    assert opened["lock"] == []
    assert _texts(phone)[1:] == [("Intercom", "Door opened.")]


async def test_intercom_tap_too_late(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook, opened = await _intercom(hass, freezer)
    await _press(hass)
    await at(hass, freezer, "2026-12-12 15:04:00")
    await tap_action(hass, phone[0], "Open")
    assert opened["lock"] == [] and opened["button"] == []
    assert _texts(phone)[1:] == [
        ("Intercom", "That ring was a while ago, so the door stays closed.")]


async def test_intercom_open_window_is_configurable(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook, opened = await _intercom(hass, freezer, open_window=10)
    await _press(hass)
    await at(hass, freezer, "2026-12-12 15:09:00")
    await tap_action(hass, phone[0], "Open")
    assert len(opened["lock"]) == 1


async def test_intercom_tap_after_new_ring_uses_the_newest_ring(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook, opened = await _intercom(hass, freezer)
    await _press(hass)
    await at(hass, freezer, "2026-12-12 15:04:00")
    await _press(hass, state="off")
    await _press(hass)
    await at(hass, freezer, "2026-12-12 15:05:00")
    await tap_action(hass, phone[0], "Open")
    assert len(opened["lock"]) == 1


async def test_intercom_without_opener_has_no_button(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook, opened = await _intercom(hass, freezer, opener="")
    await _press(hass)
    assert _texts(phone) == [("Intercom", "Someone is ringing downstairs.")]
    assert "actions" not in phone[0].data["data"]
    assert len(announce) == 1 and len(logbook) == 1


async def test_intercom_quiet_hours_phone_only(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook, _ = await _intercom(hass, freezer, start="2026-12-12 23:30:00")
    await _press(hass)
    assert _texts(phone) == [("Intercom", "Someone is ringing downstairs.")]
    assert [b["title"] for b in phone[0].data["data"]["actions"]] == ["Open"]
    assert announce == []
    assert len(logbook) == 1


@pytest.mark.parametrize("case", ["no_chime_url", "speakers_off"])
async def test_intercom_no_chime_url_or_speakers_still_tells_phone(blueprints, freezer, case) -> None:
    hass = blueprints
    inputs = {"chime_url": ""} if case == "no_chime_url" else {}
    phone, announce, logbook, _ = await _intercom(hass, freezer, **inputs)
    if case == "speakers_off":
        await _speakers(hass, kueche="off", bad="standby", tv="unavailable")
    await _press(hass)
    assert len(phone) == 1 and announce == [] and len(logbook) == 1


async def test_intercom_old_phone_does_not_stop_the_ring(blueprints, freezer, caplog) -> None:
    hass = blueprints
    await at(hass, freezer, "2026-12-12 15:00:00")
    device, phone = mock_phone(hass)
    announce, logbook = _mocks(hass)
    async_mock_service(hass, "lock", "open")
    speakers = await _speakers(hass, kueche="playing")
    hass.states.async_set(RING_BS, "off")
    await add_automation(hass, INTERCOM, {
        "ring_entity": RING_BS,
        "door_opener": LOCK,
        "notify_devices": [mock_old_phone(hass), REMOVED_PHONE, device],
        "speakers": speakers,
        "chime_url": CHIME,
    })
    await _press(hass)
    assert len(phone) == 1 and len(announce) == 1 and len(logbook) == 1
    assert automation_warnings(caplog) == []


@pytest.mark.parametrize("opener", [LOCK, BUTTON])
async def test_intercom_failed_open_sends_no_opened_message(blueprints, freezer, opener) -> None:
    hass = blueprints
    phone, announce, logbook, _ = await _intercom(hass, freezer, opener=opener)

    async def fail(call):
        raise HomeAssistantError("opener unreachable")

    domain, service = ("lock", "open") if opener == LOCK else ("button", "press")
    hass.services.async_register(domain, service, fail)
    await _press(hass)
    await at(hass, freezer, "2026-12-12 15:01:00")
    await tap_action(hass, phone[0], "Open")
    assert len(phone) == 1  # only the ring message, no "Door opened."
