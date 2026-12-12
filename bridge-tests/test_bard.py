"""cuest.bard_play and sensor.cuest_bard."""

import asyncio
import subprocess
import sys
import wave
from datetime import timedelta
from pathlib import Path

import pytest

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import SupportsResponse
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.network import NoURLAvailableError
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

from homeassistant.core_config import async_process_ha_core_config
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_fire_time_changed,
)

from custom_components.cuest.bard import async_load_playlists
from custom_components.cuest.fanfare import FANFARE_URL

PLAYER = "media_player.kitchen"
TV = "media_player.tv_st"


class Calls:
    def __init__(self):
        self.play = []
        self.transfer = []
        self.turn_on = []
        self.turn_on_error = None
        self.play_error = None


@pytest.fixture
def calls(cuest):
    hass, _client, _entry = cuest
    rec = Calls()

    async def play(call):
        if rec.play_error:
            raise rec.play_error
        rec.play.append(dict(call.data))

    async def transfer(call):
        rec.transfer.append(dict(call.data))

    async def turn_on(call):
        rec.turn_on.append(call.data["entity_id"])
        if rec.turn_on_error:
            raise rec.turn_on_error

    hass.services.async_register("music_assistant", "play_media", play)
    hass.services.async_register("music_assistant", "transfer_queue", transfer)
    hass.services.async_register("media_player", "turn_on", turn_on)
    return rec


async def settle(hass):
    """The run is a background task: block_till_done does not wait for it, so yield to it."""
    for _ in range(5):
        await hass.async_block_till_done()
        await asyncio.sleep(0)


async def bard(hass, **data):
    data.setdefault("player", PLAYER)
    await hass.services.async_call("cuest", "bard_play", data, blocking=True)
    await settle(hass)


def sensor(hass):
    return hass.states.get("sensor.cuest_bard")


async def test_awake_player_plays_at_once(cuest, calls):
    hass, _, _ = cuest
    hass.states.async_set(PLAYER, "idle")
    await bard(hass, media_id="lib://1", media_name="Abend")
    assert calls.play == [
        {"entity_id": PLAYER, "media_id": "lib://1", "media_type": "playlist"}
    ]
    assert calls.turn_on == []
    s = sensor(hass)
    assert s.state == "playing"
    assert s.attributes["player"] == PLAYER
    assert s.attributes["media_id"] == "lib://1"
    assert s.attributes["media_name"] == "Abend"
    assert s.attributes["error"] is None


async def test_sleeping_player_wakes_then_plays(cuest, calls):
    hass, _, _ = cuest
    hass.states.async_set(PLAYER, "unavailable")
    await bard(hass, media_id="lib://1", wake=[TV])
    assert calls.turn_on == [TV, PLAYER]
    assert sensor(hass).state == "waiting"
    assert calls.play == []
    hass.states.async_set(PLAYER, "on")
    await settle(hass)
    assert len(calls.play) == 1
    assert sensor(hass).state == "playing"


async def test_wake_entity_then_reachable_but_off_player_plays(cuest, calls):
    """Music Assistant reports a reachable, unpowered player as off: that is ready, play powers it on."""
    hass, _, _ = cuest
    hass.states.async_set(PLAYER, "unavailable")
    await bard(hass, media_id="lib://1", wake=[TV])
    assert calls.turn_on == [TV, PLAYER]
    assert sensor(hass).state == "waiting"
    hass.states.async_set(PLAYER, "off")
    await settle(hass)
    assert calls.play == [
        {"entity_id": PLAYER, "media_id": "lib://1", "media_type": "playlist"}
    ]
    s = sensor(hass)
    assert s.state == "playing"
    assert s.attributes["error"] is None
    assert s.attributes["woke"] is True


async def test_wake_list_with_player_has_no_duplicate(cuest, calls):
    hass, _, _ = cuest
    hass.states.async_set(PLAYER, "unavailable")
    await bard(hass, media_id="lib://1", wake=[PLAYER, TV])
    assert calls.turn_on == [PLAYER, TV]


async def test_wake_defaults_to_player(cuest, calls):
    hass, _, _ = cuest
    hass.states.async_set(PLAYER, "off")
    await bard(hass, media_id="lib://1", timeout=1)
    assert calls.turn_on == [PLAYER]
    assert len(calls.play) == 1
    assert sensor(hass).state == "playing"
    assert sensor(hass).attributes["woke"] is True


async def test_unknown_player_is_not_ready(cuest, calls):
    hass, _, _ = cuest
    hass.states.async_set(PLAYER, "unknown")
    await bard(hass, media_id="lib://1")
    assert calls.turn_on == [PLAYER]
    assert sensor(hass).state == "waiting"
    assert calls.play == []


