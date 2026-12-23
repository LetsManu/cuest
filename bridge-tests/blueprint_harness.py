"""Shared helpers for the Cuest blueprint tests.

Blueprints are loaded through Home Assistant's own blueprint schema and
automation config validation, then run as real automations against mocked
services (phones, Cuest, calendars).
"""

from __future__ import annotations

import asyncio
import datetime as dt
import logging
import shutil
from pathlib import Path
from typing import Any
from unittest.mock import patch
from urllib.parse import quote

import voluptuous as vol
from homeassistant.components.calendar import CalendarEntity, CalendarEvent
from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import EVENT_CALL_SERVICE, EVENT_HOMEASSISTANT_STARTED
from homeassistant.core import (
    Context,
    CoreState,
    Event,
    HomeAssistant,
    ServiceCall,
    SupportsResponse,
    callback,
)
from homeassistant.helpers import device_registry as dr
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util, slugify
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    MockModule,
    MockPlatform,
    async_fire_time_changed,
    async_mock_service,
    mock_integration,
    mock_platform,
)

from custom_components.cuest.services import ADD_SCHEMA, SERVICE_SCHEMA

BLUEPRINT_DIR = Path(__file__).parents[1] / "blueprints" / "automation" / "cuest"
DOCS = Path(__file__).parents[1] / "docs" / "automations.md"
SOURCE_URL = "https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/{}"
MIN_VERSION = "2024.10.0"
TZ = "Europe/Vienna"
CUEST_SENSOR = "sensor.cuest_open_quests"
NOTIFY_ACTION_EVENT = "mobile_app_notification_action"

