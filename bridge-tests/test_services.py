"""Tests for cuest.complete_quest and cuest.start_quest."""

from conftest import PLAYER_ADA, PLAYER_BEN, quest
import json
import re
from pathlib import Path

import pytest
import voluptuous as vol
import yaml

from homeassistant.exceptions import HomeAssistantError, ServiceValidationError

from custom_components.cuest.client import CuestNotConnected
from custom_components.cuest.const import DOMAIN


async def _setup(hass, client):
    client.push({
        "type": "snapshot",
        "players": [PLAYER_BEN, PLAYER_ADA],
        "quests": [
            quest("q1", "Empty the washer", "2026-01-01T10:00:00.000Z"),
            quest("q2", "Empty the washer", "2026-01-02T10:00:00.000Z"),
        ],
    })
    await hass.async_block_till_done()


async def test_complete_by_template_title_newest_and_person(cuest) -> None:
    hass, client, _ = cuest
    await _setup(hass, client)
    await hass.services.async_call(
        DOMAIN, "complete_quest",
        {"template_title": "empty THE washer", "person": "person.ada"}, blocking=True,
    )
    assert client.api_calls == [("POST", "/api/quests/q2/done", {"playerId": "p1"})]


async def test_start_by_quest_id(cuest) -> None:
    hass, client, _ = cuest
    await _setup(hass, client)
    await hass.services.async_call(DOMAIN, "start_quest", {"quest_id": "q1"}, blocking=True)
    assert client.api_calls == [("POST", "/api/quests/q1/start", {"playerId": "p2"})]


@pytest.mark.parametrize("data", [{"template_title": "Nope"}, {"quest_id": "zzz"}, {}])
async def test_unknown_quest_raises(cuest, data) -> None:
    hass, client, _ = cuest
    await _setup(hass, client)
    with pytest.raises(ServiceValidationError) as err:
        await hass.services.async_call(DOMAIN, "complete_quest", data, blocking=True)
    assert err.value.translation_key == "quest_not_found"
    assert client.api_calls == []


async def test_services_removed_on_unload(cuest) -> None:
    hass, _, entry = cuest
    assert hass.services.has_service(DOMAIN, "complete_quest")
    await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert not hass.services.has_service(DOMAIN, "complete_quest")


async def test_unlinked_person_raises_no_player(cuest) -> None:
    hass, client, _ = cuest
    await _setup(hass, client)
    hass.states.async_set("person.zed", "home")
    with pytest.raises(ServiceValidationError) as err:
        await hass.services.async_call(
            DOMAIN, "complete_quest", {"quest_id": "q1", "person": "person.zed"}, blocking=True
        )
    assert err.value.translation_key == "no_player"
    assert client.api_calls == []


def keyed(qid, title, key, created):
    return {**quest(qid, title, created), "dedupeKey": key, "expiresAt": None}


async def _setup_keys(hass, client):
    client.push({
        "type": "snapshot",
        "players": [PLAYER_BEN, PLAYER_ADA],
        "quests": [
            keyed("k1", "Carry out bins", "waste:a:2026-12-02", "2026-12-02T10:00:00.000Z"),
            keyed("k2", "Carry out bins", "waste:a:2026-12-09", "2026-12-09T10:00:00.000Z"),
            keyed("k3", "Hang up laundry", "laundry:w:1", "2026-12-10T10:00:00.000Z"),
        ],
    })
    await hass.async_block_till_done()


STATS = {"day": "2026-12-08", "doneToday": 0, "week": "2026-W50", "doneWeek": 0, "xpWeek": 0}


@pytest.fixture
async def cuest_new(cuest):
    """Cuest set up against a server that publishes stats (Plan 6 or newer)."""
    hass, client, entry = cuest
    client.push({"type": "snapshot", "players": [PLAYER_ADA], "quests": [], "stats": STATS})
    await hass.async_block_till_done()
    yield cuest


