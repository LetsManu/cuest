"""The bard: wake a speaker, wait until it is awake, then play via Music Assistant."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from datetime import datetime
from typing import Any

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_call_later, async_track_state_change_event
from homeassistant.util import dt as dt_util

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)

AWAKE_STATES = frozenset({"idle", "on", "playing", "paused", "buffering"})
STATES = ("idle", "waking", "waiting", "starting", "playing", "failed")
IDLE_AFTER = 60
PLAYLIST_LIMIT = 12


async def async_load_playlists(hass: HomeAssistant, runner: BardRunner) -> None:
    """Load the favourite playlists from Music Assistant; any problem leaves an empty list."""
    items: list[dict[str, str]] = []
    ma = next(
        (
            e
            for e in hass.config_entries.async_entries("music_assistant")
            if e.state is ConfigEntryState.LOADED
        ),
        None,
    )
    if ma is not None:
        try:
            response = await hass.services.async_call(
                "music_assistant",
                "get_library",
                {
                    "config_entry_id": ma.entry_id,
                    "media_type": "playlist",
                    "favorite": True,
                    "limit": PLAYLIST_LIMIT,
                },
                blocking=True,
                return_response=True,
            )
            items = [
                {"name": item["name"], "media_id": item["uri"]}
                for item in (response or {}).get("items", [])
            ]
        except Exception as err:  # noqa: BLE001 - playlists are optional
            _LOGGER.warning("Could not load Music Assistant playlists: %s", err)
            items = []
    runner.async_set_playlists(items)


class BardRunner:
    """Runs one wake-and-play job at a time; the newest call wins."""

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass
        self._task: asyncio.Task[None] | None = None
        self._idle_timer: CALLBACK_TYPE | None = None
        self._listeners: list[Callable[[], None]] = []
        self.state = "idle"
        self.attributes: dict[str, Any] = {
            "player": None,
            "media_id": None,
            "media_name": None,
            "step_started": None,
            "error": None,
            "timeout": None,
            "playlists": [],
            "fanfare_at": None,
            "fanfare_title": None,
            "fanfare_xp": None,
        }

    def async_add_listener(self, cb: Callable[[], None]) -> Callable[[], None]:
        self._listeners.append(cb)

        @callback
        def remove() -> None:
            if cb in self._listeners:
                self._listeners.remove(cb)

        return remove

    @callback
    def _notify(self) -> None:
        for cb in list(self._listeners):
            cb()

    @callback
    def _set_state(self, state: str, **attrs: Any) -> None:
        self.state = state
        self.attributes["step_started"] = dt_util.utcnow().isoformat()
        self.attributes.update(attrs)
        self._notify()

    @callback
    def _cancel_idle_timer(self) -> None:
        if self._idle_timer is not None:
            self._idle_timer()
            self._idle_timer = None

    async def async_play(
        self,
        *,
        player: str,
        media_id: str | None,
        media_type: str = "playlist",
        media_name: str | None = None,
        wake: list[str] | None = None,
        timeout: float = 40,
        transfer_from: str | None = None,
    ) -> None:
        """Validate, replace any running job with a new one and return at once."""
        if not media_id and not transfer_from:
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="bard_no_media"
            )
        if (
            self._hass.states.get(player) is None
            and er.async_get(self._hass).async_get(player) is None
        ):
            raise ServiceValidationError(
                translation_domain=DOMAIN,
                translation_key="bard_unknown_player",
                translation_placeholders={"player": player},
            )
        # No await between cancelling and creating the new task: concurrent calls
        # must never leave an orphaned run behind.
        self._cancel_task()
        self._cancel_idle_timer()
        self._set_state(
            "idle",
            player=player,
            media_id=media_id,
            media_name=media_name,
            error=None,
            timeout=timeout,
        )
        self._task = self._hass.async_create_background_task(
            self._run(player, media_id, media_type, wake or [player], timeout, transfer_from),
            f"{DOMAIN} bard {player}",
        )

    @callback
    def _cancel_task(self) -> asyncio.Task[None] | None:
        task, self._task = self._task, None
        if task is not None and not task.done():
            task.cancel()
            return task
        return None

    async def _run(
        self,
        player: str,
        media_id: str | None,
        media_type: str,
        wake: list[str],
        timeout: float,
        transfer_from: str | None,
    ) -> None:
        hass = self._hass
        try:
            try:
                async with asyncio.timeout(timeout):
                    if not self._awake(player):
                        self._set_state("waking")
                        for entity_id in wake:
                            await self._turn_on(entity_id)
                        self._set_state("waiting")
                        await self._wait_awake(player)
            except TimeoutError:
                _LOGGER.warning("%s did not wake within %s s", player, timeout)
                self._set_state("failed", error="timeout")
                return
            self._set_state("starting")
            if not transfer_from:
                service, data = "play_media", {
                    "entity_id": player,
                    "media_id": media_id,
                    "media_type": media_type,
                }
            else:
                service, data = "transfer_queue", {
                    "entity_id": player,
                    "source_player": transfer_from,
                    "auto_play": True,
                }
            try:
                await hass.services.async_call(
                    "music_assistant", service, data, blocking=True
                )
            except Exception:  # noqa: BLE001 - any failure is reported through the sensor
                _LOGGER.exception("Music Assistant %s failed on %s", service, player)
                self._set_state("failed", error="play_failed")
                return
            self._set_state("playing")
            self._idle_timer = async_call_later(hass, IDLE_AFTER, self._back_to_idle)
        except Exception:  # noqa: BLE001 - never leave the sensor stuck mid-run
            _LOGGER.exception("Bard run on %s failed", player)
            self._set_state("failed", error="play_failed")
        finally:
            if self._task is asyncio.current_task():
                self._task = None

    def _awake(self, player: str) -> bool:
        state = self._hass.states.get(player)
        return state is not None and state.state in AWAKE_STATES

    async def _turn_on(self, entity_id: str) -> None:
        domain = entity_id.split(".", 1)[0]
        try:
            await self._hass.services.async_call(
                domain, "turn_on", {"entity_id": entity_id}, blocking=True
            )
        except Exception as err:  # noqa: BLE001 - some entities cannot be turned on
            _LOGGER.warning("Could not turn on %s: %s", entity_id, err)

    async def _wait_awake(self, player: str) -> None:
        woke: asyncio.Future[None] = self._hass.loop.create_future()

        @callback
        def changed(_event: Event) -> None:
            if self._awake(player) and not woke.done():
                woke.set_result(None)

        unsub = async_track_state_change_event(self._hass, [player], changed)
        try:
            if self._awake(player):
                return
            await woke
        finally:
            unsub()

    @callback
    def _back_to_idle(self, _now: datetime) -> None:
        self._idle_timer = None
        if self.state == "playing":
            self.state = "idle"
            self._notify()

    @callback
    def async_set_fanfare(self, title: str, xp: int) -> None:
        self.attributes.update(
            fanfare_at=dt_util.utcnow().isoformat(), fanfare_title=title, fanfare_xp=xp
        )
        self._notify()

    @callback
    def async_set_playlists(self, items: list[dict]) -> None:
        self.attributes["playlists"] = list(items)
        self._notify()

    async def async_stop(self) -> None:
        self._cancel_idle_timer()
        if (task := self._cancel_task()) is not None:
            await asyncio.wait([task])