# Per blueprint file: inputs for the validation test. "minimal" holds the
# required inputs only, "full" every input. Each blueprint task adds its entry.
EXAMPLES: dict[str, dict[str, dict]] = {
    "waste_pickup_reminder.yaml": {
        "minimal": {"calendar": "calendar.muell"},
        "full": {
            "calendar": "calendar.muell",
            "include_types": ["Restmüll", "Biotonne", "Papiertonne", "Gelber Sack"],
            "evening_time": "18:00:00",
            "morning_reminder": True,
            "morning_time": "07:30:00",
            "keep_days": 2,
            "notify_devices": ["0123456789abcdef0123456789abcdef"],
            "quiet_start": "22:00:00",
            "quiet_end": "07:00:00",
            "cuest_sensor": CUEST_SENSOR,
            "and_word": "und",
            "evening_title": "Mülltonnen morgen",
            "evening_message": "Morgen: {types}. Heute Abend rausstellen.",
            "morning_title": "Abholung heute",
            "morning_message": "Heute: {types}.",
            "quest_title": "{types} rausstellen",
        },
    },
    "laundry_done_reminder.yaml": {
        "minimal": {"done_entity": "binary_sensor.washer_run_completed"},
        "full": {
            "done_entity": "binary_sensor.washer_run_completed",
            "done_states": ["on", "ende"],
            "door_sensor": "binary_sensor.washer_door",
            "stop_entity": "sensor.laundry_basket",
            "stop_states": ["empty"],
            "repeat_minutes": 30,
            "max_reminders": 3,
            "notify_devices": ["0123456789abcdef0123456789abcdef"],
            "quiet_start": "22:00:00",
            "quiet_end": "07:00:00",
            "cuest_sensor": CUEST_SENSOR,
            "appliance_name": "Waschmaschine",
            "title": "Wäsche ist fertig",
            "first_message": "Die {appliance} ist fertig. Jetzt aufhängen hält sie frisch.",
            "repeat_message": "Die Wäsche wartet noch. Schon 2 Minuten zählen.",
            "quest_title": "Wäsche aufhängen",
            "done_button": "Erledigt",
            "credit_person": "person.you",
        },
    },
    "room_climate.yaml": {
        "minimal": {
            "climates": ["climate.thermostat_schlafzimmer"],
            "target": "input_number.heizung_schlafzimmer",
        },
        "full": {
            "climates": ["climate.thermostat_schlafzimmer"],
            "target": "input_number.heizung_schlafzimmer",
            "rest_band": 1,
            "rest_temperature": 5,
            "room_sensor": ["sensor.schlafzimmer_temperatur"],
            "external_inputs": ["number.thermostat_schlafzimmer_external_temperature_input"],
            "sensor_selects": ["select.thermostat_schlafzimmer_sensor"],
            "eco_switch": ["input_boolean.heizung_eco"],
            "eco_drop": 3,
            "vacation_switch": ["input_boolean.heizung_urlaub"],
            "vacation_temperature": 16,
            "night_hold": "input_number.heizung_schlafzimmer_nacht",
            "night_start": "22:00:00",
            "night_end": "05:30:00",
        },
    },
    "heating_away.yaml": {
        "minimal": {"persons": ["person.manuel"], "eco_switch": "input_boolean.heizung_eco"},
        "full": {
            "persons": ["person.manuel"],
            "eco_switch": "input_boolean.heizung_eco",
            "away_delay": {"hours": 0, "minutes": 15, "seconds": 0},
            "direction": ["sensor.home_nearest_direction_of_travel"],
            "distance": ["sensor.home_nearest_distance"],
            "near_km": 25,
            "settle_minutes": 20,
        },
    },
    "window_open_pause_heating.yaml": {
        "minimal": {
            "windows": ["binary_sensor.schlafzimmer_fenster"],
            "climates": ["climate.schlafzimmer"],
            "room_name": "Schlafzimmer",
        },
        "full": {
            "windows": ["binary_sensor.schlafzimmer_fenster", "binary_sensor.balkontuer"],
            "climates": ["climate.schlafzimmer", "climate.schlafzimmer_2"],
            "room_name": "Schlafzimmer",
            "open_delay": {"hours": 0, "minutes": 1, "seconds": 0},
            "close_delay": {"hours": 0, "minutes": 0, "seconds": 30},
            "pause_mode": "frost",
            "frost_temperature": 7,
            "fallback_hvac_mode": "heat",
            "fallback_temperature": 20,
            "still_open_notify_after": 20,
            "recover_hours": 6,
            "notify_devices": ["0123456789abcdef0123456789abcdef"],
            "quiet_start": "22:00:00",
            "quiet_end": "07:00:00",
            "title": "Fenster offen",
            "message": "Im {room} ist das Fenster offen, die Heizung ruht. Sie heizt wieder, sobald es zu ist.",
        },
    },
    "airing_reminder.yaml": {
        # Both sensors are optional (one of them is needed to ever fire).
        "minimal": {"room_name": "Schlafzimmer"},
        "full": {
            "room_name": "Schlafzimmer",
            "humidity_sensor": "sensor.schlafzimmer_luftfeuchtigkeit",
            "humidity_threshold": 65,
            "co2_sensor": "sensor.schlafzimmer_co2",
            "co2_threshold": 1200,
            "windows": ["binary_sensor.schlafzimmer_fenster"],
            "airing_ok": ["binary_sensor.luften_sinnvoll"],
            "airing_minutes": 5,
            "repeat_minutes": 45,
            "max_reminders": 2,
            "min_hours_between": 6,
            "notify_devices": ["0123456789abcdef0123456789abcdef"],
            "quiet_start": "22:00:00",
            "quiet_end": "07:00:00",
            "cuest_sensor": CUEST_SENSOR,
            "credit_person": "person.you",
            "title": "Frische Luft",
            "first_message": "Die Luft im {room} ist dick ({reading}). 5 Minuten lüften hilft.",
            "repeat_message": "Frische Luft fürs {room}, wann es passt.",
            "quest_title": "{room} 5 Minuten lüften",
        },
    },
    "vacuum_when_away.yaml": {
        "minimal": {"vacuum": "vacuum.saros", "persons": ["person.you"]},
        "full": {
            "vacuum": "vacuum.saros",
            "persons": ["person.you", "person.partner"],
            "away_delay": {"hours": 0, "minutes": 10, "seconds": 0},
            "days": ["mon", "tue", "wed", "thu", "fri", "sat"],
            "weekend_start": "10:00:00",
            "min_hours_between": 20,
            "return_on_arrival": True,
            "notify_devices": ["0123456789abcdef0123456789abcdef"],
            "quiet_start": "22:00:00",
            "quiet_end": "07:00:00",
            "title": "Saugroboter",
            "message": "Der Saugroboter putzt, während ihr weg seid.",
        },
    },
    "vacuum_care.yaml": {
        "minimal": {"vacuum": "vacuum.saros"},
        "full": {
            "vacuum": "vacuum.saros",
            "attention_sensors": [
                "binary_sensor.saros_water_shortage",
                "binary_sensor.saros_dock_dirty_water_box",
            ],
            "consumable_sensors": [
                "sensor.saros_filter_time_left",
                "sensor.saros_main_brush_time_left",
            ],
            "consumable_threshold": 10,
            "notify_devices": ["0123456789abcdef0123456789abcdef"],
            "quiet_start": "22:00:00",
            "quiet_end": "07:00:00",
            "cuest_sensor": CUEST_SENSOR,
            "title": "Saugroboter",
            "message": "{item}: bitte kurz nachsehen.",
            "stuck_message": "Der Saugroboter steckt fest und hätte gern Hilfe.",
            "quest_title": "Saugroboter: {item}",
            "stuck_quest_title": "Rescue the robot vacuum",
        },
    },
    "leaving_home.yaml": {
        "minimal": {"persons": ["person.you"], "lights": ["light.alle_lichter"]},
        "full": {
            "persons": ["person.you", "person.partner"],
            "away_delay": {"hours": 0, "minutes": 5, "seconds": 0},
            "lights": ["light.alle_lichter"],
            "also_off": ["switch.kaffeemaschine", "media_player.wohnzimmer"],
            "windows": ["binary_sensor.kueche_fenster", "binary_sensor.balkontuer"],
            "notify_devices": ["0123456789abcdef0123456789abcdef"],
            "title": "Alle weg",
            "message": "Licht ist aus. Noch offen: {windows}.",
            "and_word": "und",
        },
    },
    "evening_wind_down.yaml": {
        "minimal": {"lights": ["light.wohnzimmer", "light.kueche"]},
        "full": {
            "time": "21:30:00",
            "days": ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
            "persons": ["person.you", "person.partner"],
            "lights": ["light.wohnzimmer", "light.kueche"],
            "brightness_pct": 40,
            "color_temp_kelvin": 2700,
            "transition": 300,
            "scene": "scene.abendlicht",
            "tidy_quest": True,
            "notify_devices": ["0123456789abcdef0123456789abcdef"],
            "quiet_start": "22:00:00",
            "quiet_end": "07:00:00",
            "cuest_sensor": CUEST_SENSOR,
            "title": "Feierabend",
            "message": "Das Licht wird gemütlich. Zeit, runterzufahren.",
            "quest_title": "Kurz aufräumen: 5 Dinge zurück",
        },
    },
    "device_care_digest.yaml": {
        "minimal": {},
        "full": {
            "time": "10:00:00",
            "battery_threshold": 20,
            "max_items": 10,
            "include_problems": True,
            "include_temperatures": True,
            "exclude": ["sensor.iphone_battery_level"],
            "exclude_text": ["macbook", "iphone"],
            "notify_devices": ["0123456789abcdef0123456789abcdef"],
            "quiet_start": "22:00:00",
            "quiet_end": "07:00:00",
            "cuest_sensor": CUEST_SENSOR,
            "title": "Geräte-Pflege",
            "message": "{n} Kleinigkeiten für deine Geräte: {items}.",
            "message_one": "Eine Kleinigkeit für deine Geräte: {items}.",
            "more_items": "und {more} weitere",
            "battery_critical_title": "Batterie von {name} tauschen",
            "battery_low_title": "{name}: Batterie laden oder tauschen",
            "problem_title": "{name} prüfen",
            "temperature_title": "Sensor {name} prüfen",
        },
    },
    "daily_quest_nudge.yaml": {
        "minimal": {"cuest_sensor": CUEST_SENSOR},
        "full": {
            "cuest_sensor": CUEST_SENSOR,
            "morning_time": "08:30:00",
            "skip_when_empty": True,
            "evening_nudge": True,
            "evening_time": "19:30:00",
            "notify_devices": ["0123456789abcdef0123456789abcdef"],
            "quiet_start": "22:00:00",
            "quiet_end": "07:00:00",
            "morning_title": "Quest des Tages",
            "quest_of_day_message": "{quest} bringt heute dreifach XP.",
            "waiting_message": "{n} Quests warten. Such dir eine aus, auch eine kleine.",
            "waiting_one_message": "Eine Quest wartet. Schon ein kleiner Schritt zählt.",
            "empty_message": "Heute wartet nichts. Genieß es.",
            "evening_title": "Eine kleine Quest?",
            "evening_message": "Noch Zeit für eine kleine Quest: {quest}. Schon 2 Minuten zählen.",
        },
    },
    "weekly_recap.yaml": {
        "minimal": {"cuest_sensor": CUEST_SENSOR},
        "full": {
            "cuest_sensor": CUEST_SENSOR,
            "level_sensor": "sensor.cuest_ada_level",
            "weekday": "sun",
            "time": "19:00:00",
            "notify_devices": ["0123456789abcdef0123456789abcdef"],
            "quiet_start": "22:00:00",
            "quiet_end": "07:00:00",
            "title": "Deine Woche",
            "message": "Diese Woche: {quests} Quests und {xp} XP. {hero}",
            "message_one": "Diese Woche: 1 Quest und {xp} XP. {hero}",
            "hero_message": "{name} ist Level {level}.",
            "quiet_message": "Eine ruhige Woche. Ausruhen zählt auch.",
        },
    },
    "smoke_alarm.yaml": {
        "minimal": {"smoke_sensors": ["binary_sensor.feuermelder_rauch"],
                    "lights": ["light.alle_lichter"]},
        "full": {
            "smoke_sensors": ["binary_sensor.feuermelder_rauch", "binary_sensor.keller_co"],
            "lights": ["light.alle_lichter"],
            "media_players": ["media_player.wohnzimmer"],
            "siren": ["siren.flur"],
            "notify_devices": ["0123456789abcdef0123456789abcdef"],
            "title": "Rauchalarm",
            "message": "Rauch: {sensors}. Das Licht ist voll an. Schau nach und bring dich in Sicherheit.",
            "clear_title": "Entwarnung",
            "clear_message": "{sensors}: kein Rauch mehr. Entwarnung.",
            "and_word": "und",
        },
    },
    "doorbell_vibration.yaml": {
        "minimal": {"bell_sensor": "binary_sensor.gong_vibration"},
        "full": {
            "bell_sensor": "binary_sensor.gong_vibration",
            "door_contacts": ["binary_sensor.eingang"],
            "ignore_seconds": 10,
            "cooldown": 30,
            "persons": ["person.ada", "person.ben"],
            "notify_devices": ["0123456789abcdef0123456789abcdef"],
            "speakers": ["media_player.kueche", "media_player.bad"],
            "chime_url": "http://homeassistant.local:8123/cuest/doorbell.wav",
            "chime_volume": 60,
            "quiet_start": "22:00:00",
            "quiet_end": "07:00:00",
            "ring_stamp": "input_datetime.klingel_wohnungstuer",
            "title": "Türklingel",
            "message": "Jemand ist an der Tür.",
            "away_message": "Jemand hat geklingelt, während niemand zu Hause war.",
        },
    },
    "intercom_ring.yaml": {
        "minimal": {"ring_entity": "binary_sensor.opener_ring"},
        "full": {
            "ring_entity": "binary_sensor.opener_ring",
            "door_opener": "lock.opener",
            "open_window": 3,
            "notify_devices": ["0123456789abcdef0123456789abcdef"],
            "speakers": ["media_player.kueche", "media_player.bad"],
            "chime_url": "http://homeassistant.local:8123/cuest/doorbell.wav",
            "chime_volume": 60,
            "quiet_start": "22:00:00",
            "quiet_end": "07:00:00",
            "ring_stamp": "input_datetime.klingel_haustor",
            "title": "Gegensprechanlage",
            "message": "Es klingelt unten.",
            "open_button": "Öffnen",
            "opened_message": "Tür geöffnet.",
            "unreachable_message": "Der Türöffner ist gerade nicht erreichbar.",
            "too_late_message": "Das Klingeln ist schon eine Weile her, die Tür bleibt zu.",
        },
    },
    "front_door_lock.yaml": {
        "minimal": {"lock": "lock.haustuer"},
        "full": {
            "lock": "lock.haustuer",
            "door_contact": "binary_sensor.haustuer_kontakt",
            "persons": ["person.ada", "person.ben"],
            "away_delay": {"hours": 0, "minutes": 10, "seconds": 0},
            "auto_lock_after": {"hours": 0, "minutes": 5, "seconds": 0},
            "lock_on_close": True,
            "lock_on_close_delay": {"hours": 0, "minutes": 0, "seconds": 5},
            "night_time": "23:00:00",
            "notify_devices": ["0123456789abcdef0123456789abcdef"],
            "title": "Haustür",
            "night_message": "Die Haustür ist noch nicht abgesperrt.",
            "away_message": "Alle sind weg und die Haustür ist nicht abgesperrt.",
            "open_message": "Die Haustür steht noch offen.",
            "jammed_message": "Das Schloss der Haustür klemmt. Bitte nachsehen.",
            "lock_button": "Absperren",
            "locked_message": "Haustür abgesperrt.",
            "auto_locked_message": "Niemand ist daheim, die Haustür hat sich selbst abgesperrt.",
            "unreachable_message": "Das Schloss der Haustür ist gerade nicht erreichbar.",
            "unconfirmed_message": "Das Schloss hat nicht bestätigt. Bitte die Tür prüfen.",
        },
    },
    "nfc_complete_quest.yaml": {
        "minimal": {"tag": "dishwasher-tag"},
        "full": {
            "tag": "dishwasher-tag",
            "quest_title": "Empty the dishwasher",
            "quest_key": "waste:*",
            "credit_person": "person.you",
        },
    },
    "button_complete_quest.yaml": {
        "minimal": {"button": "input_button.bins_out"},
        "full": {
            "button": "input_button.bins_out",
            "quest_title": "Carry out the bins",
            "quest_key": "waste:*",
            "credit_person": "person.you",
        },
    },
}

