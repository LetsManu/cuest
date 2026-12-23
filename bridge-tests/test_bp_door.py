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


# --- front door lock --------------------------------------------------------

FRONT = "front_door_lock.yaml"
NUKI = "lock.haustuer"
CONTACT = "binary_sensor.haustuer_kontakt"
NIGHT_TEXT = ("Front door", "The front door is not locked yet.")
AWAY_TEXT = ("Front door", "Everyone is out and the front door is not locked.")
OPEN_TEXT = ("Front door", "The front door is still open.")
JAMMED_TEXT = ("Front door", "The front door lock is stuck. Please have a look.")
UNREACHABLE_TEXT = ("Front door", "The front door lock can't be reached right now.")
UNCONFIRMED_TEXT = ("Front door", "The lock did not confirm. Please check the door.")


async def _front(hass, freezer, *, lock_state="unlocked", contact=None, persons=(),
                 person_state="home", start="2026-12-12 22:59:00", effect="locked", **inputs):
    """A front door guard with a phone; returns (phone, lock.lock calls).

    `lock.lock` sets the lock to `effect` (None: the state does not change).
    """
    await at(hass, freezer, start)
    device, phone = mock_phone(hass)
    locked: list = []

    async def lock_lock(call):
        locked.append(call)
        if effect:
            hass.states.async_set(NUKI, effect)

    hass.services.async_register("lock", "lock", lock_lock)
    hass.states.async_set(NUKI, lock_state)
    config = {"lock": NUKI, "notify_devices": [device]}
    if contact:
        hass.states.async_set(contact, "off")
        config["door_contact"] = contact
    if persons:
        for person in persons:
            hass.states.async_set(person, person_state)
        config["persons"] = list(persons)
    config.update(inputs)
    await add_automation(hass, FRONT, config)
    return phone, locked


async def _leave(hass, *persons: str) -> None:
    for person in persons:
        hass.states.async_set(person, "not_home")
    await settle(hass)


