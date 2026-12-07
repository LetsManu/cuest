"""Daily quest nudge and weekly recap blueprints: they read Cuest's sensors and send a note."""

from __future__ import annotations

import pytest

from blueprint_harness import (
    CUEST_SENSOR,
    add_automation,
    at,
    automation_warnings,
    mock_cuest,
    mock_old_phone,
    mock_phone,
    set_cuest_state,
)

DAILY = "daily_quest_nudge.yaml"
WEEKLY = "weekly_recap.yaml"
LEVEL = "sensor.cuest_ada_level"
DISHES = "Unload the dishwasher"
QUESTS = [DISHES, "Water the plants", "Sort the mail"]
MORNING = "Quest of the day"
EVENING = "One small quest?"
WEEK = "Your week"


def _notes(phone, title: str | None = None) -> list[str]:
    return [c.data["message"] for c in phone if title is None or c.data["title"] == title]


async def _setup(hass, freezer, file: str, *, start: str = "2026-12-08 12:00",
                 phones: str = "one", **inputs):
    """A phone and Cuest's open-quests sensor (today's stats, nothing open) at `start`."""
    await at(hass, freezer, start)
    device, phone = mock_phone(hass)
    mock_cuest(hass)
    devices = {"one": [device], "none": [], "old": [mock_old_phone(hass), device]}[phones]
    config = {"cuest_sensor": CUEST_SENSOR, "notify_devices": devices}
    config.update(inputs)
    await add_automation(hass, file, config)
    return phone


# --- daily quest nudge --------------------------------------------------------


