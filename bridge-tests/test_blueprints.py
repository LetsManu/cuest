"""Every Cuest blueprint against Home Assistant's own blueprint and automation validation."""

from __future__ import annotations

import re
from typing import Any

import pytest
import regex

from homeassistant.components.automation.config import (
    AUTOMATION_BLUEPRINT_SCHEMA,
    async_validate_config_item,
)
from homeassistant.components.blueprint.models import Blueprint
from homeassistant.helpers import selector as ha_selector
from homeassistant.util.yaml import Input, load_yaml_dict

from blueprint_harness import (
    BLUEPRINT_DIR,
    CUEST_SENSOR,
    DOCS,
    EXAMPLES,
    MIN_VERSION,
    NOTIFY_ACTION_EVENT,
    add_automation,
    at,
    badge_url,
    blueprint_files,
    ha_started,
    import_url,
    mock_calendar,
    mock_cuest,
    mock_phone,
    set_cuest_state,
    tap_action,
    walk_copy,
)

SHAME = re.compile(r"\b(overdue|late|failed|missed|penalty|broken|dead|offline|error|fault)\b", re.I)
EMOJI = regex.compile(r"\p{Extended_Pictographic}")
ENTITY_ID = re.compile(r"^[a-z0-9_]+\.[a-z0-9_]+$")
# Notify without quiet hours: alarms must always sound; leaving home tells you as you leave.
QUIET_EXEMPT = {"smoke_alarm.yaml", "leaving_home.yaml"}

FILES = blueprint_files()


def _load(file: str) -> dict:
    return load_yaml_dict(BLUEPRINT_DIR / file)


def _inputs(data: dict) -> dict[str, dict]:
    """Flattened inputs (sections opened up)."""
    out: dict[str, dict] = {}
    for key, spec in data["blueprint"]["input"].items():
        if isinstance(spec, dict) and "input" in spec:
            out.update(spec["input"])
        else:
            out[key] = spec
    return out


def _automation(data: dict) -> dict:
    return {k: v for k, v in data.items() if k != "blueprint"}


def _dicts(node: Any):
    if isinstance(node, dict):
        yield node
        for value in node.values():
            yield from _dicts(value)
    elif isinstance(node, list):
        for item in node:
            yield from _dicts(item)


def _is_literal(value: Any) -> bool:
    if isinstance(value, Input) or value is None:
        return False
    if isinstance(value, str):
        return "{{" not in value
    if isinstance(value, list):
        return any(_is_literal(v) for v in value)
    if isinstance(value, dict):
        return any(_is_literal(v) for v in value.values())
    return False


def test_blueprint_files_exist() -> None:
    assert {"nfc_complete_quest.yaml", "button_complete_quest.yaml"} <= set(FILES)


@pytest.mark.parametrize("file", FILES)
def test_schema(file: str) -> None:
    data = _load(file)
    bp = Blueprint(data, expected_domain="automation", schema=AUTOMATION_BLUEPRINT_SCHEMA)
    assert bp.validate() is None
    meta = bp.metadata
    assert meta["name"].startswith("Cuest - ")
    assert meta["source_url"] == import_url(file)
    assert meta["homeassistant"]["min_version"] == MIN_VERSION
    for key, spec in _inputs(data).items():
        assert {"name", "description", "selector"} <= set(spec), key
    # New-style keys only.
    auto = _automation(data)
    assert {"triggers", "actions"} <= set(auto)
    assert not {"trigger", "action", "condition"} & set(auto)
    for d in _dicts(auto):
        assert "platform" not in d and "service" not in d, d


@pytest.mark.parametrize("file", FILES)
def test_no_literal_entity_ids(file: str) -> None:
    data = _load(file)
    for d in _dicts(_automation(data)):
        for key in ("entity_id", "entity", "device_id", "target"):
            if key in d:
                assert not _is_literal(d[key]), (key, d[key])
    for key, spec in _inputs(data).items():
        default = spec.get("default")
        for value in default if isinstance(default, list) else [default]:
            assert not (isinstance(value, str) and ENTITY_ID.match(value)), (key, value)