async def test_awake_run_did_not_wake_and_reports_media_type(cuest, calls):
    hass, _, _ = cuest
    hass.states.async_set(PLAYER, "idle")
    await bard(hass, media_id="lib://a", media_type="album")
    assert calls.play == [{"entity_id": PLAYER, "media_id": "lib://a", "media_type": "album"}]
    a = sensor(hass).attributes
    assert a["woke"] is False
    assert a["media_type"] == "album"


async def test_turn_on_error_ignored(cuest, calls):
    hass, _, _ = cuest
    calls.turn_on_error = RuntimeError("no")
    hass.states.async_set(PLAYER, "unavailable")
    await bard(hass, media_id="lib://1")
    assert sensor(hass).state == "waiting"
    hass.states.async_set(PLAYER, "on")
    await settle(hass)
    assert len(calls.play) == 1
    assert sensor(hass).state == "playing"


async def test_timeout_fails(cuest, calls):
    hass, _, _ = cuest
    hass.states.async_set(PLAYER, "unavailable")
    await bard(hass, media_id="lib://1", wake=[TV], timeout=1)
    assert calls.turn_on == [TV, PLAYER]
    assert sensor(hass).state == "waiting"
    await asyncio.sleep(1.2)
    await settle(hass)
    s = sensor(hass)
    assert s.state == "failed"
    assert s.attributes["error"] == "timeout"
    assert s.attributes["timeout"] == 1
    assert calls.play == []


async def test_play_failed(cuest, calls):
    hass, _, _ = cuest
    calls.play_error = RuntimeError("boom")
    hass.states.async_set(PLAYER, "idle")
    await bard(hass, media_id="lib://1")
    s = sensor(hass)
    assert s.state == "failed"
    assert s.attributes["error"] == "play_failed"


async def test_newest_call_wins(cuest, calls):
    hass, _, _ = cuest
    other = "media_player.bedroom"
    hass.states.async_set(PLAYER, "unavailable")
    hass.states.async_set(other, "idle")
    await bard(hass, media_id="lib://a")
    await bard(hass, player=other, media_id="lib://b")
    hass.states.async_set(PLAYER, "on")
    await settle(hass)
    assert [c["entity_id"] for c in calls.play] == [other]
    assert sensor(hass).attributes["player"] == other


async def test_transfer_from(cuest, calls):
    hass, _, _ = cuest
    hass.states.async_set(PLAYER, "idle")
    await bard(hass, transfer_from="media_player.a")
    assert calls.transfer == [
        {"entity_id": PLAYER, "source_player": "media_player.a", "auto_play": True}
    ]
    assert calls.play == []
    assert sensor(hass).state == "playing"


async def test_bad_input_raises(cuest, calls):
    hass, _, _ = cuest
    with pytest.raises(ServiceValidationError):
        await bard(hass, player="media_player.nope", media_id="x")
    hass.states.async_set(PLAYER, "idle")
    with pytest.raises(ServiceValidationError):
        await bard(hass)


async def test_playing_returns_to_idle(cuest, calls):
    hass, _, _ = cuest
    hass.states.async_set(PLAYER, "idle")
    await bard(hass, media_id="lib://1")
    assert sensor(hass).state == "playing"
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=61))
    await hass.async_block_till_done()
    assert sensor(hass).state == "idle"


async def test_failed_does_not_reset_on_time(cuest, calls):
    hass, _, _ = cuest
    calls.play_error = RuntimeError("boom")
    hass.states.async_set(PLAYER, "idle")
    await bard(hass, media_id="lib://1")
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=61))
    await hass.async_block_till_done()
    assert sensor(hass).state == "failed"


async def test_sensor_unique_id(cuest):
    hass, _, entry = cuest
    reg = er.async_get(hass)
    assert reg.async_get("sensor.cuest_bard").unique_id == f"{entry.entry_id}_bard"


async def test_concurrent_calls_latest_wins(cuest, calls):
    hass, _, _ = cuest
    other = "media_player.bedroom"
    hass.states.async_set(PLAYER, "unavailable")
    hass.states.async_set(other, "unavailable")
    await asyncio.gather(
        hass.services.async_call(
            "cuest", "bard_play", {"player": PLAYER, "media_id": "lib://a"}, blocking=True
        ),
        hass.services.async_call(
            "cuest", "bard_play", {"player": other, "media_id": "lib://b"}, blocking=True
        ),
    )
    await settle(hass)
    hass.states.async_set(PLAYER, "on")
    hass.states.async_set(other, "on")
    await settle(hass)
    assert len(calls.play) == 1
    assert sensor(hass).attributes["player"] == calls.play[0]["entity_id"]


async def test_transfer_from_beats_media_id(cuest, calls):
    hass, _, _ = cuest
    hass.states.async_set(PLAYER, "idle")
    await bard(hass, media_id="lib://1", media_name="Abend", transfer_from="media_player.a")
    assert len(calls.transfer) == 1
    assert calls.play == []
    assert sensor(hass).attributes["media_id"] == "lib://1"
    assert sensor(hass).attributes["media_name"] == "Abend"


