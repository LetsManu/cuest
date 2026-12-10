"""cuest.bard_play and sensor.cuest_bard."""

import asyncio
from datetime import timedelta

import pytest

from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

from pytest_homeassistant_custom_component.common import async_fire_time_changed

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
    assert calls.turn_on == [TV]
    assert sensor(hass).state == "waiting"
    assert calls.play == []
    hass.states.async_set(PLAYER, "on")
    await settle(hass)
    assert len(calls.play) == 1
    assert sensor(hass).state == "playing"


async def test_wake_defaults_to_player(cuest, calls):
    hass, _, _ = cuest
    hass.states.async_set(PLAYER, "off")
    await bard(hass, media_id="lib://1")
    assert calls.turn_on == [PLAYER]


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
    await bard(hass, media_id="lib://1", timeout=1)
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
