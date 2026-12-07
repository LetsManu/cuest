"""Waste pickup reminder blueprint: calendar → evening reminder (+ Cuest quest) and morning check."""

from __future__ import annotations

import datetime as dt

import pytest

import voluptuous as vol

from homeassistant.exceptions import HomeAssistantError
from homeassistant.util import dt as dt_util

from pytest_homeassistant_custom_component.common import async_mock_service

from blueprint_harness import (
    CUEST_SENSOR,
    TZ,
    add_automation,
    at,
    automation_warnings,
    mock_calendar,
    mock_cuest,
    mock_phone,
    record_service_calls,
    set_cuest_state,
)

WASTE = "waste_pickup_reminder.yaml"
CAL = "calendar.muell"
KEY = "waste:calendar.muell:2026-12-09"
BIO_PAPER = [
    {"summary": "Biotonne", "start": "2026-12-09", "end": "2026-12-10"},
    {"summary": "Papiertonne ", "start": "2026-12-09", "end": "2026-12-10"},
]


def _local(text: str) -> dt.datetime:
    return dt_util.parse_datetime(text).replace(tzinfo=dt_util.get_time_zone(TZ))


def _sent(phone) -> list[tuple[str, str]]:
    return [(c.data.get("title"), c.data["message"]) for c in phone]


async def _setup(hass, freezer, events, *, cuest=True, cuest_kwargs=None, alias="t", **inputs):
    """Phone, Cuest mock and calendar at 2026-12-08 12:00; returns (phone calls, cuest calls)."""
    await at(hass, freezer, "2026-12-08 12:00")
    device, phone = mock_phone(hass)
    calls = mock_cuest(hass, **(cuest_kwargs or {}))
    await mock_calendar(hass, inputs.get("calendar", CAL), events)
    config = {"calendar": CAL, "notify_devices": [device]}
    if cuest:
        config["cuest_sensor"] = CUEST_SENSOR
    config.update(inputs)
    await add_automation(hass, WASTE, config, alias=alias)
    return phone, calls


async def test_waste_evening_names_bins(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, BIO_PAPER)
    order = record_service_calls(hass)
    await at(hass, freezer, "2026-12-08 17:59")
    assert phone == [] and calls["add_quest"] == []
    await at(hass, freezer, "2026-12-08 18:00")
    assert order == ["calendar.get_events", "notify.mobile_app_test_phone", "cuest.add_quest"]
    assert _sent(phone) == [(
        "Bins tomorrow",
        "Tomorrow: Biotonne and Papiertonne. Tonight is a good time to put them out.",
    )]
    assert phone[0].data["data"]["tag"] == "cuest-waste-muell"
    assert [c.data for c in calls["add_quest"]] == [{
        "title": "Carry out Biotonne and Papiertonne",
        "minutes": 5,
        "xp": 15,
        "energy": "low",
        "dedupe_key": KEY,
        "expires": _local("2026-12-12 00:00"),
    }]


async def test_waste_german_wording(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(
        hass, freezer, BIO_PAPER,
        and_word="und",
        evening_title="Mülltonnen morgen",
        evening_message="Morgen: {types}.",
        quest_title="{types} rausstellen",
    )
    await at(hass, freezer, "2026-12-08 18:00")
    assert _sent(phone) == [("Mülltonnen morgen", "Morgen: Biotonne und Papiertonne.")]
    assert calls["add_quest"][0].data["title"] == "Biotonne und Papiertonne rausstellen"


async def test_waste_blueprint_clamps_the_quest_title(blueprints, freezer) -> None:
    """F1: the blueprint itself trims, cuts to 120 and falls back when blank.

    The bridge clamps too, so add_quest is replaced by a strict stand-in that
    refuses anything the blueprint should have clamped.
    """
    hass = blueprints
    await _setup(hass, freezer, BIO_PAPER[:1], quest_title="   ")
    hass.services.async_remove("cuest", "add_quest")
    strict = async_mock_service(hass, "cuest", "add_quest", schema=vol.Schema(
        {vol.Required("title"): vol.All(str, vol.Length(min=1, max=120),
                                        lambda t: t if t == t.strip() else vol.Invalid("untrimmed"))},
        extra=vol.ALLOW_EXTRA,
    ))
    await add_automation(hass, WASTE, {
        "calendar": CAL, "cuest_sensor": CUEST_SENSOR, "quest_title": "x" * 119 + " {types}",
    }, alias="long")
    await at(hass, freezer, "2026-12-08 18:00")
    assert sorted(c.data["title"] for c in strict) == ["Carry out Biotonne", "x" * 119]


async def test_waste_bin_names_are_unique_ignoring_case(blueprints, freezer) -> None:
    hass = blueprints
    events = [
        {"summary": "Biotonne", "start": "2026-12-09", "end": "2026-12-10"},
        {"summary": " biotonne ", "start": "2026-12-09", "end": "2026-12-10"},
        {"summary": "BIOTONNE", "start": "2026-12-09", "end": "2026-12-10"},
    ]
    phone, calls = await _setup(hass, freezer, events)
    await at(hass, freezer, "2026-12-08 18:00")
    assert _sent(phone) == [
        ("Bins tomorrow", "Tomorrow: Biotonne. Tonight is a good time to put them out.")
    ]
    assert calls["add_quest"][0].data["title"] == "Carry out Biotonne"


THREE = [
    {"summary": "Restmüll", "start": "2026-12-09", "end": "2026-12-10"},
    {"summary": "Biotonne", "start": "2026-12-09", "end": "2026-12-10"},
    {"summary": "Gelber Sack", "start": "2026-12-09", "end": "2026-12-10"},
]


@pytest.mark.parametrize("include,expected", [
    (["Restmüll", "Biotonne"], "Restmüll and Biotonne"),
    (["gelber sack ", "RESTMÜLL", "Biotonne"], "Gelber Sack, Restmüll and Biotonne"),
    ([], "Biotonne, Gelber Sack and Restmüll"),
])
async def test_waste_include_types(blueprints, freezer, include, expected) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, THREE, include_types=include)
    await at(hass, freezer, "2026-12-08 18:00")
    assert _sent(phone) == [
        ("Bins tomorrow", f"Tomorrow: {expected}. Tonight is a good time to put them out.")
    ]
    assert calls["add_quest"][0].data["title"] == f"Carry out {expected}"