async def test_unexpected_error_fails(cuest, calls, monkeypatch):
    hass, _, _ = cuest
    runner = hass.data["cuest"][cuest[2].entry_id]["bard"]

    async def boom(_entity_id):
        raise RuntimeError("wake exploded")

    monkeypatch.setattr(runner, "_turn_on", boom)
    hass.states.async_set(PLAYER, "unavailable")
    await bard(hass, media_id="lib://1")
    s = sensor(hass)
    assert s.state == "failed"
    assert s.attributes["error"] == "play_failed"


# ---- playlists ----

ROOT = Path(__file__).resolve().parents[1]


def _runner(cuest):
    hass, _, entry = cuest
    return hass.data["cuest"][entry.entry_id]["bard"]


@pytest.fixture
def ma_entry(cuest):
    """A loaded Music Assistant entry; set back to not loaded so teardown never unloads it."""
    hass, _, _ = cuest
    ma = MockConfigEntry(domain="music_assistant")
    ma.add_to_hass(hass)
    ma.mock_state(hass, ConfigEntryState.LOADED)
    yield ma
    ma.mock_state(hass, ConfigEntryState.NOT_LOADED)


async def test_playlists_loaded(cuest, ma_entry):
    hass, _, _ = cuest
    ma = ma_entry
    seen = []

    async def get_library(call):
        seen.append(dict(call.data))
        return {"items": [{"name": "Abend", "uri": "library://playlist/1", "x": 1}]}

    hass.services.async_register(
        "music_assistant", "get_library", get_library,
        supports_response=SupportsResponse.ONLY,
    )
    await async_load_playlists(hass, _runner(cuest))
    assert sensor(hass).attributes["playlists"] == [
        {"name": "Abend", "media_id": "library://playlist/1"}
    ]
    assert seen == [
        {
            "config_entry_id": ma.entry_id,
            "media_type": "playlist",
            "favorite": True,
            "limit": 12,
        }
    ]


async def test_playlists_without_ma(cuest):
    hass, _, _ = cuest
    runner = _runner(cuest)
    runner.async_set_playlists([{"name": "old", "media_id": "x"}])
    await async_load_playlists(hass, runner)
    assert sensor(hass).attributes["playlists"] == []


async def test_playlists_retry_until_music_assistant_loads(cuest):
    """After a reboot Music Assistant may load after Cuest: try again each minute, not in 30 minutes."""
    hass, _, _ = cuest
    assert sensor(hass).attributes["playlists"] == []
    ma = MockConfigEntry(domain="music_assistant")
    ma.add_to_hass(hass)
    ma.mock_state(hass, ConfigEntryState.LOADED)

    async def get_library(call):
        return {"items": [{"name": "Abend", "uri": "library://playlist/1"}]}

    hass.services.async_register(
        "music_assistant", "get_library", get_library,
        supports_response=SupportsResponse.ONLY,
    )
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=61))
    await settle(hass)
    assert sensor(hass).attributes["playlists"] == [
        {"name": "Abend", "media_id": "library://playlist/1"}
    ]
    ma.mock_state(hass, ConfigEntryState.NOT_LOADED)


async def test_playlist_retries_are_bounded(cuest, ma_entry):
    hass, _, _ = cuest
    seen = []

    async def get_library(call):
        seen.append(1)
        raise RuntimeError("ma starting")

    hass.services.async_register(
        "music_assistant", "get_library", get_library,
        supports_response=SupportsResponse.ONLY,
    )
    for _ in range(14):
        async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=61))
        await settle(hass)
    assert len(seen) == 10


async def test_playlists_call_fails(cuest, ma_entry, caplog):
    hass, _, _ = cuest

    async def get_library(call):
        raise RuntimeError("ma down")

    hass.services.async_register(
        "music_assistant", "get_library", get_library,
        supports_response=SupportsResponse.ONLY,
    )
    runner = _runner(cuest)
    runner.async_set_playlists([{"name": "old", "media_id": "x"}])
    await async_load_playlists(hass, runner)
    assert sensor(hass).attributes["playlists"] == []
    assert "playlists" in caplog.text


# ---- fanfare ----


@pytest.fixture
def sounds(cuest):
    hass, _, _ = cuest
    seen = []

    async def announce(call):
        seen.append(dict(call.data))

    hass.services.async_register("music_assistant", "play_announcement", announce)
    return seen


def _ma_players(hass, **states):
    reg = er.async_get(hass)
    for name, state in states.items():
        reg.async_get_or_create(
            "media_player", "music_assistant", f"uid-{name}", suggested_object_id=name
        )
        hass.states.async_set(f"media_player.{name}", state)