@pytest.mark.parametrize("stats", [None, {}, "nope"])
async def test_add_quest_refuses_an_older_server(cuest, stats) -> None:
    """I1: a server without stats drops dedupeKey/expiresAt, so every add would be a new quest."""
    hass, client, _ = cuest
    snapshot = {"type": "snapshot", "players": [PLAYER_ADA], "quests": []}
    if stats is not None:
        snapshot["stats"] = stats
    client.push(snapshot)
    await hass.async_block_till_done()
    client.api_result = (201, {"id": "q9", "title": "A"})
    with pytest.raises(HomeAssistantError) as err:
        await hass.services.async_call(
            DOMAIN, "add_quest", {"title": "A", "dedupe_key": "k:1"}, blocking=True
        )
    assert err.value.translation_key == "server_too_old"
    assert not isinstance(err.value, ServiceValidationError)
    assert client.api_calls == []


async def test_add_quest_before_the_first_snapshot_is_not_connected(cuest) -> None:
    hass, client, _ = cuest
    with pytest.raises(HomeAssistantError) as err:
        await hass.services.async_call(DOMAIN, "add_quest", {"title": "A"}, blocking=True)
    assert err.value.translation_key == "not_connected"
    assert client.api_calls == []


async def test_add_quest_sends_body_and_returns_response(cuest_new, freezer) -> None:
    hass, client, _ = cuest_new
    await hass.config.async_set_time_zone("Europe/Vienna")
    freezer.move_to("2026-12-08 11:00:00+00:00")  # 12:00 in Vienna
    client.api_result = (201, {"id": "q9", "title": "Carry out Biotonne"})
    data = {
        "title": "Carry out Biotonne", "xp": 15,
        "dedupe_key": "waste:x:2026-12-09", "expires": "2026-12-12 00:00:00",
    }
    res = await hass.services.async_call(
        DOMAIN, "add_quest", data, blocking=True, return_response=True
    )
    assert client.api_calls == [("POST", "/api/quests", {
        "title": "Carry out Biotonne", "minutes": 5, "xp": 15, "energy": "low",
        "dedupeKey": "waste:x:2026-12-09", "expiresAt": "2026-12-11T23:00:00+00:00",
    })]
    assert res == {"quest_id": "q9", "title": "Carry out Biotonne", "created": True}

    client.api_result = (200, {"id": "q9", "title": "Carry out Biotonne"})
    res = await hass.services.async_call(
        DOMAIN, "add_quest", data, blocking=True, return_response=True
    )
    assert res["created"] is False


async def test_add_quest_minimal_body_and_title_clamp(cuest_new) -> None:
    hass, client, _ = cuest_new
    client.api_result = (201, {"id": "q1", "title": "x"})
    await hass.services.async_call(
        DOMAIN, "add_quest", {"title": "  " + "a" * 150 + "  ", "dedupe_key": ""}, blocking=True
    )
    assert client.api_calls == [("POST", "/api/quests", {
        "title": "a" * 120, "minutes": 5, "xp": 20, "energy": "low",
    })]


@pytest.mark.parametrize("data", [
    {"title": ""}, {"title": "   "}, {"title": "A", "minutes": 0},
    {"title": "A", "minutes": 241}, {"title": "A", "xp": 500}, {"title": "A", "xp": -1},
    {"title": "A", "energy": "huge"},
    {"title": "A", "expires": "nonsense"}, {},
])
async def test_add_quest_validation(cuest_new, data) -> None:
    hass, client, _ = cuest_new
    assert hass.services.has_service(DOMAIN, "add_quest")
    with pytest.raises(vol.Invalid):
        await hass.services.async_call(DOMAIN, "add_quest", data, blocking=True)
    assert client.api_calls == []