def _kind(text: str) -> None:
    assert not SHAME.search(text), text
    assert not EMOJI.search(text), text


@pytest.mark.parametrize("file", FILES)
def test_copy_is_kind(file: str) -> None:
    texts = walk_copy(_load(file))
    assert texts
    for text in texts:
        _kind(text)


def test_walk_copy_reads_text_input_defaults() -> None:
    data = {
        "blueprint": {"name": "Cuest - x", "input": {"wording": {"name": "Wording", "input": {
            "msg": {"name": "Message", "description": "d", "selector": {"text": {}},
                    "default": "You missed it"},
            "when": {"name": "When", "description": "d", "selector": {"time": {}},
                     "default": "22:00:00"},
        }}}},
        "actions": [{"action": "notify.x", "data": {"title": "Hi", "message": "{{ msg }}"}}],
    }
    assert set(walk_copy(data)) == {
        "Cuest - x", "Wording", "Message", "When", "d", "You missed it", "Hi", "{{ msg }}",
    }


def test_docs_are_kind() -> None:
    text = DOCS.read_text()
    text = re.sub(r"```.*?```", " ", text, flags=re.S)
    text = re.sub(r"`[^`]*`", " ", text)
    text = re.sub(r"\(https?://[^)]*\)", " ", text)
    _kind(text)


@pytest.mark.parametrize("file", FILES)
def test_cuest_actions_are_guarded(file: str) -> None:
    data = _load(file)
    inputs = _inputs(data)
    for d in _dicts(_automation(data)):
        if str(d.get("action", "")).startswith("cuest."):
            assert d.get("continue_on_error") is True, d
    if "cuest.add_quest" in (BLUEPRINT_DIR / file).read_text():
        assert "cuest_sensor" in inputs
    if "notify_devices" in inputs and file not in QUIET_EXEMPT:
        assert {"quiet_start", "quiet_end"} <= set(inputs)


def test_every_blueprint_has_examples() -> None:
    assert set(EXAMPLES) == set(FILES)


@pytest.mark.parametrize("variant", ["minimal", "full"])
@pytest.mark.parametrize("file", FILES)
async def test_examples_validate(blueprints, file: str, variant: str) -> None:
    hass = blueprints
    inputs = EXAMPLES[file][variant]
    specs = _inputs(_load(file))
    if variant == "minimal":
        assert set(inputs) == {k for k, s in specs.items() if "default" not in s}
    else:
        assert set(inputs) == set(specs)
    for key, value in inputs.items():
        ha_selector.selector(specs[key]["selector"])(value)
    config = await async_validate_config_item(
        hass, "x", {"use_blueprint": {"path": f"cuest/{file}", "input": inputs}}
    )
    assert config.validation_status == "ok", config.validation_error


@pytest.mark.parametrize("file", FILES)
def test_docs_list_every_blueprint(file: str) -> None:
    text = DOCS.read_text()
    assert import_url(file) in text
    assert badge_url(file) in text


def test_docs_follow_table_order_with_completion_last() -> None:
    text = DOCS.read_text()
    positions = [text.index(f"]({badge_url(f)})") for f in FILES]
    completion = [text.index(f"]({badge_url(f)})") for f in
                  ("nfc_complete_quest.yaml", "button_complete_quest.yaml")]
    assert completion == sorted(completion)
    assert max(positions) == completion[-1]


# --- the harness itself -----------------------------------------------------


async def test_mock_cuest_records_and_answers(blueprints) -> None:
    hass = blueprints
    calls = mock_cuest(hass, created=False)
    state = hass.states.get(CUEST_SENSOR)
    assert state.state == "0"
    assert state.attributes["quest_keys"] == [] and state.attributes["quest_of_day"] is None
    response = await hass.services.async_call(
        "cuest", "add_quest", {"title": "Hang up the laundry"},
        blocking=True, return_response=True,
    )
    assert response == {"quest_id": "q1", "title": "Hang up the laundry", "created": False}
    await hass.services.async_call("cuest", "complete_quest", {"dedupe_key": "k"}, blocking=True)
    assert [c.data for c in calls["add_quest"]] == [{"title": "Hang up the laundry"}]
    assert [c.data for c in calls["complete_quest"]] == [{"dedupe_key": "k"}]
    set_cuest_state(hass, quest_keys=["k"], done_today=2)
    attrs = hass.states.get(CUEST_SENSOR).attributes
    assert attrs["quest_keys"] == ["k"] and attrs["done_today"] == 2 and attrs["xp_week"] == 0