async def _url(hass):
    await async_process_ha_core_config(hass, {"internal_url": "http://ha.local:8123"})


async def _done(hass, title="Wäsche", xp=15):
    hass.bus.async_fire(
        "cuest_quest_done",
        {
            "quest_id": "q1", "title": title, "player_id": "p1",
            "player_name": "Ada", "xp": xp, "gold": 2, "dedupe_key": "k",
        },
    )
    await settle(hass)


async def test_fanfare_on_playing_players(cuest, sounds):
    hass, _, _ = cuest
    await _url(hass)
    _ma_players(hass, kitchen="playing", bedroom="paused")
    await _done(hass)
    assert sounds == [
        {
            "entity_id": ["media_player.kitchen"],
            "url": "http://ha.local:8123/cuest/fanfare.wav",
            "use_pre_announce": False,
        }
    ]
    a = sensor(hass).attributes
    assert a["fanfare_title"] == "Wäsche"
    assert a["fanfare_xp"] == 15
    assert a["fanfare_at"]


async def test_fanfare_skips_playing_groups(cuest, sounds):
    """A playing group's members play too: announce on the members only, so it sounds once."""
    hass, _, _ = cuest
    await _url(hass)
    _ma_players(hass, kitchen="playing", everywhere="playing")
    hass.states.async_set(
        "media_player.everywhere",
        "playing",
        {"mass_player_type": "group", "group_members": ["media_player.kitchen"]},
    )
    hass.states.async_set(
        "media_player.kitchen",
        "playing",
        {"mass_player_type": "player", "group_members": []},
    )
    await _done(hass)
    assert [s["entity_id"] for s in sounds] == [["media_player.kitchen"]]


async def test_fanfare_debounce(cuest, sounds):
    hass, _, _ = cuest
    await _url(hass)
    _ma_players(hass, kitchen="playing")
    await _done(hass, "Eins")
    await _done(hass, "Zwei", xp=7)
    assert len(sounds) == 1
    assert sensor(hass).attributes["fanfare_title"] == "Zwei"
    assert sensor(hass).attributes["fanfare_xp"] == 7


async def test_fanfare_nothing_playing(cuest, sounds):
    hass, _, _ = cuest
    await _url(hass)
    _ma_players(hass, kitchen="idle", bedroom="off")
    await _done(hass)
    assert sounds == []
    assert sensor(hass).attributes["fanfare_title"] == "Wäsche"


async def test_fanfare_no_url(cuest, sounds, caplog, monkeypatch):
    hass, _, _ = cuest

    def no_url(*_args, **_kwargs):
        raise NoURLAvailableError

    monkeypatch.setattr("custom_components.cuest.fanfare.get_url", no_url)
    _ma_players(hass, kitchen="playing")
    await _done(hass, "Eins")
    await _done(hass, "Zwei")
    assert sounds == []
    assert sensor(hass).attributes["fanfare_title"] == "Zwei"
    assert caplog.text.count("fanfare") >= 1
    assert sum("No URL" in r.message for r in caplog.records) == 1


async def test_fanfare_option_off(cuest, sounds):
    hass, _, entry = cuest
    await _url(hass)
    _ma_players(hass, kitchen="playing")
    hass.config_entries.async_update_entry(entry, options={"fanfare": False})
    await _done(hass)
    assert sounds == []
    assert sensor(hass).attributes["fanfare_title"] == "Wäsche"


def test_fanfare_wav(tmp_path):
    path = ROOT / "custom_components/cuest/frontend/fanfare.wav"
    assert path.stat().st_size < 100_000
    with wave.open(str(path)) as w:
        assert w.getnchannels() == 1
        assert w.getframerate() == 22050
        assert w.getsampwidth() == 2
        assert 2 <= w.getnframes() / w.getframerate() <= 3
    out = tmp_path / "again.wav"
    subprocess.run(
        [sys.executable, str(ROOT / "tools/make_fanfare.py"), str(out)], check=True
    )
    assert out.read_bytes() == path.read_bytes()


def test_fanfare_url_constant():
    assert FANFARE_URL == "/cuest/fanfare.wav"


def test_playlists_are_not_recorded():
    from custom_components.cuest.sensor import CuestBardSensor

    assert "playlists" in CuestBardSensor._unrecorded_attributes


def test_doorbell_wav(tmp_path):
    path = ROOT / "custom_components/cuest/frontend/doorbell.wav"
    with wave.open(str(path)) as w:
        assert (w.getnchannels(), w.getsampwidth(), w.getframerate()) == (1, 2, 22050)
        assert 1.2 <= w.getnframes() / w.getframerate() <= 2.0
    out = tmp_path / "d.wav"
    subprocess.run(
        [sys.executable, str(ROOT / "tools/make_doorbell.py"), str(out)], check=True
    )
    assert out.read_bytes() == path.read_bytes()  # deterministic, committed file is current