async def test_waste_include_types_filters_everything_out(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, THREE, include_types=["Papiertonne"])
    await at(hass, freezer, "2026-12-08 18:00")
    assert phone == [] and calls["add_quest"] == []


async def test_waste_no_events_no_message(blueprints, freezer) -> None:
    hass = blueprints
    events = [
        # Starts today and runs over tomorrow: not tomorrow's pickup.
        {"summary": "Sperrmüll-Woche", "start": "2026-12-08", "end": "2026-12-11"},
        {"summary": "Restmüll", "start": "2026-12-10", "end": "2026-12-11"},
        {"summary": "  ", "start": "2026-12-09", "end": "2026-12-10"},
    ]
    phone, calls = await _setup(hass, freezer, events)
    await at(hass, freezer, "2026-12-08 18:00")
    assert phone == [] and calls["add_quest"] == []


async def test_waste_timed_event_in_utc_counts_by_local_date(blueprints, freezer) -> None:
    hass = blueprints
    events = [
        # 00:30 on the 9th in Vienna, reported in UTC by the calendar.
        {"summary": "Gelber Sack", "start": "2026-12-08T23:30:00+00:00",
         "end": "2026-12-09T00:30:00+00:00"},
        # 23:30 on the 8th in Vienna: today, not tomorrow.
        {"summary": "Restmüll", "start": "2026-12-08T22:30:00+00:00",
         "end": "2026-12-08T23:00:00+00:00"},
    ]
    phone, _ = await _setup(hass, freezer, events)
    await at(hass, freezer, "2026-12-08 18:00")
    assert _sent(phone) == [
        ("Bins tomorrow", "Tomorrow: Gelber Sack. Tonight is a good time to put them out.")
    ]


async def test_waste_morning_only_if_quest_open(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, BIO_PAPER, morning_reminder=True)
    await at(hass, freezer, "2026-12-08 18:00")
    assert len(phone) == 1 and len(calls["add_quest"]) == 1
    # Bins not done yet: the evening key is still live.
    set_cuest_state(hass, quest_keys=["other:x", KEY])
    await at(hass, freezer, "2026-12-09 07:29")
    assert len(phone) == 1
    await at(hass, freezer, "2026-12-09 07:30")
    assert _sent(phone)[1:] == [
        ("Pickup today", "Biotonne and Papiertonne today. If they're out already, all done.")
    ]
    assert phone[1].data["data"]["tag"] == "cuest-waste-muell"
    # The morning reminder never adds a quest.
    assert len(calls["add_quest"]) == 1