_AUTOMATIONS = "cuest_bp_automations"
_CALENDARS = "cuest_bp_calendars"
_PHONES = "cuest_bp_phones"


def blueprint_files() -> list[str]:
    """Blueprint file names, sorted."""
    return sorted(p.name for p in BLUEPRINT_DIR.glob("*.yaml"))


def import_url(file: str) -> str:
    """The URL users paste into Import blueprint (the blueprint's source_url)."""
    return SOURCE_URL.format(file)


def badge_url(file: str) -> str:
    """My Home Assistant link that opens the import dialog for this blueprint."""
    return (
        "https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url="
        + quote(import_url(file), safe="")
    )


async def install_blueprints(hass: HomeAssistant, config_dir: Path) -> None:
    """Point the config dir at a scratch folder (the test's tmp_path) and copy the blueprints into it."""
    config_dir = Path(config_dir)
    hass.config.config_dir = str(config_dir)
    target = config_dir / "blueprints" / "automation" / "cuest"
    await hass.async_add_executor_job(
        lambda: shutil.copytree(BLUEPRINT_DIR, target, dirs_exist_ok=True)
    )


async def add_automation(
    hass: HomeAssistant,
    file: str,
    inputs: dict,
    alias: str = "t",
    starting: bool = False,
) -> str:
    """Create an automation from a blueprint, assert it is on, return its entity id.

    The first call sets up the automation integration, later calls reload it
    with all automations added so far. With starting=True the automation is
    added while Home Assistant is still starting, so `homeassistant: start`
    triggers fire on `ha_started(hass)` as they do after a real restart. An
    automation with the same alias is removed first (its waiting run is cut
    off, its last_triggered restored), like a restart.
    """
    slug = slugify(alias)
    configs: list[dict] = hass.data.setdefault(_AUTOMATIONS, [])
    restarting = starting and any(c["id"] == slug for c in configs)
    configs[:] = [c for c in configs if c["id"] != slug]
    if restarting and "automation" in hass.config.components:
        # A restart cuts off a waiting run. A reload keeps unchanged
        # automations running, so remove this one first; its last state
        # (last_triggered) is kept for restore, as after a real restart.
        await _reload_automations(hass, configs)
    configs.append({
        "id": slug,
        "alias": alias,
        "use_blueprint": {"path": f"cuest/{file}", "input": inputs},
    })
    if starting:
        # During boot automations load while hass is not_running; they attach
        # their triggers on EVENT_HOMEASSISTANT_STARTED with
        # home_assistant_start=True. (With CoreState.starting they attach at
        # once as a plain reload and `homeassistant: start` never fires.)
        hass.set_state(CoreState.not_running)
    if "automation" not in hass.config.components:
        assert await async_setup_component(hass, "automation", {"automation": configs})
    else:
        await _reload_automations(hass, configs)
    # settle(), not async_block_till_done(): another automation's run may be
    # waiting, which never "finishes" under the frozen clock.
    await settle(hass)
    entity_id = f"automation.{slug}"
    state = hass.states.get(entity_id)
    assert state is not None and state.state == "on", state
    return entity_id


