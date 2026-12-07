"""Tests for Cuest sensors and events."""

from conftest import PLAYER_ADA, PLAYER_BEN, quest
from pytest_homeassistant_custom_component.common import async_capture_events

from homeassistant.helpers import entity_registry as er


async def _push(hass, client, players, quests):
    client.push({"type": "snapshot", "players": players, "quests": quests})
    await hass.async_block_till_done()


def _entity(hass, unique_id):
    reg = er.async_get(hass)
    eid = next(e.entity_id for e in reg.entities.values() if e.unique_id == unique_id)
    return hass.states.get(eid)


async def test_snapshot_creates_and_updates_sensors(cuest) -> None:
    hass, client, _ = cuest
    assert _entity(hass, "cuest_open_quests").state == "0"
    await _push(hass, client, [PLAYER_ADA], [quest("q1", "Dishes"), quest("q2", "Bins", status="whenever")])

    level = _entity(hass, "cuest_p1_level")
    assert level.state == "3"
    assert level.attributes["title"] == "Squire"
    assert level.attributes["into_level"] == 20
    assert level.attributes["to_next"] == 300
    assert level.attributes["player_name"] == "Ada"
    assert level.attributes["cuest_player_id"] == "p1"
    assert level.attributes["cuest_kind"] == "level"
    assert _entity(hass, "cuest_p1_xp").attributes["cuest_kind"] == "xp"
    assert _entity(hass, "cuest_p1_gold").attributes["cuest_kind"] == "gold"
    assert level.attributes["ha_person"] == "person.ada"
    assert _entity(hass, "cuest_p1_xp").attributes["ha_person"] == "person.ada"
    assert _entity(hass, "cuest_p1_gold").attributes["ha_person"] == "person.ada"
    assert _entity(hass, "cuest_p1_xp").state == "120"
    assert _entity(hass, "cuest_p1_gold").state == "15"
    assert _entity(hass, "cuest_p1_gold").attributes["state_class"] == "measurement"
    assert _entity(hass, "cuest_p1_xp").attributes["state_class"] == "total_increasing"
    assert _entity(hass, "cuest_p1_gold").attributes["cuest_player_id"] == "p1"
    open_q = _entity(hass, "cuest_open_quests")
    assert open_q.state == "1"
    assert open_q.attributes["quests"] == ["Dishes"]

    await _push(hass, client, [{**PLAYER_ADA, "xp": 130, "level": 4}], [])
    assert _entity(hass, "cuest_p1_xp").state == "130"
    assert _entity(hass, "cuest_p1_level").state == "4"
    assert _entity(hass, "cuest_open_quests").state == "0"


async def test_new_player_adds_sensors_once(cuest) -> None:
    hass, client, _ = cuest
    await _push(hass, client, [PLAYER_ADA], [])
    await _push(hass, client, [PLAYER_ADA, PLAYER_BEN], [])
    await _push(hass, client, [PLAYER_ADA, PLAYER_BEN], [])
    reg = er.async_get(hass)
    ids = [e.unique_id for e in reg.entities.values() if e.platform == "cuest"]
    assert len(ids) == len(set(ids))
    assert sorted(i for i in ids if i.startswith("cuest_p")) == sorted(
        f"cuest_{p}_{k}" for p in ("p1", "p2") for k in ("level", "xp", "gold", "streak")
    )
    ben = _entity(hass, "cuest_p2_level")
    assert ben.attributes["ha_person"] is None


async def test_fire_event_reaches_bus(cuest) -> None:
    hass, client, _ = cuest
    events = async_capture_events(hass, "cuest_level_up")
    other = async_capture_events(hass, "evil_event")
    client.push({"type": "fire_event", "event": "cuest_level_up", "data": {"playerId": "p1", "level": 4}})
    client.push({"type": "fire_event", "event": "evil_event", "data": {}})
    await hass.async_block_till_done()
    assert [e.data for e in events] == [{"playerId": "p1", "level": 4}]
    assert other == []


