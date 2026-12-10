"""The cuest.complete_quest and cuest.start_quest services."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.core import HomeAssistant, ServiceCall, SupportsResponse
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.util import dt as dt_util

from .const import (
    DOMAIN,
    SERVICE_ADD_QUEST,
    SERVICE_BARD_PLAY,
    SERVICE_COMPLETE_QUEST,
    SERVICE_START_QUEST,
)
from .bard import BardRunner
from .coordinator import CuestData

TITLE_MAX = 120
DEDUPE_KEY_MAX = 200


def _unset_ok(validator: Any) -> vol.Any:
    """Blueprints pass "" for an input left empty: treat it as unset."""
    return vol.Any(vol.All(cv.string, str.strip, vol.Length(max=0)), validator)


def _clamp_title(value: Any) -> str:
    """Trim and cut to 120 characters (clamp, never reject: blueprint wording is free text)."""
    title = cv.string(value).strip()[:TITLE_MAX].strip()
    if not title:
        raise vol.Invalid("title must not be empty")
    return title


def _clamp_key(value: Any) -> str:
    """Trim and cut to 200 characters (keys embed entity ids, which can be long)."""
    key = cv.string(value).strip()[:DEDUPE_KEY_MAX].strip()
    if not key:
        raise vol.Invalid("dedupe_key must not be empty")
    return key


SERVICE_SCHEMA = vol.Schema(
    {
        vol.Optional("quest_id"): cv.string,
        vol.Optional("dedupe_key"): vol.All(cv.string, str.strip),
        vol.Optional("template_title"): cv.string,
        vol.Optional("person"): _unset_ok(cv.entity_domain("person")),
    }
)

ADD_SCHEMA = vol.Schema(
    {
        vol.Required("title"): _clamp_title,
        vol.Optional("minutes", default=5): vol.All(vol.Coerce(int), vol.Range(min=1, max=240)),
        vol.Optional("xp", default=20): vol.All(vol.Coerce(int), vol.Range(min=0, max=200)),
        vol.Optional("energy", default="low"): vol.In(["low", "medium", "high"]),
        vol.Optional("dedupe_key"): _unset_ok(_clamp_key),
        vol.Optional("expires"): _unset_ok(cv.datetime),
    }
)


BARD_SCHEMA = vol.Schema(
    {
        vol.Required("player"): cv.entity_domain("media_player"),
        vol.Optional("media_id"): _unset_ok(cv.string),
        vol.Optional("media_type", default="playlist"): cv.string,
        vol.Optional("media_name"): _unset_ok(cv.string),
        vol.Optional("wake"): cv.entity_ids,
        vol.Optional("timeout", default=40): vol.All(
            vol.Coerce(float), vol.Range(min=1, max=300)
        ),
        vol.Optional("transfer_from"): _unset_ok(cv.entity_domain("media_player")),
    }
)


def _data(hass: HomeAssistant) -> CuestData:
    for entry_data in hass.data.get(DOMAIN, {}).values():
        return entry_data["data"]
    raise HomeAssistantError(translation_domain=DOMAIN, translation_key="not_connected")


def _bard(hass: HomeAssistant) -> BardRunner:
    for entry_data in hass.data.get(DOMAIN, {}).values():
        return entry_data["bard"]
    raise HomeAssistantError(translation_domain=DOMAIN, translation_key="not_connected")


async def _bard_play(call: ServiceCall) -> None:
    await _bard(call.hass).async_play(
        player=call.data["player"],
        media_id=call.data.get("media_id") or None,
        media_type=call.data["media_type"],
        media_name=call.data.get("media_name") or None,
        wake=call.data.get("wake"),
        timeout=call.data["timeout"],
        transfer_from=call.data.get("transfer_from") or None,
    )


async def _run(call: ServiceCall, action: str) -> None:
    data = _data(call.hass)
    quest = None
    if quest_id := call.data.get("quest_id"):
        quest = data.find_quest(quest_id)
    elif key := call.data.get("dedupe_key"):
        quest = data.quest_by_key(key)
    elif title := call.data.get("template_title"):
        quest = data.newest_quest_by_title(title)
    if quest is None:
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="quest_not_found"
        )
    if person := call.data.get("person"):
        player = data.player_for_person(person)
    else:
        player = data.player_for_user(call.context.user_id)
    if player is None:
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="no_player"
        )
    status = await data.async_quest_action(action, quest["id"], player["id"])
    if status == 404:
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="quest_not_found"
        )
    if status >= 400 and status != 409:
        raise HomeAssistantError(
            translation_domain=DOMAIN, translation_key="action_failed"
        )


async def _add(call: ServiceCall) -> dict[str, Any]:
    data = _data(call.hass)
    if not data.stats:
        # A server without stats (before Plan 6) drops dedupeKey and
        # expiresAt, so every call would make a new quest. Before the first
        # snapshot we cannot tell yet.
        raise HomeAssistantError(
            translation_domain=DOMAIN,
            translation_key="server_too_old" if data.snapshot_received else "not_connected",
        )
    body: dict[str, Any] = {
        "title": call.data["title"],
        "minutes": call.data["minutes"],
        "xp": call.data["xp"],
        "energy": call.data["energy"],
    }
    if key := call.data.get("dedupe_key"):
        body["dedupeKey"] = key
    if expires := call.data.get("expires"):
        when = dt_util.as_utc(expires)
        if when <= dt_util.utcnow():
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="expires_in_past"
            )
        body["expiresAt"] = when.isoformat()
    status, result = await data.async_add_quest(body)
    if status == 400:
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="invalid_quest"
        )
    if status >= 400:
        raise HomeAssistantError(
            translation_domain=DOMAIN, translation_key="action_failed"
        )
    result = result if isinstance(result, dict) else {}
    if not result.get("id"):
        raise HomeAssistantError(
            translation_domain=DOMAIN, translation_key="action_failed"
        )
    return {
        "quest_id": result["id"],
        "title": result.get("title", body["title"]),
        "created": status == 201,
    }


def async_register_services(hass: HomeAssistant) -> None:
    """Register once per Home Assistant."""
    if hass.services.has_service(DOMAIN, SERVICE_COMPLETE_QUEST):
        return

    async def complete(call: ServiceCall) -> None:
        await _run(call, "done")

    async def start(call: ServiceCall) -> None:
        await _run(call, "start")

    hass.services.async_register(DOMAIN, SERVICE_COMPLETE_QUEST, complete, SERVICE_SCHEMA)
    hass.services.async_register(DOMAIN, SERVICE_START_QUEST, start, SERVICE_SCHEMA)
    hass.services.async_register(
        DOMAIN, SERVICE_ADD_QUEST, _add, ADD_SCHEMA,
        supports_response=SupportsResponse.OPTIONAL,
    )
    hass.services.async_register(DOMAIN, SERVICE_BARD_PLAY, _bard_play, BARD_SCHEMA)


def async_remove_services(hass: HomeAssistant) -> None:
    hass.services.async_remove(DOMAIN, SERVICE_COMPLETE_QUEST)
    hass.services.async_remove(DOMAIN, SERVICE_START_QUEST)
    hass.services.async_remove(DOMAIN, SERVICE_ADD_QUEST)
    hass.services.async_remove(DOMAIN, SERVICE_BARD_PLAY)