async def _reload_automations(hass: HomeAssistant, configs: list[dict]) -> None:
    with patch(
        "homeassistant.config.load_yaml_config_file",
        autospec=True,
        return_value={"automation": configs},
    ):
        await hass.services.async_call("automation", "reload", blocking=True)


async def ha_started(hass: HomeAssistant) -> None:
    """Finish a start begun with add_automation(..., starting=True).

    Uses settle(): a start run may wait (for sensors to report back).
    """
    hass.set_state(CoreState.running)
    hass.bus.async_fire(EVENT_HOMEASSISTANT_STARTED)
    await settle(hass)


def mock_phone(hass: HomeAssistant, name: str = "Test Phone") -> tuple[str, list[ServiceCall]]:
    """A Companion app phone: (device id, calls of notify.mobile_app_<name>)."""
    device_id = _phone_device(hass, name, ConfigEntryState.LOADED)
    calls = async_mock_service(hass, "notify", f"mobile_app_{slugify(name)}")
    return device_id, calls


def mock_old_phone(hass: HomeAssistant, name: str = "Old Phone") -> str:
    """A phone whose Companion app entry is no longer loaded, so it has no notify service.

    Still offered by the device selector (for example after the app was
    removed from the phone or its entry was disabled). Returns its device id.
    """
    return _phone_device(hass, name, ConfigEntryState.NOT_LOADED)