async def test_lock_night_unlocked(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, locked = await _front(hass, freezer)
    await at(hass, freezer, "2026-12-12 23:00:00")
    assert _texts(phone) == [NIGHT_TEXT]
    data = phone[0].data["data"]
    assert data["tag"] == "cuest-front-door"
    assert [b["title"] for b in data["actions"]] == ["Lock"]
    assert data["actions"][0]["action"] == "CUEST_LOCK_lock_haustuer"
    assert locked == []
    await tap_action(hass, phone[0], "Lock")
    assert [c.data["entity_id"] for c in locked] == [NUKI]
    assert _texts(phone)[1:] == [("Front door", "Front door locked.")]
    assert "actions" not in phone[1].data["data"]
    assert phone[1].data["data"]["tag"] == "cuest-front-door"
    assert automation_warnings(caplog) == []


@pytest.mark.parametrize("state", ["open", "opening", "unlocking"])
async def test_lock_night_other_not_locked_states_speak(blueprints, freezer, state) -> None:
    hass = blueprints
    phone, _ = await _front(hass, freezer, lock_state=state)
    await at(hass, freezer, "2026-12-12 23:00:00")
    assert _texts(phone) == [NIGHT_TEXT]


@pytest.mark.parametrize("state", ["locked", "locking", "unavailable", "unknown"])
async def test_lock_night_says_nothing_unless_really_unlocked(blueprints, freezer, state) -> None:
    hass = blueprints
    phone, locked = await _front(hass, freezer, lock_state=state)
    await at(hass, freezer, "2026-12-12 23:00:00")
    assert phone == [] and locked == []


@pytest.mark.parametrize("state", ["locked", "locking", "unavailable", "unknown"])
async def test_lock_away_says_nothing_unless_really_unlocked(blueprints, freezer, state) -> None:
    hass = blueprints
    phone, _ = await _front(hass, freezer, lock_state=state, start="2026-12-12 10:00:00",
                            persons=[ADA, BEN])
    await _leave(hass, ADA, BEN)
    await at(hass, freezer, "2026-12-12 10:10:00")
    assert phone == []


async def test_lock_everyone_away(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _front(hass, freezer, start="2026-12-12 10:00:00", persons=[ADA, BEN])
    await _leave(hass, ADA, BEN)
    await at(hass, freezer, "2026-12-12 10:09:00")
    assert phone == []
    await at(hass, freezer, "2026-12-12 10:10:00")
    assert _texts(phone) == [AWAY_TEXT]
    assert [b["title"] for b in phone[0].data["data"]["actions"]] == ["Lock"]


async def test_lock_someone_home_says_nothing(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _front(hass, freezer, start="2026-12-12 10:00:00", persons=[ADA, BEN])
    hass.states.async_set(BEN, "not_home")
    await at(hass, freezer, "2026-12-12 10:30:00")
    assert phone == []


async def test_lock_away_delay_restarts_when_someone_returns(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _front(hass, freezer, start="2026-12-12 10:00:00", persons=[ADA, BEN])
    await _leave(hass, ADA, BEN)
    await at(hass, freezer, "2026-12-12 10:08:00")
    hass.states.async_set(ADA, "home")
    await at(hass, freezer, "2026-12-12 10:09:00")
    await _leave(hass, ADA)
    await at(hass, freezer, "2026-12-12 10:17:00")
    assert phone == []
    await at(hass, freezer, "2026-12-12 10:19:00")
    assert _texts(phone) == [AWAY_TEXT]


async def test_lock_without_persons_never_counts_as_away(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _front(hass, freezer, start="2026-12-12 10:00:00")
    await at(hass, freezer, "2026-12-12 11:00:00")
    assert phone == []


async def test_lock_door_open_no_button(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _front(hass, freezer, contact=CONTACT)
    hass.states.async_set(CONTACT, "on")
    await at(hass, freezer, "2026-12-12 23:00:00")
    assert _texts(phone) == [OPEN_TEXT]
    assert "actions" not in phone[0].data["data"]


async def test_lock_door_closed_contact_gives_button(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _front(hass, freezer, contact=CONTACT)
    await at(hass, freezer, "2026-12-12 23:00:00")
    assert _texts(phone) == [NIGHT_TEXT]
    assert [b["title"] for b in phone[0].data["data"]["actions"]] == ["Lock"]


async def test_lock_tap_with_door_open_does_not_lock(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _front(hass, freezer, contact=CONTACT)
    await at(hass, freezer, "2026-12-12 23:00:00")
    assert _texts(phone) == [NIGHT_TEXT]
    hass.states.async_set(CONTACT, "on")
    await tap_action(hass, phone[0], "Lock")
    assert locked == []
    assert _texts(phone)[1:] == [OPEN_TEXT]


async def test_lock_tap_is_honoured_at_any_time(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _front(hass, freezer)
    await at(hass, freezer, "2026-12-12 23:00:00")
    await at(hass, freezer, "2026-12-13 14:00:00")
    await tap_action(hass, phone[0], "Lock")
    assert len(locked) == 1
    assert _texts(phone)[1:] == [("Front door", "Front door locked.")]


async def test_lock_tap_when_already_locked_still_confirms(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _front(hass, freezer)
    await at(hass, freezer, "2026-12-12 23:00:00")
    hass.states.async_set(NUKI, "locked")
    await tap_action(hass, phone[0], "Lock")
    assert _texts(phone)[1:] == [("Front door", "Front door locked.")]


async def test_lock_failed_lock_sends_no_locked_message(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _front(hass, freezer)

    async def fail(call):
        raise HomeAssistantError("lock unreachable")

    hass.services.async_register("lock", "lock", fail)
    await at(hass, freezer, "2026-12-12 23:00:00")
    await tap_action(hass, phone[0], "Lock")
    assert len(phone) == 1  # only the reminder, no "Front door locked."


async def test_lock_jammed_alert(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _front(hass, freezer, lock_state="locked", start="2026-12-12 15:00:00")
    hass.states.async_set(NUKI, "jammed")
    await settle(hass)
    assert _texts(phone) == [JAMMED_TEXT]
    assert "actions" not in phone[0].data["data"]
    assert locked == []


async def test_lock_other_state_changes_say_nothing(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _front(hass, freezer, lock_state="locked", start="2026-12-12 15:00:00")
    hass.states.async_set(NUKI, "unlocked")
    await settle(hass)
    hass.states.async_set(NUKI, "unavailable")
    await settle(hass)
    assert phone == []


async def test_lock_custom_wording(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _front(hass, freezer, title="Haustür", night_message="Nicht abgesperrt.",
                            lock_button="Absperren", locked_message="Abgesperrt.")
    await at(hass, freezer, "2026-12-12 23:00:00")
    assert _texts(phone) == [("Haustür", "Nicht abgesperrt.")]
    await tap_action(hass, phone[0], "Absperren")
    assert _texts(phone)[1:] == [("Haustür", "Abgesperrt.")]


async def test_lock_night_time_is_configurable(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _front(hass, freezer, start="2026-12-12 21:00:00", night_time="21:30:00")
    await at(hass, freezer, "2026-12-12 21:30:00")
    assert len(phone) == 1


async def test_lock_old_phone_does_not_stop_the_message(blueprints, freezer, caplog) -> None:
    hass = blueprints
    await at(hass, freezer, "2026-12-12 22:59:00")
    device, phone = mock_phone(hass)
    async_mock_service(hass, "lock", "lock")
    hass.states.async_set(NUKI, "unlocked")
    await add_automation(hass, FRONT, {
        "lock": NUKI,
        "notify_devices": [mock_old_phone(hass), REMOVED_PHONE, device],
    })
    await at(hass, freezer, "2026-12-12 23:00:00")
    assert _texts(phone) == [NIGHT_TEXT]
    assert automation_warnings(caplog) == []


@pytest.mark.parametrize("state", ["unavailable", "unknown"])
async def test_lock_tap_on_unreachable_lock_says_so(blueprints, freezer, state) -> None:
    hass = blueprints
    phone, locked = await _front(hass, freezer)
    await at(hass, freezer, "2026-12-12 23:00:00")
    hass.states.async_set(NUKI, state)
    await tap_action(hass, phone[0], "Lock")
    assert locked == []
    assert _texts(phone)[1:] == [UNREACHABLE_TEXT]
    assert "actions" not in phone[1].data["data"]
    assert phone[1].data["data"]["tag"] == "cuest-front-door"


async def test_lock_tap_door_open_beats_unreachable(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _front(hass, freezer, contact=CONTACT)
    await at(hass, freezer, "2026-12-12 23:00:00")
    hass.states.async_set(CONTACT, "on")
    hass.states.async_set(NUKI, "unavailable")
    await tap_action(hass, phone[0], "Lock")
    assert locked == []
    assert _texts(phone)[1:] == [OPEN_TEXT]


async def test_lock_tap_without_confirmation_says_so_after_a_minute(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _front(hass, freezer, effect=None)
    await at(hass, freezer, "2026-12-12 23:00:00")
    await tap_action(hass, phone[0], "Lock")
    assert len(locked) == 1
    await at(hass, freezer, "2026-12-12 23:00:59")
    assert len(phone) == 1
    await at(hass, freezer, "2026-12-12 23:01:01")
    assert _texts(phone)[1:] == [UNCONFIRMED_TEXT]
    assert "actions" not in phone[1].data["data"]


async def test_lock_tap_waits_for_the_lock_to_finish(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _front(hass, freezer, effect="locking")
    await at(hass, freezer, "2026-12-12 23:00:00")
    await tap_action(hass, phone[0], "Lock")
    assert len(phone) == 1
    await at(hass, freezer, "2026-12-12 23:00:20")
    hass.states.async_set(NUKI, "locked")
    await settle(hass)
    assert _texts(phone)[1:] == [("Front door", "Front door locked.")]


async def test_lock_tap_jammed_lock_says_stuck(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _front(hass, freezer, effect="jammed")
    await at(hass, freezer, "2026-12-12 23:00:00")
    await tap_action(hass, phone[0], "Lock")
    assert len(locked) == 1
    # The jammed trigger and the tap both speak the stuck message; never "locked".
    assert JAMMED_TEXT in _texts(phone)[1:]
    assert ("Front door", "Front door locked.") not in _texts(phone)
    assert UNCONFIRMED_TEXT not in _texts(phone)


async def test_lock_jammed_alert_ignores_the_door_contact(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _front(hass, freezer, lock_state="locked", contact=CONTACT,
                            start="2026-12-12 15:00:00")
    hass.states.async_set(CONTACT, "on")
    hass.states.async_set(NUKI, "jammed")
    await settle(hass)
    assert _texts(phone) == [JAMMED_TEXT]


async def test_lock_new_wording_is_configurable(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _front(hass, freezer, unreachable_message="Nicht erreichbar.",
                            unconfirmed_message="Keine Bestätigung.", effect=None)
    await at(hass, freezer, "2026-12-12 23:00:00")
    hass.states.async_set(NUKI, "unavailable")
    await tap_action(hass, phone[0], "Lock")
    assert _texts(phone)[1:] == [("Front door", "Nicht erreichbar.")]
    hass.states.async_set(NUKI, "unlocked")
    await tap_action(hass, phone[0], "Lock")
    await at(hass, freezer, "2026-12-12 23:01:30")
    assert _texts(phone)[2:] == [("Front door", "Keine Bestätigung.")]


# --- intercom: reachability, sensor ring, authentication --------------------

OPENER_UNREACHABLE = ("Intercom", "The door opener can't be reached right now.")


@pytest.mark.parametrize("opener", [LOCK, BUTTON])
async def test_intercom_tap_on_unavailable_opener_says_so(blueprints, freezer, opener) -> None:
    hass = blueprints
    phone, announce, logbook, opened = await _intercom(hass, freezer, opener=opener)
    hass.states.async_set(opener, "unavailable")
    await _press(hass)
    await at(hass, freezer, "2026-12-12 15:01:00")
    await tap_action(hass, phone[0], "Open")
    assert opened["lock"] == [] and opened["button"] == []
    assert _texts(phone)[1:] == [OPENER_UNREACHABLE]
    assert "actions" not in phone[1].data["data"]


async def test_intercom_button_opener_unknown_state_still_opens(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook, opened = await _intercom(hass, freezer, opener=BUTTON)
    hass.states.async_set(BUTTON, "unknown")  # a button is unknown until first pressed
    await _press(hass)
    await at(hass, freezer, "2026-12-12 15:01:00")
    await tap_action(hass, phone[0], "Open")
    assert len(opened["button"]) == 1
    assert _texts(phone)[1:] == [("Intercom", "Door opened.")]


async def test_intercom_unreachable_message_is_configurable(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook, opened = await _intercom(
        hass, freezer, unreachable_message="Nicht erreichbar.")
    hass.states.async_set(LOCK, "unavailable")
    await _press(hass)
    await tap_action(hass, phone[0], "Open")
    assert _texts(phone)[1:] == [("Intercom", "Nicht erreichbar.")]


async def test_intercom_ring_with_sensor_entity(blueprints, freezer) -> None:
    hass = blueprints
    ring = "sensor.opener_ring_time"
    phone, announce, logbook, opened = await _intercom(
        hass, freezer, ring=ring, initial="2026-12-12T14:00:00+00:00")
    await _press(hass, ring, "2026-12-12T14:05:00+00:00")
    assert len(phone) == 1 and len(announce) == 1 and len(logbook) == 1
    await _press(hass, ring, "unavailable")
    await _press(hass, ring, "2026-12-12T14:06:00+00:00")
    assert len(phone) == 1  # coming back from unavailable is no ring
    await _press(hass, ring, "2026-12-12T14:07:00+00:00")
    assert len(phone) == 2
    await tap_action(hass, phone[1], "Open")
    assert len(opened["lock"]) == 1


async def test_intercom_open_button_asks_to_unlock_the_phone(blueprints, freezer) -> None:
    hass = blueprints
    phone, announce, logbook, _ = await _intercom(hass, freezer)
    await _press(hass)
    assert phone[0].data["data"]["actions"][0]["authenticationRequired"] is True


# --- ring stamps ------------------------------------------------------------

STAMP = "input_datetime.cuest_klingel"


def _stamps(hass):
    return async_mock_service(hass, "input_datetime", "set_datetime")


def _assert_stamped_now(calls) -> None:
    from homeassistant.util import dt as dt_util

    assert len(calls) == 1
    assert calls[0].data["entity_id"] == STAMP
    assert abs(float(calls[0].data["timestamp"]) - dt_util.utcnow().timestamp()) <= 1


async def test_doorbell_ring_sets_the_stamp(blueprints, freezer) -> None:
    hass = blueprints
    stamps = _stamps(hass)
    phone, _, _ = await _doorbell(hass, freezer, ring_stamp=STAMP)
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:00:10")
    assert len(phone) == 1
    _assert_stamped_now(stamps)


async def test_doorbell_slam_does_not_set_the_stamp(blueprints, freezer) -> None:
    hass = blueprints
    stamps = _stamps(hass)
    await _doorbell(hass, freezer, doors=[DOOR], ring_stamp=STAMP)
    hass.states.async_set(DOOR, "on")
    await at(hass, freezer, "2026-12-12 15:00:05")
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:00:25")
    assert stamps == []


async def test_doorbell_without_a_stamp_sets_none(blueprints, freezer) -> None:
    hass = blueprints
    stamps = _stamps(hass)
    phone, _, _ = await _doorbell(hass, freezer)
    await _ring(hass)
    await at(hass, freezer, "2026-12-12 15:00:10")
    assert len(phone) == 1 and stamps == []


async def test_intercom_ring_sets_the_stamp(blueprints, freezer) -> None:
    hass = blueprints
    stamps = _stamps(hass)
    phone, _, _, _ = await _intercom(hass, freezer, ring_stamp=STAMP)
    await _press(hass)
    assert len(phone) == 1
    _assert_stamped_now(stamps)


async def test_intercom_tap_and_ring_end_do_not_set_the_stamp(blueprints, freezer) -> None:
    hass = blueprints
    stamps = _stamps(hass)
    phone, _, _, opened = await _intercom(hass, freezer, ring_stamp=STAMP)
    await _press(hass)
    await _press(hass, state="off")
    await at(hass, freezer, "2026-12-12 15:01:00")
    await tap_action(hass, phone[0], "Open")
    assert len(opened["lock"]) == 1
    assert len(stamps) == 1


async def test_intercom_without_a_stamp_sets_none(blueprints, freezer) -> None:
    hass = blueprints
    stamps = _stamps(hass)
    phone, _, _, _ = await _intercom(hass, freezer)
    await _press(hass)
    assert len(phone) == 1 and stamps == []


# --- front door lock: locks by itself while everyone is away ---------------

AUTO_TEXT = ("Front door", "Nobody is home, so the front door locked itself.")
AUTO = {"auto_lock_after": {"hours": 0, "minutes": 5, "seconds": 0}}


async def _away_front(hass, freezer, **kwargs):
    phone, locked = await _front(hass, freezer, start="2026-12-12 10:00:00",
                                 persons=[ADA, BEN], **{**AUTO, **kwargs})
    await _leave(hass, ADA, BEN)
    return phone, locked


async def test_lock_auto_lock_after_the_away_message(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, locked = await _away_front(hass, freezer)
    await at(hass, freezer, "2026-12-12 10:10:00")
    assert _texts(phone) == [AWAY_TEXT]
    assert [b["title"] for b in phone[0].data["data"]["actions"]] == ["Lock"]
    await at(hass, freezer, "2026-12-12 10:14:59")
    assert locked == []
    await at(hass, freezer, "2026-12-12 10:15:01")
    assert [c.data["entity_id"] for c in locked] == [NUKI]
    assert _texts(phone)[1:] == [AUTO_TEXT]
    assert "actions" not in phone[1].data["data"]
    assert phone[1].data["data"]["tag"] == "cuest-front-door"
    assert automation_warnings(caplog) == []


async def test_lock_auto_lock_is_off_by_default(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _front(hass, freezer, start="2026-12-12 10:00:00", persons=[ADA, BEN])
    await _leave(hass, ADA, BEN)
    await at(hass, freezer, "2026-12-12 11:00:00")
    assert _texts(phone) == [AWAY_TEXT]
    assert locked == []


async def test_lock_auto_lock_skipped_when_someone_returns(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _away_front(hass, freezer)
    await at(hass, freezer, "2026-12-12 10:12:00")
    hass.states.async_set(ADA, "home")
    await at(hass, freezer, "2026-12-12 10:20:00")
    assert locked == []
    assert len(phone) == 1


async def test_lock_auto_lock_skipped_when_the_door_is_open(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _away_front(hass, freezer, contact=CONTACT)
    await at(hass, freezer, "2026-12-12 10:12:00")
    hass.states.async_set(CONTACT, "on")
    await at(hass, freezer, "2026-12-12 10:20:00")
    assert locked == []
    assert len(phone) == 1


async def test_lock_auto_lock_never_with_the_door_open_message(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _front(hass, freezer, start="2026-12-12 10:00:00", persons=[ADA, BEN],
                                 contact=CONTACT, **AUTO)
    hass.states.async_set(CONTACT, "on")
    await _leave(hass, ADA, BEN)
    await at(hass, freezer, "2026-12-12 10:10:00")
    assert _texts(phone) == [OPEN_TEXT]
    hass.states.async_set(CONTACT, "off")
    await at(hass, freezer, "2026-12-12 10:20:00")
    assert locked == []


async def test_lock_auto_lock_skipped_after_a_tap(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _away_front(hass, freezer)
    await at(hass, freezer, "2026-12-12 10:11:00")
    await tap_action(hass, phone[0], "Lock")
    assert _texts(phone)[1:] == [("Front door", "Front door locked.")]
    await at(hass, freezer, "2026-12-12 10:20:00")
    assert len(locked) == 1
    assert len(phone) == 2


@pytest.mark.parametrize("state", ["unavailable", "unknown"])
async def test_lock_auto_lock_skipped_when_unreachable(blueprints, freezer, state) -> None:
    hass = blueprints
    phone, locked = await _away_front(hass, freezer)
    await at(hass, freezer, "2026-12-12 10:12:00")
    hass.states.async_set(NUKI, state)
    await at(hass, freezer, "2026-12-12 10:20:00")
    assert locked == []
    assert len(phone) == 1


async def test_lock_auto_lock_unconfirmed_says_so(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _away_front(hass, freezer, effect=None)
    await at(hass, freezer, "2026-12-12 10:10:00")
    await at(hass, freezer, "2026-12-12 10:15:01")
    assert len(locked) == 1
    await at(hass, freezer, "2026-12-12 10:16:02")
    assert _texts(phone)[1:] == [UNCONFIRMED_TEXT]


async def test_lock_auto_lock_custom_wording(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _away_front(hass, freezer, auto_locked_message="Selbst abgesperrt.")
    await at(hass, freezer, "2026-12-12 10:10:00")
    await at(hass, freezer, "2026-12-12 10:15:01")
    assert _texts(phone)[1:] == [("Front door", "Selbst abgesperrt.")]


async def test_lock_reported_unlocked_after_leaving_still_warns(blueprints, freezer) -> None:
    """The lock says "locked" when everyone has left and only later "unlocked"
    (a slow hub). The away check must look again."""
    hass = blueprints
    phone, locked = await _away_front(hass, freezer, lock_state="locked")
    await at(hass, freezer, "2026-12-12 10:10:00")
    assert phone == []
    await at(hass, freezer, "2026-12-12 10:20:00")
    hass.states.async_set(NUKI, "unlocked")
    await settle(hass)
    await at(hass, freezer, "2026-12-12 10:21:59")
    assert phone == []
    await at(hass, freezer, "2026-12-12 10:22:01")
    assert _texts(phone) == [AWAY_TEXT]
    await at(hass, freezer, "2026-12-12 10:27:02")
    assert len(locked) == 1
    assert _texts(phone)[1:] == [AUTO_TEXT]


async def test_lock_unlocked_on_coming_home_says_nothing(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _away_front(hass, freezer, lock_state="locked")
    await at(hass, freezer, "2026-12-12 11:00:00")
    hass.states.async_set(NUKI, "unlocked")
    await settle(hass)
    await at(hass, freezer, "2026-12-12 11:01:00")
    hass.states.async_set(ADA, "home")
    await at(hass, freezer, "2026-12-12 11:30:00")
    assert phone == [] and locked == []


# --- front door lock: locks when the door falls shut -------------------------

CLOSE = {"lock_on_close": True}


async def _close_front(hass, freezer, **kwargs):
    return await _front(hass, freezer, start="2026-12-12 10:00:00", contact=CONTACT,
                        **{**CLOSE, **kwargs})


async def _door(hass, state: str) -> None:
    hass.states.async_set(CONTACT, state)
    await settle(hass)


async def test_lock_on_close_locks_when_the_door_shuts(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, locked = await _close_front(hass, freezer)
    await _door(hass, "on")
    await at(hass, freezer, "2026-12-12 10:00:20")
    await _door(hass, "off")
    await at(hass, freezer, "2026-12-12 10:00:24")
    assert locked == []
    await at(hass, freezer, "2026-12-12 10:00:26")
    assert [c.data["entity_id"] for c in locked] == [NUKI]
    await at(hass, freezer, "2026-12-12 10:02:00")
    assert phone == []
    assert automation_warnings(caplog) == []


async def test_lock_on_close_is_off_by_default(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _front(hass, freezer, start="2026-12-12 10:00:00", contact=CONTACT)
    await _door(hass, "on")
    await _door(hass, "off")
    await at(hass, freezer, "2026-12-12 10:05:00")
    assert locked == [] and phone == []


async def test_lock_on_close_door_opened_again_in_time(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _close_front(hass, freezer)
    await _door(hass, "on")
    await _door(hass, "off")
    await at(hass, freezer, "2026-12-12 10:00:03")
    await _door(hass, "on")
    await at(hass, freezer, "2026-12-12 10:01:00")
    assert locked == []


@pytest.mark.parametrize("state", ["locked", "locking", "unavailable", "unknown", "jammed"])
async def test_lock_on_close_only_from_unlocked(blueprints, freezer, state) -> None:
    hass = blueprints
    phone, locked = await _close_front(hass, freezer, lock_state=state)
    await _door(hass, "on")
    await _door(hass, "off")
    await at(hass, freezer, "2026-12-12 10:02:00")
    assert locked == []


async def test_lock_on_close_waits_for_the_latch(blueprints, freezer) -> None:
    """The lock still holds the latch ("open") when the door falls shut."""
    hass = blueprints
    phone, locked = await _close_front(hass, freezer, lock_state="open")
    await _door(hass, "on")
    await _door(hass, "off")
    await at(hass, freezer, "2026-12-12 10:00:10")
    assert locked == []
    hass.states.async_set(NUKI, "unlocked")
    await settle(hass)
    assert len(locked) == 1


async def test_lock_on_close_from_unavailable_contact_does_nothing(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _close_front(hass, freezer)
    await _door(hass, "unavailable")
    await _door(hass, "off")
    await at(hass, freezer, "2026-12-12 10:01:00")
    assert locked == []


async def test_lock_on_close_unconfirmed_says_so(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _close_front(hass, freezer, effect=None)
    await _door(hass, "on")
    await _door(hass, "off")
    await at(hass, freezer, "2026-12-12 10:00:06")
    assert len(locked) == 1
    assert phone == []
    await at(hass, freezer, "2026-12-12 10:01:07")
    assert _texts(phone) == [UNCONFIRMED_TEXT]


async def test_lock_on_close_delay_is_configurable(blueprints, freezer) -> None:
    hass = blueprints
    phone, locked = await _close_front(
        hass, freezer, lock_on_close_delay={"hours": 0, "minutes": 0, "seconds": 30})
    await _door(hass, "on")
    await _door(hass, "off")
    await at(hass, freezer, "2026-12-12 10:00:29")
    assert locked == []
    await at(hass, freezer, "2026-12-12 10:00:31")
    assert len(locked) == 1