async def test_morning_quest_of_day(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone = await _setup(hass, freezer, DAILY, start="2026-12-08 07:00")
    set_cuest_state(hass, state="3", quests=QUESTS, quest_of_day=DISHES)
    await at(hass, freezer, "2026-12-08 08:29")
    assert phone == []
    await at(hass, freezer, "2026-12-08 08:30")
    assert [(c.data["title"], c.data["message"]) for c in phone] == [
        (MORNING, "Unload the dishwasher gives triple XP today.")
    ]
    assert phone[0].data["data"]["tag"] == "cuest-daily-t"
    # No quest of the day: how many are waiting.
    set_cuest_state(hass, quest_of_day=None)
    await at(hass, freezer, "2026-12-09 08:30")
    assert _notes(phone)[-1] == "3 quests are waiting. Pick any, even a tiny one."
    # Nothing open: no message.
    set_cuest_state(hass, state="0", quests=[], quest_of_day=None)
    await at(hass, freezer, "2026-12-10 08:30")
    assert len(_notes(phone, MORNING)) == 2
    assert not automation_warnings(caplog)


async def test_morning_one_quest_waiting(blueprints, freezer) -> None:
    hass = blueprints
    phone = await _setup(hass, freezer, DAILY, start="2026-12-08 07:00")
    set_cuest_state(hass, state="1", quests=["Water the plants"])
    await at(hass, freezer, "2026-12-08 08:30")
    assert _notes(phone) == ["1 quest is waiting. Even a tiny step counts."]


async def test_morning_quest_of_day_only_in_the_whenever_pool(blueprints, freezer) -> None:
    # The quest of the day can be a "whenever" quest, which `quests` does not list.
    hass = blueprints
    phone = await _setup(hass, freezer, DAILY, start="2026-12-08 07:00")
    set_cuest_state(hass, state="0", quests=[], quest_of_day="Descale the kettle")
    await at(hass, freezer, "2026-12-08 08:30")
    assert _notes(phone) == ["Descale the kettle gives triple XP today."]


async def test_morning_when_nothing_is_open_and_not_skipping(blueprints, freezer) -> None:
    hass = blueprints
    phone = await _setup(hass, freezer, DAILY, start="2026-12-08 07:00", skip_when_empty=False)
    await at(hass, freezer, "2026-12-08 08:30")
    assert [(c.data["title"], c.data["message"]) for c in phone] == [
        (MORNING, "Nothing is waiting today. Enjoy it.")
    ]


async def test_evening_nudge_only_when_nothing_done(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone = await _setup(hass, freezer, DAILY)
    set_cuest_state(hass, state="3", quests=QUESTS, done_today=0)
    await at(hass, freezer, "2026-12-08 19:29")
    assert phone == []
    await at(hass, freezer, "2026-12-08 19:30")
    assert [(c.data["title"], c.data["message"]) for c in phone] == [
        (EVENING, "Still time for one small quest today: Unload the dishwasher. "
                  "Just 2 minutes counts.")
    ]
    # Same tag as the morning note, so it replaces it.
    assert phone[0].data["data"]["tag"] == "cuest-daily-t"
    # One quest done today: no nudge.
    set_cuest_state(hass, done_today=1, stats_day="2026-12-09")
    await at(hass, freezer, "2026-12-09 19:30")
    assert len(_notes(phone, EVENING)) == 1
    # Stats still from yesterday (nothing new published today): no nudge.
    set_cuest_state(hass, done_today=0, stats_day="2026-12-09")
    await at(hass, freezer, "2026-12-10 19:30")
    assert len(_notes(phone, EVENING)) == 1
    # Today's stats, nothing done: the nudge again.
    set_cuest_state(hass, stats_day="2026-12-11")
    await at(hass, freezer, "2026-12-11 19:30")
    assert len(_notes(phone, EVENING)) == 2
    assert not automation_warnings(caplog)


async def test_evening_nudge_in_quiet_hours(blueprints, freezer) -> None:
    hass = blueprints
    phone = await _setup(hass, freezer, DAILY, quiet_start="19:00:00")
    set_cuest_state(hass, state="3", quests=QUESTS, done_today=0)
    await at(hass, freezer, "2026-12-08 19:30")
    assert phone == []


async def test_evening_nudge_names_the_quest_of_the_day(blueprints, freezer) -> None:
    hass = blueprints
    phone = await _setup(hass, freezer, DAILY)
    set_cuest_state(hass, state="3", quests=QUESTS, quest_of_day="Sort the mail")
    await at(hass, freezer, "2026-12-08 19:30")
    assert _notes(phone) == [
        "Still time for one small quest today: Sort the mail. Just 2 minutes counts."
    ]


async def test_evening_nudge_needs_open_quests(blueprints, freezer) -> None:
    hass = blueprints
    phone = await _setup(hass, freezer, DAILY)
    set_cuest_state(hass, state="0", quests=[], quest_of_day="Descale the kettle")
    await at(hass, freezer, "2026-12-08 19:30")
    assert phone == []


async def test_evening_nudge_off(blueprints, freezer) -> None:
    hass = blueprints
    phone = await _setup(hass, freezer, DAILY, start="2026-12-08 07:00", evening_nudge=False)
    set_cuest_state(hass, state="3", quests=QUESTS)
    await at(hass, freezer, "2026-12-08 08:30")
    await at(hass, freezer, "2026-12-08 19:30")
    assert [c.data["title"] for c in phone] == [MORNING]


async def test_daily_times(blueprints, freezer) -> None:
    hass = blueprints
    phone = await _setup(hass, freezer, DAILY, start="2026-12-08 06:00",
                         morning_time="07:15:00", evening_time="20:45:00")
    set_cuest_state(hass, state="3", quests=QUESTS)
    await at(hass, freezer, "2026-12-08 08:30")
    await at(hass, freezer, "2026-12-08 19:30")
    assert [c.data["title"] for c in phone] == [MORNING]
    await at(hass, freezer, "2026-12-08 20:45")
    assert [c.data["title"] for c in phone] == [MORNING, EVENING]


async def test_daily_morning_in_quiet_hours_is_skipped(blueprints, freezer) -> None:
    hass = blueprints
    phone = await _setup(hass, freezer, DAILY, start="2026-12-08 05:00",
                         morning_time="06:30:00")
    set_cuest_state(hass, state="3", quests=QUESTS, quest_of_day=DISHES)
    await at(hass, freezer, "2026-12-08 06:30")
    assert phone == []


@pytest.mark.parametrize("state", ["unavailable", "unknown"])
async def test_daily_cuest_sensor_unavailable(blueprints, freezer, caplog, state) -> None:
    hass = blueprints
    phone = await _setup(hass, freezer, DAILY, start="2026-12-08 07:00", skip_when_empty=False)
    set_cuest_state(hass, state=state, quests=QUESTS, quest_of_day=DISHES, done_today=0)
    await at(hass, freezer, "2026-12-08 08:30")
    await at(hass, freezer, "2026-12-08 19:30")
    assert phone == []
    assert not automation_warnings(caplog)


async def test_daily_german_wording(blueprints, freezer) -> None:
    hass = blueprints
    phone = await _setup(
        hass, freezer, DAILY, start="2026-12-08 07:00",
        morning_title="Quest des Tages",
        quest_of_day_message="{quest} bringt heute dreifach XP.",
        waiting_message="{n} Quests warten. Such dir eine aus, auch eine kleine.",
        evening_title="Eine kleine Quest?",
        evening_message="Noch Zeit für eine kleine Quest: {quest}. Schon 2 Minuten zählen.",
    )
    set_cuest_state(hass, state="3", quests=["Geschirrspüler ausräumen", "Blumen gießen", "Post"])
    await at(hass, freezer, "2026-12-08 08:30")
    await at(hass, freezer, "2026-12-08 19:30")
    assert [(c.data["title"], c.data["message"]) for c in phone] == [
        ("Quest des Tages", "3 Quests warten. Such dir eine aus, auch eine kleine."),
        ("Eine kleine Quest?",
         "Noch Zeit für eine kleine Quest: Geschirrspüler ausräumen. Schon 2 Minuten zählen."),
    ]


async def test_daily_without_phones(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone = await _setup(hass, freezer, DAILY, start="2026-12-08 07:00", phones="none")
    set_cuest_state(hass, state="3", quests=QUESTS, quest_of_day=DISHES)
    await at(hass, freezer, "2026-12-08 08:30")
    await at(hass, freezer, "2026-12-08 19:30")
    assert phone == []
    assert not automation_warnings(caplog)


async def test_daily_old_phone_is_skipped(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone = await _setup(hass, freezer, DAILY, start="2026-12-08 07:00", phones="old")
    set_cuest_state(hass, state="3", quests=QUESTS, quest_of_day=DISHES)
    await at(hass, freezer, "2026-12-08 08:30")
    assert _notes(phone) == ["Unload the dishwasher gives triple XP today."]
    assert "not found" not in caplog.text.lower()


# --- weekly recap -------------------------------------------------------------


async def _weekly(hass, freezer, *, level: bool = True, **inputs):
    """Weekly recap from Tuesday 2026-12-08 (week 2026-W50) by default; Ada is level 5.

    Move time one trigger at a time: a jump over several days fires a missed
    time trigger once, with `now()` already at the end of the jump.
    """
    if level:
        inputs.setdefault("level_sensor", LEVEL)
    phone = await _setup(hass, freezer, WEEKLY, **inputs)
    hass.states.async_set(LEVEL, "5", {"player_name": "Ada", "cuest_kind": "level"})
    set_cuest_state(hass, done_week=12, xp_week=340, stats_week="2026-W50")
    return phone


async def test_weekly_recap(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone = await _weekly(hass, freezer)
    await at(hass, freezer, "2026-12-12 19:00")  # Saturday
    assert phone == []
    await at(hass, freezer, "2026-12-13 18:59")
    assert phone == []
    await at(hass, freezer, "2026-12-13 19:00")  # Sunday
    assert [(c.data["title"], c.data["message"]) for c in phone] == [
        (WEEK, "This week: 12 quests and 340 XP. Ada is level 5.")
    ]
    assert phone[0].data["data"]["tag"] == "cuest-weekly-t"
    # A quiet week.
    set_cuest_state(hass, done_week=0, xp_week=0, stats_week="2026-W51")
    await at(hass, freezer, "2026-12-20 19:00")
    assert _notes(phone)[-1] == "A quiet week. Rest counts too."
    assert len(phone) == 2
    assert not automation_warnings(caplog)


async def test_weekly_one_quest(blueprints, freezer) -> None:
    hass = blueprints
    phone = await _weekly(hass, freezer)
    set_cuest_state(hass, done_week=1, xp_week=20)
    await at(hass, freezer, "2026-12-13 19:00")
    assert _notes(phone) == ["This week: 1 quest and 20 XP. Ada is level 5."]


async def test_weekly_without_level_sensor(blueprints, freezer) -> None:
    hass = blueprints
    phone = await _weekly(hass, freezer, level=False)
    await at(hass, freezer, "2026-12-13 19:00")
    assert _notes(phone) == ["This week: 12 quests and 340 XP."]


@pytest.mark.parametrize("state,attrs", [
    ("unavailable", {"player_name": "Ada"}),
    ("unknown", {}),
    ("5", {}),
    ("5", {"player_name": None}),
])
async def test_weekly_level_sensor_without_a_hero(blueprints, freezer, caplog, state, attrs) -> None:
    hass = blueprints
    phone = await _weekly(hass, freezer)
    hass.states.async_set(LEVEL, state, attrs)
    await at(hass, freezer, "2026-12-13 19:00")
    assert _notes(phone) == ["This week: 12 quests and 340 XP."]
    assert not automation_warnings(caplog)


async def test_weekly_stats_from_last_week(blueprints, freezer) -> None:
    # F13: the sensor still holds last week's numbers (nothing published since Monday).
    hass = blueprints
    phone = await _weekly(hass, freezer)
    set_cuest_state(hass, stats_week="2026-W49")
    await at(hass, freezer, "2026-12-13 19:00")
    assert phone == []


@pytest.mark.parametrize("state", ["unavailable", "unknown"])
async def test_weekly_cuest_sensor_unavailable(blueprints, freezer, caplog, state) -> None:
    hass = blueprints
    phone = await _weekly(hass, freezer)
    set_cuest_state(hass, state=state)
    await at(hass, freezer, "2026-12-13 19:00")
    assert phone == []
    assert not automation_warnings(caplog)


async def test_weekly_quiet_hours(blueprints, freezer) -> None:
    hass = blueprints
    phone = await _weekly(hass, freezer, time="22:30:00")
    await at(hass, freezer, "2026-12-13 22:30")
    assert phone == []


async def test_weekly_day_and_time(blueprints, freezer) -> None:
    hass = blueprints
    phone = await _weekly(hass, freezer, start="2026-12-12 09:00", weekday="sat",
                          time="10:00:00")
    await at(hass, freezer, "2026-12-12 09:59")
    assert phone == []
    await at(hass, freezer, "2026-12-12 10:00")
    assert _notes(phone) == ["This week: 12 quests and 340 XP. Ada is level 5."]
    await at(hass, freezer, "2026-12-13 10:00")
    assert len(phone) == 1


async def test_weekly_german_wording(blueprints, freezer) -> None:
    hass = blueprints
    phone = await _weekly(
        hass, freezer,
        title="Deine Woche",
        message="Diese Woche: {quests} Quests und {xp} XP. {hero}",
        hero_message="{name} ist Level {level}.",
        quiet_message="Eine ruhige Woche. Ausruhen zählt auch.",
    )
    await at(hass, freezer, "2026-12-13 19:00")
    set_cuest_state(hass, done_week=0, stats_week="2026-W51")
    await at(hass, freezer, "2026-12-20 19:00")
    assert [(c.data["title"], c.data["message"]) for c in phone] == [
        ("Deine Woche", "Diese Woche: 12 Quests und 340 XP. Ada ist Level 5."),
        ("Deine Woche", "Eine ruhige Woche. Ausruhen zählt auch."),
    ]


@pytest.mark.parametrize("message,expected", [
    ("{hero} This week: {quests} quests and {xp} XP.", "This week: 12 quests and 340 XP."),
    ("A {hero} B", "A B"),
])
async def test_weekly_empty_hero_leaves_no_extra_spaces(blueprints, freezer, message,
                                                        expected) -> None:
    hass = blueprints
    phone = await _weekly(hass, freezer, level=False, message=message)
    await at(hass, freezer, "2026-12-13 19:00")
    assert _notes(phone) == [expected]


@pytest.mark.parametrize("sunday,stats_week,sends", [
    # 2027-01-03 belongs to ISO week 2026-W53 (ISO year 2026, calendar year 2027).
    ("2027-01-03", "2026-W53", True),
    ("2027-01-03", "2027-W01", False),
    ("2026-12-27", "2026-W52", True),
])
async def test_weekly_iso_year_edges(blueprints, freezer, sunday, stats_week, sends) -> None:
    hass = blueprints
    phone = await _weekly(hass, freezer, start=f"{sunday} 12:00")
    set_cuest_state(hass, stats_week=stats_week)
    await at(hass, freezer, f"{sunday} 19:00")
    assert _notes(phone) == (["This week: 12 quests and 340 XP. Ada is level 5."] if sends else [])


async def test_weekly_old_phone_and_no_phones(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone = await _weekly(hass, freezer, phones="old")
    await add_automation(hass, WEEKLY, {"cuest_sensor": CUEST_SENSOR}, alias="no phones")
    await at(hass, freezer, "2026-12-13 19:00")
    assert len(phone) == 1
    assert not automation_warnings(caplog)