def _phone_device(hass: HomeAssistant, name: str, state: ConfigEntryState) -> str:
    if not hass.data.get(_PHONES):
        # A stand-in mobile_app integration, so unloading the phone entries
        # at teardown does not import the real one.
        async def unload(hass, entry):
            return True

        mock_integration(hass, MockModule("mobile_app", async_unload_entry=unload))
        hass.data[_PHONES] = True
    entry = MockConfigEntry(domain="mobile_app", title=name, data={"device_name": name})
    entry.add_to_hass(hass)
    entry.mock_state(hass, state)
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id,
        identifiers={("mobile_app", slugify(name))},
        name=name,
        manufacturer="Apple",
        model="iPhone",
    )
    return device.id


async def tap_action(
    hass: HomeAssistant, call: ServiceCall, title: str = "Done", user_id: str | None = None
) -> str:
    """Tap the actionable notification button `title` of a sent notification.

    Fires `mobile_app_notification_action` the way the Companion app does
    (its context carries the phone's Home Assistant user, `user_id`) and
    returns the action id. Fails when the notification has no such button.
    """
    buttons = call.data.get("data", {}).get("actions", [])
    action = next((b["action"] for b in buttons if b.get("title") == title), None)
    assert action, f"no {title!r} button in {buttons}"
    hass.bus.async_fire(NOTIFY_ACTION_EVENT, {"action": action}, context=Context(user_id=user_id))
    await settle(hass)
    return action


