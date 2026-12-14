"""Every Cuest blueprint against Home Assistant's own blueprint and automation validation."""

from __future__ import annotations

import json
import re
from typing import Any

import pytest
import regex
import voluptuous as vol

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
# front_door_lock: phones only, and a door that is not locked is always worth a message.
QUIET_EXEMPT = {"smoke_alarm.yaml", "leaving_home.yaml", "front_door_lock.yaml"}
# Cuest-only blueprints: they only finish quests, have no plain-HA part and no
# cuest_sensor input (existing NFC automations must keep working).
CUEST_ONLY = {"nfc_complete_quest.yaml", "button_complete_quest.yaml"}
# F1: plain-HA steps run before the first cuest.* step. Named exceptions where
# timing forbids it; their rule is checked instead.
#   notify_first: a reminder (a notify step that is not clear_notification)
#   precedes the first cuest.add_quest step (the quest is added right after
#   the first reminder, later reminders follow it).
ORDER_RULES = {
    "laundry_done_reminder.yaml": "notify_first",
    # Same shape as laundry: repeat rounds whose stop branch clears the
    # notification and then completes the quest, so a clear (plain) follows
    # add_quest in document order. At run time the reminder still comes first.
    "airing_reminder.yaml": "notify_first",
}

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


@pytest.mark.parametrize("file", FILES)
def test_no_deprecated_device_attributes(file: str) -> None:
    # HA 2027.10 drops device_attr(..., 'config_entries') and 'primary_config_entry'
    # (as the only lookup); 'config_entry_id' replaces them.
    text = (BLUEPRINT_DIR / file).read_text()
    assert "'config_entries')" not in text
    for line in text.splitlines():
        if "'primary_config_entry'" in line:
            assert "'config_entry_id'" in line, line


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
    # Fenced examples (German wording, YAML) are user-facing copy too: scan
    # them for the no-shame words with YAML keys removed (keys like
    # `error_state:` are identifiers, not copy).
    for block in re.findall(r"```.*?```", text, flags=re.S):
        values = re.sub(r"^\s*(-\s*)?[\w.]+:", " ", block, flags=re.M)
        assert not SHAME.search(values), block
    prose = re.sub(r"```.*?```", " ", text, flags=re.S)
    prose = re.sub(r"`[^`]*`", " ", prose)
    prose = re.sub(r"\(https?://[^)]*\)", " ", prose)
    _kind(prose)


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


# I2: the one phone filter every blueprint uses. Only phones with a loaded
# Companion app entry are notified: an old or removed phone has no notify
# service, and ServiceNotFound is not caught by continue_on_error.
PHONES_TEMPLATE = """
{% set ns = namespace(ok=[]) %}
{% for d in notify_devices %}
  {% set e = device_attr(d, 'config_entry_id') or device_attr(d, 'primary_config_entry') %}
  {% if e and d not in ns.ok and config_entry_attr(e, 'domain') == 'mobile_app'
     and config_entry_attr(e, 'state').value | default(config_entry_attr(e, 'state')) == 'loaded' %}
    {% set ns.ok = ns.ok + [d] %}
  {% endif %}
{% endfor %}
{{ ns.ok }}
"""


@pytest.mark.parametrize("state", ["enum", "text"])
async def test_phone_filter_reads_entry_state_as_enum_or_text(hass, state: str) -> None:
    # HA 2026.12 hands config_entry_attr(e, 'state') to templates as plain text,
    # older versions as a ConfigEntryState: the filter must accept both.
    from homeassistant.config_entries import ConfigEntryState
    from homeassistant.helpers.template import Template

    value = ConfigEntryState.LOADED if state == "enum" else "loaded"
    check = "{{ s.value | default(s) == 'loaded' }}"
    assert Template(check, hass).async_render({"s": value}) is True
    assert Template(check, hass).async_render({"s": "not_loaded"}) is False


def _norm(text: Any) -> str:
    return " ".join(str(text).split())