async def test_waste_morning_skipped_when_quest_done(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _setup(hass, freezer, BIO_PAPER, morning_reminder=True)
    set_cuest_state(hass, quest_keys=["waste:calendar.other:2026-12-09"])
    await at(hass, freezer, "2026-12-09 07:30")
    assert phone == []


async def test_waste_morning_without_cuest_always(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, BIO_PAPER, cuest=False, morning_reminder=True)
    await at(hass, freezer, "2026-12-09 07:30")
    assert _sent(phone) == [
        ("Pickup today", "Biotonne and Papiertonne today. If they're out already, all done.")
    ]
    assert calls["add_quest"] == []


async def test_waste_morning_off_by_default(blueprints, freezer) -> None:
    hass = blueprints
    phone, _ = await _setup(hass, freezer, BIO_PAPER, cuest=False)
    await at(hass, freezer, "2026-12-09 07:30")
    assert phone == []


async def test_waste_morning_same_bin_two_weeks_running(blueprints, freezer) -> None:
    """F6: last week's quest joined this week's by title and kept its old key."""
    hass = blueprints
    events = [
        {"summary": "Biotonne", "start": "2026-12-02", "end": "2026-12-03"},
        {"summary": "Biotonne", "start": "2026-12-09", "end": "2026-12-10"},
    ]
    phone, calls = await _setup(hass, freezer, events, morning_reminder=True, keep_days=7)
    await at(hass, freezer, "2026-12-08 18:00")
    assert calls["add_quest"][0].data["expires"] == _local("2026-12-17 00:00")
    set_cuest_state(hass, quest_keys=["waste:calendar.muell:2026-12-02"])
    await at(hass, freezer, "2026-12-09 07:30")
    assert [m for _, m in _sent(phone)] == [
        "Tomorrow: Biotonne. Tonight is a good time to put them out.",
        "Biotonne today. If they're out already, all done.",
    ]


async def test_waste_without_cuest(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, BIO_PAPER, cuest=False)
    await at(hass, freezer, "2026-12-08 18:00")
    assert len(phone) == 1
    assert calls["add_quest"] == []


async def test_waste_cuest_sensor_unavailable(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, BIO_PAPER)
    set_cuest_state(hass, state="unavailable")
    await at(hass, freezer, "2026-12-08 18:00")
    assert len(phone) == 1
    assert calls["add_quest"] == []


async def test_waste_cuest_down(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, calls = await _setup(
        hass, freezer, BIO_PAPER,
        cuest_kwargs={"raise_exception": HomeAssistantError("not connected")},
    )
    await at(hass, freezer, "2026-12-08 18:00")
    assert len(phone) == 1
    assert len(calls["add_quest"]) == 1
    assert "not connected" in caplog.text
    assert hass.states.get("automation.t").state == "on"


async def test_waste_cuest_without_add_quest(blueprints, freezer, caplog) -> None:
    """F1: sensor present but an older Cuest without cuest.add_quest."""
    hass = blueprints
    phone, _ = await _setup(hass, freezer, BIO_PAPER, cuest_kwargs={"unregistered": ("add_quest",)})
    await at(hass, freezer, "2026-12-08 18:00")
    assert len(phone) == 1
    assert "Service not found" in caplog.text
    assert hass.states.get("automation.t").state == "on"


async def test_waste_quest_already_there_is_fine(blueprints, freezer, caplog) -> None:
    """F16: the evening quest exists already (created: false), e.g. a second run."""
    hass = blueprints
    phone, calls = await _setup(hass, freezer, BIO_PAPER, cuest_kwargs={"created": False})
    await at(hass, freezer, "2026-12-08 18:00")
    assert len(phone) == 1 and len(calls["add_quest"]) == 1
    assert not automation_warnings(caplog)


async def test_waste_two_calendars(blueprints, freezer) -> None:
    """F16: two automations on two calendars make two quests with their own keys."""
    hass = blueprints
    phone, calls = await _setup(hass, freezer, BIO_PAPER[:1], alias="bins")
    await mock_calendar(hass, "calendar.papier", [
        {"summary": "Papiertonne", "start": "2026-12-09", "end": "2026-12-10"},
    ])
    await add_automation(hass, WASTE, {
        "calendar": "calendar.papier", "notify_devices": [phone_device(hass)],
        "cuest_sensor": CUEST_SENSOR,
    }, alias="paper")
    await at(hass, freezer, "2026-12-08 18:00")
    assert sorted(m for _, m in _sent(phone)) == [
        "Tomorrow: Biotonne. Tonight is a good time to put them out.",
        "Tomorrow: Papiertonne. Tonight is a good time to put them out.",
    ]
    assert sorted((c.data["title"], c.data["dedupe_key"]) for c in calls["add_quest"]) == [
        ("Carry out Biotonne", "waste:calendar.muell:2026-12-09"),
        ("Carry out Papiertonne", "waste:calendar.papier:2026-12-09"),
    ]
    assert {c.data["data"]["tag"] for c in phone} == {"cuest-waste-muell", "cuest-waste-papier"}


def phone_device(hass) -> str:
    from homeassistant.helpers import device_registry as dr

    return next(
        d.id for d in dr.async_get(hass).devices.values() if d.name == "Test Phone"
    )


async def test_waste_quiet_hours_skip_the_message_not_the_quest(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, BIO_PAPER[:1], evening_time="22:30:00")
    await at(hass, freezer, "2026-12-08 22:30")
    assert phone == []
    assert len(calls["add_quest"]) == 1


async def test_waste_without_phones(blueprints, freezer) -> None:
    hass = blueprints
    _, calls = await _setup(hass, freezer, BIO_PAPER[:1], notify_devices=[])
    await at(hass, freezer, "2026-12-08 18:00")
    assert len(calls["add_quest"]) == 1