async def test_add_quest_error_paths(cuest_new, freezer) -> None:
    hass, client, _ = cuest_new
    freezer.move_to("2026-12-08 11:00:00+00:00")
    with pytest.raises(ServiceValidationError) as err:
        await hass.services.async_call(
            DOMAIN, "add_quest", {"title": "A", "expires": "2026-12-08 11:00:00+00:00"},
            blocking=True,
        )
    assert err.value.translation_key == "expires_in_past"
    assert client.api_calls == []

    client.api_result = (400, {"error": "invalid"})
    with pytest.raises(ServiceValidationError) as err:
        await hass.services.async_call(DOMAIN, "add_quest", {"title": "A"}, blocking=True)
    assert err.value.translation_key == "invalid_quest"

    client.api_result = (500, {})
    with pytest.raises(HomeAssistantError) as err:
        await hass.services.async_call(DOMAIN, "add_quest", {"title": "A"}, blocking=True)
    assert err.value.translation_key == "action_failed"

    client.api_exception = CuestNotConnected()
    with pytest.raises(HomeAssistantError) as err:
        await hass.services.async_call(DOMAIN, "add_quest", {"title": "A"}, blocking=True)
    assert err.value.translation_key == "not_connected"


async def test_add_quest_without_response(cuest_new) -> None:
    hass, client, _ = cuest_new
    client.api_result = (201, {"id": "q9", "title": "A"})
    assert await hass.services.async_call(DOMAIN, "add_quest", {"title": "A"}, blocking=True) is None
    assert len(client.api_calls) == 1


async def test_complete_by_dedupe_key_exact_and_prefix(cuest) -> None:
    hass, client, _ = cuest
    await _setup_keys(hass, client)
    await hass.services.async_call(DOMAIN, "complete_quest", {"dedupe_key": "waste:*"}, blocking=True)
    await hass.services.async_call(
        DOMAIN, "start_quest", {"dedupe_key": "waste:a:2026-12-02"}, blocking=True
    )
    assert client.api_calls == [
        ("POST", "/api/quests/k2/done", {"playerId": "p2"}),
        ("POST", "/api/quests/k1/start", {"playerId": "p2"}),
    ]
    client.api_calls.clear()
    with pytest.raises(ServiceValidationError) as err:
        await hass.services.async_call(DOMAIN, "complete_quest", {"dedupe_key": "nope:*"}, blocking=True)
    assert err.value.translation_key == "quest_not_found"
    assert client.api_calls == []


async def test_lookup_order_id_then_key_then_title(cuest) -> None:
    hass, client, _ = cuest
    await _setup_keys(hass, client)
    await hass.services.async_call(
        DOMAIN, "complete_quest",
        {"quest_id": "k3", "dedupe_key": "waste:*", "template_title": "Carry out bins"}, blocking=True,
    )
    await hass.services.async_call(
        DOMAIN, "complete_quest",
        {"dedupe_key": "laundry:w:1", "template_title": "Carry out bins"}, blocking=True,
    )
    assert [c[1] for c in client.api_calls] == ["/api/quests/k3/done", "/api/quests/k3/done"]


async def test_empty_strings_count_as_unset(cuest) -> None:
    hass, client, _ = cuest
    await _setup_keys(hass, client)
    await hass.services.async_call(
        DOMAIN, "complete_quest",
        {"quest_id": "", "dedupe_key": "laundry:w:1", "template_title": "", "person": ""}, blocking=True,
    )
    assert client.api_calls == [("POST", "/api/quests/k3/done", {"playerId": "p2"})]


async def test_bare_star_prefix_matches_nothing(cuest) -> None:
    hass, client, _ = cuest
    await _setup_keys(hass, client)
    client.push({
        "type": "snapshot", "players": [PLAYER_ADA],
        "quests": [quest("u1", "No key"), keyed("k1", "A", "waste:a", "2026-12-02T10:00:00.000Z")],
    })
    await hass.async_block_till_done()
    for key in ("*", "  *  "):
        with pytest.raises(ServiceValidationError) as err:
            await hass.services.async_call(DOMAIN, "complete_quest", {"dedupe_key": key}, blocking=True)
        assert err.value.translation_key == "quest_not_found"
    assert client.api_calls == []