def phone_loop_problems(auto: dict) -> list[str]:
    """Phone notifications that do not loop over the shared `phones` filter."""
    problems: list[str] = []
    found = False

    def walk(node: Any, in_phones: bool) -> None:
        nonlocal found
        if isinstance(node, dict):
            if str(node.get("action", "")).startswith("notify.mobile_app"):
                found = True
                if not in_phones:
                    problems.append(f"{node['action']} is not inside a phones loop")
            loop = node.get("repeat")
            if isinstance(loop, dict) and "for_each" in loop:
                walk(loop.get("sequence", []), loop["for_each"] == "{{ phones }}")
                return
            for value in node.values():
                walk(value, in_phones)
        elif isinstance(node, list):
            for item in node:
                walk(item, in_phones)

    walk({k: v for k, v in auto.items() if k != "variables"}, False)
    if found and _norm(auto.get("variables", {}).get("phones")) != _norm(PHONES_TEMPLATE):
        problems.append("variables.phones is not the shared phone filter")
    return problems


@pytest.mark.parametrize("file", FILES)
def test_phone_loops_skip_removed_phones(file: str) -> None:
    assert phone_loop_problems(_automation(_load(file))) == []


def test_phone_loop_check_catches_mistakes() -> None:
    phone = {"action": "notify.mobile_app_{{ x }}", "data": {"message": "m"}}
    good = {"variables": {"phones": PHONES_TEMPLATE},
            "actions": [{"repeat": {"for_each": "{{ phones }}", "sequence": [phone]}}]}
    assert phone_loop_problems(good) == []
    raw = {"variables": {"phones": PHONES_TEMPLATE},
           "actions": [{"repeat": {"for_each": "{{ notify_devices }}", "sequence": [phone]}}]}
    assert len(phone_loop_problems(raw)) == 1
    other = {"variables": {"phones": "{{ notify_devices }}"},
             "actions": [{"repeat": {"for_each": "{{ phones }}", "sequence": [phone]}}]}
    assert len(phone_loop_problems(other)) == 1
    nested = {"variables": {"phones": PHONES_TEMPLATE},
              "actions": [{"repeat": {"for_each": "{{ phones }}", "sequence": [
                  {"repeat": {"for_each": "{{ items }}", "sequence": [phone]}}]}}]}
    assert len(phone_loop_problems(nested)) == 1


class Step:
    """One leaf step of a run, with the conditions it sits under."""

    def __init__(self, step: dict, guards: list) -> None:
        self.step = step
        self.guards = guards
        self.action = str(step.get("action", ""))
        self.cuest = self.action.startswith("cuest.")
        self.plain = bool(self.action) and not self.cuest
        data = step.get("data")
        self.reminder = self.action.startswith("notify.") and not (
            isinstance(data, dict) and data.get("message") == "clear_notification"
        )

    def gated(self) -> bool:
        text = json.dumps(self.guards, default=lambda o: getattr(o, "name", str(o)))
        return "use_cuest" in text or "cuest_sensor" in text


def _steps(seq: Any, guards: list) -> list[Step]:
    """Leaf steps in document order, walking if/choose/repeat/parallel/sequence."""
    out: list[Step] = []
    guards = list(guards)
    for a in seq if isinstance(seq, list) else [seq]:
        if not isinstance(a, dict):
            continue
        if "condition" in a and "action" not in a:
            guards.append(a)  # a condition step guards the rest of its sequence
        elif "if" in a:
            out += _steps(a.get("then", []), guards + [a["if"]])
            out += _steps(a.get("else", []), guards + [{"not": a["if"]}])
        elif "choose" in a:
            for option in a["choose"]:
                out += _steps(option.get("sequence", []), guards + [option.get("conditions")])
            out += _steps(a.get("default", []), guards)
        elif "repeat" in a:
            loop = a["repeat"]
            out += _steps(loop.get("sequence", []), guards + [loop.get("while", [])])
        elif "parallel" in a:
            for branch in a["parallel"]:
                if isinstance(branch, dict) and "sequence" in branch:
                    branch = branch["sequence"]
                out += _steps(branch, guards)
        elif "sequence" in a:
            out += _steps(a["sequence"], guards)
        else:
            out.append(Step(a, guards))
    return out


def run_steps(data: dict) -> list[Step]:
    conditions = data.get("conditions", [])
    return _steps(data.get("actions", []), [conditions] if conditions else [])


def order_problems(steps: list[Step], rule: str = "cuest_last") -> list[str]:
    first = next((i for i, s in enumerate(steps) if s.cuest), None)
    if first is None:
        return []
    if rule == "notify_first":
        add = next((i for i, s in enumerate(steps) if s.action == "cuest.add_quest"), None)
        if add is not None and not any(s.reminder for s in steps[:add]):
            return ["no reminder before cuest.add_quest"]
        return []
    return [f"{s.action} runs after {steps[first].action}" for s in steps[first:] if s.plain]