async def test_level_sensor_exposes_outfit_attributes(cuest) -> None:
    hass, client, _ = cuest
    ada = {
        **PLAYER_ADA,
        "outfit": {"items": {"hood": "hood_ember", "scarf": None, "broom": None}, "palette": {"G": "#B5523B"}},
        "decor": ["lantern"],
        "restTokens": 2,
        "boostUntil": "2026-01-01T10:00:00.000Z",
    }
    await _push(hass, client, [ada], [])
    attrs = _entity(hass, "cuest_p1_level").attributes
    assert attrs["outfit_palette"] == {"G": "#B5523B"}
    assert attrs["decor"] == ["lantern"]
    assert attrs["rest_tokens"] == 2
    assert attrs["boost_until"] == "2026-01-01T10:00:00.000Z"
    await _push(hass, client, [PLAYER_ADA], [])
    attrs = _entity(hass, "cuest_p1_level").attributes
    assert (attrs["outfit_palette"], attrs["decor"], attrs["rest_tokens"], attrs["boost_until"]) == ({}, [], 0, None)


async def test_streak_sensor(cuest) -> None:
    hass, client, _ = cuest
    await _push(hass, client, [{**PLAYER_ADA, "streak": 4, "bestStreak": 9, "chestKeys": 2}], [])
    streak = _entity(hass, "cuest_p1_streak")
    assert streak.state == "4"
    assert streak.attributes["best_streak"] == 9
    assert streak.attributes["chest_keys"] == 2
    assert streak.attributes["cuest_kind"] == "streak"
    assert streak.attributes["ha_person"] == "person.ada"
    await _push(hass, client, [PLAYER_BEN], [])
    ben = _entity(hass, "cuest_p2_streak")
    assert ben.state == "unknown"  # PLAYER_BEN has no streak field
    assert ben.attributes["best_streak"] == 0
    assert ben.attributes["chest_keys"] == 0


def _keyed(qid, title, key, status="open"):
    return {**quest(qid, title, status=status), "dedupeKey": key, "expiresAt": None}


async def test_open_quests_attributes(cuest) -> None:
    hass, client, _ = cuest
    client.push({
        "type": "snapshot", "players": [PLAYER_ADA],
        "quests": [
            _keyed("q1", "Dishes", "a:1"), _keyed("q2", "Bins", None),
            _keyed("q3", "Tidy", "b:2", status="whenever"),
        ],
        "questOfDay": "q1",
        "stats": {"day": "2026-12-08", "doneToday": 2, "week": "2026-W50", "doneWeek": 5, "xpWeek": 130},
    })
    await hass.async_block_till_done()
    attrs = _entity(hass, "cuest_open_quests").attributes
    assert attrs["quests"] == ["Dishes", "Bins"]
    assert attrs["quest_keys"] == ["a:1", "b:2"]
    assert attrs["quest_of_day"] == "Dishes"
    assert (attrs["done_today"], attrs["done_week"], attrs["xp_week"]) == (2, 5, 130)
    assert attrs["stats_day"] == "2026-12-08"
    assert attrs["stats_week"] == "2026-W50"


async def test_open_quests_attributes_without_stats(cuest) -> None:
    hass, client, _ = cuest
    await _push(hass, client, [PLAYER_ADA], [quest("q1", "Dishes")])
    attrs = _entity(hass, "cuest_open_quests").attributes
    assert attrs["quest_keys"] == []
    assert attrs["quest_of_day"] is None
    assert (attrs["done_today"], attrs["done_week"], attrs["xp_week"]) == (0, 0, 0)
    assert attrs["stats_day"] is None
    assert attrs["stats_week"] is None


async def test_quest_of_day_not_live_is_none(cuest) -> None:
    hass, client, _ = cuest
    client.push({"type": "snapshot", "players": [], "quests": [quest("q1", "Dishes")], "questOfDay": "gone"})
    await hass.async_block_till_done()
    assert _entity(hass, "cuest_open_quests").attributes["quest_of_day"] is None
