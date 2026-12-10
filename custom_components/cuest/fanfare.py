"""The quest-done fanfare: a banner for the Cuest page and a sound on playing speakers."""

from __future__ import annotations

import logging
import time
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.network import NoURLAvailableError, get_url

from .bard import BardRunner
from .const import CONF_FANFARE, EVENT_QUEST_DONE

_LOGGER = logging.getLogger(__name__)

FANFARE_URL = "/cuest/fanfare.wav"
MIN_GAP = 5.0
# Music Assistant's player types for group players; their members play (and announce) themselves.
GROUP_TYPES = frozenset({"group", "sync_group"})


class Fanfare:
    """Sets the bard banner on every finished quest and, if wanted, plays a sound."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, runner: BardRunner) -> None:
        self._hass = hass
        self._entry = entry
        self._runner = runner
        self._unsub: CALLBACK_TYPE | None = None
        self._last_sound: float | None = None
        self._warned_no_url = False

    @callback
    def async_start(self) -> None:
        self._unsub = self._hass.bus.async_listen(EVENT_QUEST_DONE, self._on_done)

    @callback
    def async_stop(self) -> None:
        if self._unsub is not None:
            self._unsub()
            self._unsub = None

    @callback
    def _on_done(self, event: Event) -> None:
        data: dict[str, Any] = event.data
        self._runner.async_set_fanfare(str(data.get("title") or ""), int(data.get("xp") or 0))
        if not self._entry.options.get(CONF_FANFARE, True):
            return
        now = time.monotonic()
        if self._last_sound is not None and now - self._last_sound < MIN_GAP:
            return
        players = self._playing_players()
        if not players:
            return
        try:
            url = get_url(self._hass, prefer_external=False) + FANFARE_URL
        except NoURLAvailableError:
            if not self._warned_no_url:
                self._warned_no_url = True
                _LOGGER.warning("No URL available for the fanfare sound; set an internal URL")
            return
        self._last_sound = now
        self._hass.async_create_background_task(
            self._play(players, url), "cuest fanfare sound"
        )

    def _playing_players(self) -> list[str]:
        """Music Assistant speakers that are already playing; never wakes anything.

        Group players are left out: their members are playing too and get the sound themselves.
        """
        return [
            entry.entity_id
            for entry in er.async_get(self._hass).entities.values()
            if entry.domain == "media_player"
            and entry.platform == "music_assistant"
            and (state := self._hass.states.get(entry.entity_id)) is not None
            and state.state == "playing"
            and state.attributes.get("mass_player_type") not in GROUP_TYPES
        ]

    async def _play(self, players: list[str], url: str) -> None:
        try:
            await self._hass.services.async_call(
                "music_assistant",
                "play_announcement",
                {"entity_id": players, "url": url, "use_pre_announce": False},
                blocking=True,
            )
        except Exception:  # noqa: BLE001 - a missing sound must never break anything
            _LOGGER.exception("Could not play the fanfare")