def gate_problems(steps: list[Step]) -> list[str]:
    return [f"{s.action} is not gated on the Cuest sensor" for s in steps if s.cuest and not s.gated()]


@pytest.mark.parametrize("file", FILES)
def test_cuest_steps_are_gated_and_last(file: str) -> None:
    data = _load(file)
    inputs = _inputs(data)
    steps = run_steps(data)
    if file in CUEST_ONLY:
        assert "cuest_sensor" not in inputs
        assert steps and all(not s.plain for s in steps)
        return
    if not any(s.cuest for s in steps):
        return
    assert "cuest_sensor" in inputs, "Cuest steps need the optional Cuest sensor input"
    assert gate_problems(steps) == []
    assert order_problems(steps, ORDER_RULES.get(file, "cuest_last")) == []


GATE = {"condition": "template", "value_template": "{{ use_cuest }}"}
NOTE = {"action": "persistent_notification.create", "data": {"message": "m"}}
NOTIFY = {"action": "notify.mobile_app_x", "data": {"message": "m"}}
ADD = {"action": "cuest.add_quest", "continue_on_error": True, "data": {"title": "t"}}
CLEAR = {"action": "notify.mobile_app_x", "data": {"message": "clear_notification"}}
COMPLETE = {"action": "cuest.complete_quest", "continue_on_error": True, "data": {"dedupe_key": "k"}}


@pytest.mark.parametrize("actions,rule,order,gate", [
    ([NOTIFY, {"if": [GATE], "then": [ADD]}], "cuest_last", 0, 0),
    ([NOTIFY, {"if": [GATE], "then": [ADD]}, NOTE], "cuest_last", 1, 0),
    ([NOTIFY, ADD], "cuest_last", 0, 1),
    ([NOTIFY, GATE, ADD], "cuest_last", 0, 0),
    ([{"choose": [{"conditions": [GATE], "sequence": [ADD]}]}, {"parallel": [NOTE]}],
     "cuest_last", 1, 0),
    ([{"repeat": {"count": 2, "sequence": [{"if": [GATE], "then": [ADD]}, NOTIFY]}}],
     "cuest_last", 1, 0),
    ([{"parallel": [{"sequence": [ADD]}, NOTIFY]}], "cuest_last", 1, 1),
    ([NOTIFY, {"if": [GATE], "then": [ADD]}, NOTIFY], "notify_first", 0, 0),
    ([{"if": [GATE], "then": [ADD]}, NOTIFY], "notify_first", 1, 0),
    # Clearing a notification is not a reminder.
    ([CLEAR, {"if": [GATE], "then": [COMPLETE]}, {"if": [GATE], "then": [ADD]}, NOTIFY],
     "notify_first", 1, 0),
    ([CLEAR, {"if": [GATE], "then": [COMPLETE]}, NOTIFY, {"if": [GATE], "then": [ADD]}],
     "notify_first", 0, 0),
])
def test_order_and_gate_checks_catch_mistakes(actions, rule, order, gate) -> None:
    steps = run_steps({"actions": actions})
    assert len(order_problems(steps, rule)) == order
    assert len(gate_problems(steps)) == gate


# I1: the one Cuest gate. `stats_day` is missing on a bridge older than Plan 6
# (no cuest.add_quest yet) and None with an older server (which would drop the
# quest keys), so Cuest steps are skipped there and only the plain part runs.
CUEST_GATE = (
    "cuest_sensor != '' and has_value(cuest_sensor)"
    " and state_attr(cuest_sensor, 'stats_day') is not none"
)


def cuest_gate_problems(data: dict, text: str) -> list[str]:
    """Blueprints with a Cuest sensor input that do not use exactly the shared gate."""
    if "cuest_sensor" not in _inputs(data):
        return []
    problems: list[str] = []
    gates = [_norm(m) for m in re.findall(r"cuest_sensor != ''[^}]*", text) if "has_value" in m]
    if not gates or any(g != CUEST_GATE for g in gates):
        problems.append(f"gate is not the shared Cuest gate: {gates}")
    auto = _automation(data)
    if any(s.cuest for s in run_steps(auto)):
        use = _norm(auto.get("variables", {}).get("use_cuest"))
        if use != "{{ " + CUEST_GATE + " }}":
            problems.append(f"use_cuest is not the shared Cuest gate: {use}")
    return problems