async def test_add_quest_trims_key_and_empty_unset(cuest_new) -> None:
    hass, client, _ = cuest_new
    client.api_result = (201, {"id": "q1", "title": "A"})
    await hass.services.async_call(
        DOMAIN, "add_quest", {"title": "A", "dedupe_key": "  k:1  ", "expires": ""}, blocking=True
    )
    await hass.services.async_call(
        DOMAIN, "add_quest", {"title": "A", "dedupe_key": "   "}, blocking=True
    )
    assert client.api_calls[0][2]["dedupeKey"] == "k:1"
    assert "expiresAt" not in client.api_calls[0][2]
    assert "dedupeKey" not in client.api_calls[1][2]


async def test_add_quest_clamps_long_dedupe_key(cuest_new) -> None:
    """M5: keys built from long entity ids are cut to 200 characters, never refused."""
    hass, client, _ = cuest_new
    client.api_result = (201, {"id": "q1", "title": "A"})
    for key in ("  " + "k" * 250 + "  ", "k" * 200, "k" * 201):
        await hass.services.async_call(DOMAIN, "add_quest", {"title": "A", "dedupe_key": key}, blocking=True)
    assert [c[2]["dedupeKey"] for c in client.api_calls] == ["k" * 200] * 3
    # A key cut right after a space keeps no trailing space.
    await hass.services.async_call(
        DOMAIN, "add_quest", {"title": "A", "dedupe_key": "k" * 199 + " tail"}, blocking=True
    )
    assert client.api_calls[-1][2]["dedupeKey"] == "k" * 199


async def test_complete_trims_dedupe_key(cuest) -> None:
    hass, client, _ = cuest
    await _setup_keys(hass, client)
    await hass.services.async_call(DOMAIN, "complete_quest", {"dedupe_key": " laundry:w:1 "}, blocking=True)
    assert client.api_calls[0][1] == "/api/quests/k3/done"


async def test_add_quest_without_id_in_body_fails(cuest_new) -> None:
    hass, client, _ = cuest_new
    client.api_result = (201, {})
    with pytest.raises(HomeAssistantError) as err:
        await hass.services.async_call(DOMAIN, "add_quest", {"title": "A"}, blocking=True)
    assert err.value.translation_key == "action_failed"


def test_new_strings_are_kind() -> None:
    bad = re.compile(r"\b(overdue|late|failed|missed|penalty|broken|dead|offline|error|fault)\b", re.I)
    base = Path(__file__).parents[1] / "custom_components" / "cuest"
    strings = json.loads((base / "strings.json").read_text())
    assert strings == json.loads((base / "translations/en.json").read_text())
    assert (base / "strings.json").read_text() == (base / "translations/en.json").read_text()
    texts = [e["message"] for e in strings["exceptions"].values()]
    for svc in strings["services"].values():
        texts += [svc["name"], svc["description"]]
        for f in svc["fields"].values():
            texts += [f["name"], f["description"]]
    assert "add_quest" in strings["services"]
    assert {"invalid_quest", "expires_in_past", "server_too_old"} <= set(strings["exceptions"])
    for t in texts:
        assert not bad.search(t), t
        assert not any(
            0x1F000 <= ord(c) <= 0x1FAFF or 0x2600 <= ord(c) <= 0x27BF or ord(c) == 0xFE0F
            for c in t
        ), t


def test_every_service_has_strings_for_all_fields() -> None:
    base = Path(__file__).parents[1] / "custom_components" / "cuest"
    yaml_services = yaml.safe_load((base / "services.yaml").read_text())
    strings = json.loads((base / "strings.json").read_text())["services"]
    for name, svc in yaml_services.items():
        assert name in strings, name
        assert strings[name]["name"] and strings[name]["description"], name
        assert set(strings[name]["fields"]) == set(svc["fields"]), name
