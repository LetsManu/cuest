"""NFC tag and button blueprints that complete a Cuest quest."""

from __future__ import annotations

import logging

import pytest

from homeassistant.exceptions import HomeAssistantError
from homeassistant.setup import async_setup_component

from blueprint_harness import add_automation, mock_cuest

NFC = "nfc_complete_quest.yaml"
BUTTON = "button_complete_quest.yaml"


async def _scan(hass, tag: str = "dishwasher-tag") -> None:
    hass.bus.async_fire("tag_scanned", {"tag_id": tag, "device_id": "phone"})
    await hass.async_block_till_done()


async def _button(hass) -> str:
    assert await async_setup_component(hass, "input_button", {"input_button": {"bins_out": {}}})
    await hass.async_block_till_done()
    return "input_button.bins_out"


async def _press(hass, entity_id: str = "input_button.bins_out") -> None:
    await hass.services.async_call("input_button", "press", {"entity_id": entity_id}, blocking=True)
    await hass.async_block_till_done()


def _data(calls) -> list[dict]:
    return [dict(c.data) for c in calls["complete_quest"]]


async def test_nfc_title_only_keeps_old_behaviour(blueprints) -> None:
    hass = blueprints
    calls = mock_cuest(hass)
    await add_automation(hass, NFC, {"tag": "dishwasher-tag", "quest_title": "Empty the dishwasher"})
    await _scan(hass, "other-tag")
    assert _data(calls) == []
    await _scan(hass)
    assert _data(calls) == [{"template_title": "Empty the dishwasher"}]


async def test_nfc_title_with_quotes_and_umlauts(blueprints) -> None:
    hass = blueprints
    calls = mock_cuest(hass)
    await add_automation(hass, NFC, {"tag": "dishwasher-tag", "quest_title": "Ada's Wäsche \"neu\" "})
    await _scan(hass)
    assert _data(calls) == [{"template_title": "Ada's Wäsche \"neu\""}]


async def test_nfc_key_wins_over_title(blueprints) -> None:
    hass = blueprints
    calls = mock_cuest(hass)
    await add_automation(
        hass, NFC,
        {"tag": "dishwasher-tag", "quest_title": "Carry out the bins", "quest_key": " waste:* "},
    )
    await _scan(hass)
    assert _data(calls) == [{"dedupe_key": "waste:*"}]


async def test_nfc_credits_person(blueprints) -> None:
    hass = blueprints
    calls = mock_cuest(hass)
    await add_automation(
        hass, NFC, {"tag": "dishwasher-tag", "quest_key": "waste:*", "credit_person": "person.you"}
    )
    await _scan(hass)
    assert _data(calls) == [{"dedupe_key": "waste:*", "person": "person.you"}]


async def test_nfc_without_title_or_key_does_nothing(blueprints) -> None:
    hass = blueprints
    calls = mock_cuest(hass)
    await add_automation(hass, NFC, {"tag": "dishwasher-tag", "quest_title": "  "})
    await _scan(hass)
    assert _data(calls) == []


async def test_button_press_completes(blueprints) -> None:
    hass = blueprints
    calls = mock_cuest(hass)
    button = await _button(hass)
    await add_automation(hass, BUTTON, {"button": button, "quest_title": "Carry out the bins"})
    await _press(hass)
    assert _data(calls) == [{"template_title": "Carry out the bins"}]
    await _press(hass)
    assert len(_data(calls)) == 2


async def test_button_key_and_person(blueprints) -> None:
    hass = blueprints
    calls = mock_cuest(hass)
    button = await _button(hass)
    await add_automation(
        hass, BUTTON,
        {"button": button, "quest_key": "waste:*", "credit_person": "person.you"},
    )
    await _press(hass)
    assert _data(calls) == [{"dedupe_key": "waste:*", "person": "person.you"}]


async def test_button_ignores_coming_back_from_unavailable(blueprints) -> None:
    hass = blueprints
    calls = mock_cuest(hass)
    await add_automation(hass, BUTTON, {"button": "button.bins_out", "quest_key": "waste:*"})
    hass.states.async_set("button.bins_out", "2026-12-08T10:00:00+00:00")
    await hass.async_block_till_done()
    assert _data(calls) == []  # first appearance (restart) is not a press
    hass.states.async_set("button.bins_out", "unavailable")
    await hass.async_block_till_done()
    hass.states.async_set("button.bins_out", "2026-12-08T10:00:00+00:00")
    await hass.async_block_till_done()
    assert _data(calls) == []
    hass.states.async_set("button.bins_out", "2026-12-08T11:00:00+00:00")
    await hass.async_block_till_done()
    assert _data(calls) == [{"dedupe_key": "waste:*"}]
    # Attribute-only changes are not presses either.
    hass.states.async_set("button.bins_out", "2026-12-08T11:00:00+00:00", {"friendly_name": "Bins"})
    await hass.async_block_till_done()
    assert len(_data(calls)) == 1


async def test_button_event_entity(blueprints) -> None:
    hass = blueprints
    calls = mock_cuest(hass)
    hass.states.async_set("event.hallway_switch", "2026-12-08T10:00:00.000+00:00",
                          {"event_type": "press"})
    await add_automation(hass, BUTTON, {"button": "event.hallway_switch", "quest_title": "Air"})
    hass.states.async_set("event.hallway_switch", "2026-12-08T10:05:00.000+00:00",
                          {"event_type": "press"})
    await hass.async_block_till_done()
    assert _data(calls) == [{"template_title": "Air"}]


async def test_button_cuest_down_is_logged_not_raised(blueprints, caplog) -> None:
    hass = blueprints
    calls = mock_cuest(hass, raise_exception=HomeAssistantError("Cuest is not reachable"))
    button = await _button(hass)
    entity_id = await add_automation(hass, BUTTON, {"button": button, "quest_key": "waste:*"})
    with caplog.at_level(logging.ERROR):
        await _press(hass)
    assert len(calls["complete_quest"]) == 1
    assert "Cuest is not reachable" in caplog.text
    assert hass.states.get(entity_id).state == "on"
    await _press(hass)
    assert len(calls["complete_quest"]) == 2


@pytest.mark.parametrize("file,inputs", [
    (NFC, {"tag": "dishwasher-tag", "quest_title": "Empty the dishwasher"}),
    (BUTTON, {"button": "input_button.bins_out", "quest_title": "Empty the dishwasher"}),
])
async def test_without_cuest_installed_stays_on(blueprints, caplog, file, inputs) -> None:
    hass = blueprints
    if file == BUTTON:
        await _button(hass)
    entity_id = await add_automation(hass, file, inputs)
    if file == NFC:
        await _scan(hass)
    else:
        await _press(hass)
    assert "service_not_found" in caplog.text
    assert hass.states.get(entity_id).state == "on"