@pytest.mark.parametrize("file", FILES)
def test_cuest_gate_is_shared(file: str) -> None:
    assert cuest_gate_problems(_load(file), (BLUEPRINT_DIR / file).read_text()) == []


def test_cuest_gate_check_catches_mistakes() -> None:
    inputs = {"cuest_sensor": {"name": "n", "description": "d", "selector": {"entity": {}},
                               "default": ""}}
    gated = {"if": [{"condition": "template", "value_template": "{{ use_cuest }}"}], "then": [ADD]}

    def bp(use: str) -> tuple[dict, str]:
        data = {"blueprint": {"input": inputs}, "variables": {"use_cuest": use}, "actions": [gated]}
        return data, json.dumps(data)

    assert cuest_gate_problems(*bp("{{ " + CUEST_GATE + " }}")) == []
    old = "{{ cuest_sensor != '' and has_value(cuest_sensor) }}"
    assert len(cuest_gate_problems(*bp(old))) == 2
    no_cuest = {"blueprint": {"input": {}}, "actions": []}
    assert cuest_gate_problems(no_cuest, json.dumps(no_cuest)) == []


def test_automation_conditions_gate_cuest_steps() -> None:
    steps = run_steps({"conditions": [{"condition": "template",
                                       "value_template": "{{ cuest_sensor != '' }}"}],
                       "actions": [ADD]})
    assert gate_problems(steps) == []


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


# The plan's Blueprints table, completion blueprints last (F21).
TABLE_ORDER = [
    "waste_pickup_reminder.yaml",
    "laundry_done_reminder.yaml",
    "window_open_pause_heating.yaml",
    "room_climate.yaml",
    "heating_away.yaml",
    "airing_reminder.yaml",
    "vacuum_when_away.yaml",
    "vacuum_care.yaml",
    "leaving_home.yaml",
    "evening_wind_down.yaml",
    "smoke_alarm.yaml",
    "doorbell_vibration.yaml",
    "intercom_ring.yaml",
    "front_door_lock.yaml",
    "device_care_digest.yaml",
    "daily_quest_nudge.yaml",
    "weekly_recap.yaml",
    "nfc_complete_quest.yaml",
    "button_complete_quest.yaml",
]


def test_all_blueprints_are_there() -> None:
    assert len(blueprint_files()) == 19
    assert sorted(TABLE_ORDER) == blueprint_files()


def test_docs_follow_table_order_with_completion_last() -> None:
    text = DOCS.read_text()
    # Each section's heading comes right before its badge.
    positions = [text.index(f"]({badge_url(f)})") for f in TABLE_ORDER]
    assert positions == sorted(positions)
    headings = [m.start() for m in re.finditer(r"^## ", text, flags=re.M)]
    sections = [max(h for h in headings if h < p) for p in positions]
    assert len(set(sections)) == len(TABLE_ORDER), "one section per blueprint"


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
    # The bridge's real schema fills in its defaults.
    assert [c.data for c in calls["add_quest"]] == [
        {"title": "Hang up the laundry", "minutes": 5, "xp": 20, "energy": "low"}
    ]
    assert [c.data for c in calls["complete_quest"]] == [{"dedupe_key": "k"}]
    set_cuest_state(hass, quest_keys=["k"], done_today=2)
    attrs = hass.states.get(CUEST_SENSOR).attributes
    assert attrs["quest_keys"] == ["k"] and attrs["done_today"] == 2 and attrs["xp_week"] == 0


async def test_mock_cuest_uses_the_real_bridge_schemas(blueprints) -> None:
    hass = blueprints
    calls = mock_cuest(hass)
    response = await hass.services.async_call(
        "cuest", "add_quest", {"title": "  " + "x" * 500},
        blocking=True, return_response=True,
    )
    assert response["title"] == "x" * 120
    assert calls["add_quest"][0].data["title"] == "x" * 120
    for bad in ({"person": "light.kitchen"}, {"dedupe_key": "k", "bogus": 1}):
        with pytest.raises(vol.Invalid):
            await hass.services.async_call("cuest", "complete_quest", bad, blocking=True)
    with pytest.raises(vol.Invalid):
        await hass.services.async_call("cuest", "add_quest", {"title": "A", "xp": 500}, blocking=True)
    # "" means unset, as blueprints send it.
    await hass.services.async_call(
        "cuest", "start_quest", {"dedupe_key": "k", "person": ""}, blocking=True
    )
    assert len(calls["complete_quest"]) == 0 and len(calls["start_quest"]) == 1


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