def mock_cuest(
    hass: HomeAssistant,
    created: bool = True,
    raise_exception: Exception | None = None,
    unregistered: tuple[str, ...] = (),
) -> dict[str, list[ServiceCall]]:
    """Stand in for the Cuest integration: the open-quests sensor and its services.

    The services use the bridge's real schemas, so recorded `call.data` holds
    the real defaults (minutes 5, xp 20, energy low) and the clamped title,
    and data the bridge would refuse (a non-person `person`, unknown keys)
    raises vol.Invalid. `raise_exception` makes every Cuest service raise it
    after validation (Cuest down); `unregistered` leaves services out (an
    older Cuest without them). Returns the recorded calls by service name.
    """
    set_cuest_state(
        hass,
        state="0",
        quests=[],
        quest_keys=[],
        quest_of_day=None,
        done_today=0,
        done_week=0,
        xp_week=0,
        stats_day=dt_util.now().date().isoformat(),
        stats_week=dt_util.now().strftime("%G-W%V"),
    )
    calls: dict[str, list[ServiceCall]] = {}
    for service in ("add_quest", "complete_quest", "start_quest"):
        calls[service] = []
        if service in unregistered:
            continue

        async def handle(call: ServiceCall, _log=calls[service], _svc=service):
            _log.append(call)
            if raise_exception is not None:
                raise raise_exception
            if _svc == "add_quest" and call.return_response:
                return {"quest_id": "q1", "title": call.data["title"], "created": created}
            return None

        hass.services.async_register(
            "cuest",
            service,
            handle,
            schema=ADD_SCHEMA if service == "add_quest" else SERVICE_SCHEMA,
            supports_response=(
                SupportsResponse.OPTIONAL if service == "add_quest" else SupportsResponse.NONE
            ),
        )
    return calls


