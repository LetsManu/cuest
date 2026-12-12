"""Tests for setting up and unloading the Cuest integration."""

from unittest.mock import AsyncMock, MagicMock, patch

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.cuest.const import CONF_SECRET, CONF_URL, DOMAIN


async def test_setup_and_unload_entry(hass: HomeAssistant) -> None:
    entry = MockConfigEntry(
        domain=DOMAIN,
        data={CONF_URL: "http://cuest.local:8080", CONF_SECRET: "s3cret"},
    )
    entry.add_to_hass(hass)

    with patch("custom_components.cuest.CuestClient") as client_cls:
        client = MagicMock()
        client.start = AsyncMock()
        client.stop = AsyncMock()
        client_cls.return_value = client

        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
        assert entry.state is ConfigEntryState.LOADED
        client_cls.assert_called_once_with(hass, "http://cuest.local:8080", "s3cret")
        client.start.assert_awaited_once()
        assert hass.data[DOMAIN][entry.entry_id]["client"] is client

        assert await hass.config_entries.async_unload(entry.entry_id)
        await hass.async_block_till_done()
        client.stop.assert_awaited_once()
        assert entry.state is ConfigEntryState.NOT_LOADED
        assert DOMAIN not in hass.data


async def test_fanfare_served_without_auth(cuest, hass_client_no_auth) -> None:
    client = await hass_client_no_auth()
    resp = await client.get("/cuest/fanfare.wav")
    assert resp.status == 200
    assert (await resp.read())[:4] == b"RIFF"


async def test_failed_setup_leaves_no_fanfare_listener(hass: HomeAssistant) -> None:
    """A setup step failing after the fanfare started must not leave its bus listener behind."""
    entry = MockConfigEntry(
        domain=DOMAIN,
        data={CONF_URL: "http://cuest.local:8080", CONF_SECRET: "s3cret"},
    )
    entry.add_to_hass(hass)
    before = hass.bus.async_listeners().get("cuest_quest_done", 0)
    with (
        patch("custom_components.cuest.CuestClient"),
        patch(
            "custom_components.cuest.Forwarder.async_start",
            AsyncMock(side_effect=RuntimeError("boom")),
        ),
    ):
        assert not await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
    assert hass.bus.async_listeners().get("cuest_quest_done", 0) == before


async def test_doorbell_served_without_auth(cuest, hass_client_no_auth) -> None:
    from custom_components.cuest import DOORBELL_URL

    assert DOORBELL_URL == "/cuest/doorbell.wav"
    client = await hass_client_no_auth()
    resp = await client.get("/cuest/doorbell.wav")
    assert resp.status == 200
    assert (await resp.read())[:4] == b"RIFF"