async def test_mock_cuest_can_be_down_or_old(blueprints) -> None:
    from homeassistant.exceptions import HomeAssistantError, ServiceNotFound

    hass = blueprints
    calls = mock_cuest(hass, raise_exception=HomeAssistantError("not connected"))
    with pytest.raises(HomeAssistantError):
        await hass.services.async_call("cuest", "complete_quest", {}, blocking=True)
    assert len(calls["complete_quest"]) == 1
    hass.services.async_remove("cuest", "add_quest")
    calls = mock_cuest(hass, unregistered=("add_quest",))
    with pytest.raises(ServiceNotFound):
        await hass.services.async_call("cuest", "add_quest", {"title": "x"}, blocking=True)


async def test_mock_phone_and_done_button(blueprints) -> None:
    hass = blueprints
    device_id, calls = mock_phone(hass, "Your iPhone")
    assert device_id
    taps = []
    hass.bus.async_listen(NOTIFY_ACTION_EVENT, lambda e: taps.append(e.data))
    await hass.services.async_call(
        "notify", "mobile_app_your_iphone",
        {"message": "m", "data": {"actions": [{"action": "CUEST_DONE_1", "title": "Done"}]}},
        blocking=True,
    )
    assert await tap_action(hass, calls[0]) == "CUEST_DONE_1"
    assert taps == [{"action": "CUEST_DONE_1"}]


async def test_mock_calendar_uses_the_real_service(blueprints) -> None:
    hass = blueprints
    events = [
        {"summary": "Biotonne", "start": "2026-12-09", "end": "2026-12-10"},
        {"summary": "Termin", "start": "2026-12-09 10:00", "end": "2026-12-09 11:00"},
        {"summary": "Next week", "start": "2026-12-16", "end": "2026-12-17"},
    ]
    assert await mock_calendar(hass, "calendar.muell", events) == "calendar.muell"
    await mock_calendar(hass, "calendar.other", [])
    result = await hass.services.async_call(
        "calendar", "get_events",
        {"start_date_time": "2026-12-09 00:00:00", "duration": {"days": 1}},
        target={"entity_id": ["calendar.muell", "calendar.other"]},
        blocking=True, return_response=True,
    )
    assert result == {
        "calendar.muell": {"events": [
            {"start": "2026-12-09", "end": "2026-12-10", "summary": "Biotonne"},
            {"start": "2026-12-09T10:00:00+01:00", "end": "2026-12-09T11:00:00+01:00",
             "summary": "Termin"},
        ]},
        "calendar.other": {"events": []},
    }


async def test_at_moves_local_time(blueprints, freezer) -> None:
    from homeassistant.util import dt as dt_util

    hass = blueprints
    await at(hass, freezer, "2026-12-08 18:00")
    assert dt_util.now().isoformat() == "2026-12-08T18:00:00+01:00"


async def test_starting_option_fires_start_triggers(blueprints, tmp_path) -> None:
    hass = blueprints
    (tmp_path / "blueprints/automation/cuest/_probe.yaml").write_text(
        "blueprint:\n  name: probe\n  domain: automation\n  input: {}\n"
        "triggers:\n  - trigger: homeassistant\n    event: start\n"
        "actions:\n  - event: probe_ran\n"
    )
    ran = []
    hass.bus.async_listen("probe_ran", lambda e: ran.append(e))
    await add_automation(hass, "_probe.yaml", {}, alias="probe", starting=True)
    assert ran == []
    await ha_started(hass)
    assert len(ran) == 1
    # A reload while running is not a start.
    await add_automation(hass, "_probe.yaml", {}, alias="probe 2")
    assert len(ran) == 1