def strict_add_quest(hass: HomeAssistant) -> list[ServiceCall]:
    """Replace cuest.add_quest by a stand-in that does not clamp (an older bridge).

    It refuses a title that is blank, longer than 120 characters or not
    trimmed, and a dedupe_key longer than 200, so a test sees the blueprint's
    own clamping. Call after mock_cuest(); returns the recorded calls.
    """
    if hass.services.has_service("cuest", "add_quest"):
        hass.services.async_remove("cuest", "add_quest")
    return async_mock_service(hass, "cuest", "add_quest", schema=vol.Schema(
        {
            vol.Required("title"): vol.All(
                str, vol.Length(min=1, max=120),
                lambda t: t if t == t.strip() else vol.Invalid("untrimmed"),
            ),
            vol.Optional("dedupe_key"): vol.All(str, vol.Length(min=1, max=200)),
        },
        extra=vol.ALLOW_EXTRA,
    ))


def set_cuest_state(hass: HomeAssistant, state: str | None = None, **attributes: Any) -> None:
    """Change the open-quests sensor: keeps what is not given."""
    old = hass.states.get(CUEST_SENSOR)
    attrs = dict(old.attributes) if old else {}
    attrs.update(attributes)
    if state is None:
        state = old.state if old else str(len(attrs.get("quests", [])))
    hass.states.async_set(CUEST_SENSOR, state, attrs)


class _Calendar(CalendarEntity):
    """A calendar entity served through the real calendar integration."""

    def __init__(self, entity_id: str, events: list[CalendarEvent]) -> None:
        self.entity_id = entity_id
        self._attr_name = entity_id.split(".", 1)[1]
        self.events = events

    @property
    def event(self) -> CalendarEvent | None:
        return None

    async def async_get_events(self, hass, start_date, end_date) -> list[CalendarEvent]:
        return [
            e for e in self.events
            if e.start_datetime_local < end_date and e.end_datetime_local > start_date
        ]


def _when(value: str | dt.date | dt.datetime) -> dt.date | dt.datetime:
    if isinstance(value, (dt.date, dt.datetime)):
        return value
    if len(value) == 10:
        return dt.date.fromisoformat(value)
    when = dt_util.parse_datetime(value)
    assert when is not None, value
    return when if when.tzinfo else when.replace(tzinfo=dt_util.get_default_time_zone())


async def mock_calendar(hass: HomeAssistant, entity_id: str, events: list[dict]) -> str:
    """A calendar answering the real `calendar.get_events` service.

    Events are dicts with `summary`, `start`, `end` (date "2026-12-09" for
    all-day, else a datetime; naive strings are local time) and optional
    `description` / `location`. Calling it again for the same entity replaces
    its events.
    """
    events_ = [
        CalendarEvent(
            start=_when(e["start"]),
            end=_when(e["end"]),
            summary=e["summary"],
            description=e.get("description"),
            location=e.get("location"),
        )
        for e in events
    ]
    store: dict[str, Any] = hass.data.setdefault(_CALENDARS, {"entities": {}})
    if entity_id in store["entities"]:
        store["entities"][entity_id].events = events_
        return entity_id
    entity = _Calendar(entity_id, events_)
    if "add" not in store:

        async def setup_platform(hass, config, add_entities, discovery_info=None):
            store["add"] = add_entities

        mock_integration(hass, MockModule("cuest_test"))
        mock_platform(hass, "cuest_test.calendar", MockPlatform(async_setup_platform=setup_platform))
        assert await async_setup_component(hass, "calendar", {"calendar": {"platform": "cuest_test"}})
        await hass.async_block_till_done()
    store["entities"][entity_id] = entity
    store["add"]([entity])
    await hass.async_block_till_done()
    return entity_id


async def at(hass: HomeAssistant, freezer, local: str) -> None:
    """Move time to a Europe/Vienna wall-clock time ("2026-12-08 18:00") and let timers run."""
    naive = dt_util.parse_datetime(local)
    assert naive is not None and naive.tzinfo is None, local
    when = naive.replace(tzinfo=dt_util.get_time_zone(TZ))
    freezer.move_to(when)
    async_fire_time_changed(hass, when)
    await settle(hass)


async def settle(hass: HomeAssistant, idle_rounds: int = 5) -> None:
    """Let pending work finish, but not automation runs that wait.

    With the freezer, loop time stands still, so `async_block_till_done`
    never returns while a run sits in `wait_for_trigger` or `delay`. This
    spins the loop until nothing is ready to run and no executor job is
    pending for a few rounds. Timers fire through `at()`.

    settle() cannot tell "finished" from "stuck waiting": tests must assert
    outcomes (messages sent, quests added, notifications cleared), never only
    that settle() returned.
    """
    ready = getattr(hass.loop, "_ready", None)
    tracked = [getattr(hass, name, None) for name in ("_tasks", "_background_tasks")]
    assert ready is not None and None not in tracked, (
        "settle() reads asyncio's loop._ready and Home Assistant's hass._tasks / "
        "hass._background_tasks; one of them is gone, so update settle() for this version"
    )
    idle = 0
    for _ in range(10_000):
        await asyncio.sleep(0)
        executor_busy = any(
            not isinstance(t, asyncio.Task) and not t.done()
            for tasks in tracked for t in list(tasks)
        )
        idle = 0 if ready or executor_busy else idle + 1
        if idle >= idle_rounds:
            return
    raise AssertionError("the event loop never settled")


def record_service_calls(hass: HomeAssistant) -> list[str]:
    """Service calls from now on, in the order they are made ("domain.service")."""
    order: list[str] = []

    @callback
    def record(event: Event) -> None:
        order.append(f"{event.data['domain']}.{event.data['service']}")

    hass.bus.async_listen(EVENT_CALL_SERVICE, record)
    return order


def automation_warnings(caplog) -> list[logging.LogRecord]:
    """Warnings and errors that automations and their scripts logged."""
    return [
        r for r in caplog.records
        if r.name.startswith("homeassistant.components.automation")
        and r.levelno >= logging.WARNING
    ]


def _texts(node: Any, keys: frozenset[str], out: list[str]) -> None:
    if isinstance(node, dict):
        for key, value in node.items():
            if key in keys and isinstance(value, str):
                out.append(value)
            _texts(value, keys, out)
    elif isinstance(node, list):
        for item in node:
            _texts(item, keys, out)


def _text_input_defaults(inputs: dict, out: list[str]) -> None:
    for spec in inputs.values():
        if not isinstance(spec, dict):
            continue
        if "input" in spec:
            _text_input_defaults(spec["input"], out)
        elif "text" in (spec.get("selector") or {}):
            default = spec.get("default")
            values = default if isinstance(default, list) else [default]
            out.extend(v for v in values if isinstance(v, str))


def walk_copy(data: dict) -> list[str]:
    """Every user-facing string: under name/description/title/message keys and text input defaults."""
    out: list[str] = []
    _texts(data, frozenset({"name", "description", "title", "message"}), out)
    _text_input_defaults(data.get("blueprint", {}).get("input", {}), out)
    return out
