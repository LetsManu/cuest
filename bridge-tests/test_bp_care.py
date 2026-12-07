"""Daily device care digest: one message about batteries, problems and odd sensors (+ one Cuest quest each)."""

from __future__ import annotations

import pytest

from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr, entity_registry as er
from pytest_homeassistant_custom_component.common import MockConfigEntry

from blueprint_harness import (
    CUEST_SENSOR,
    add_automation,
    at,
    automation_warnings,
    mock_cuest,
    mock_phone,
    record_service_calls,
    set_cuest_state,
)

CARE = "device_care_digest.yaml"
WEEK = "2026-W50"
PCT = {"device_class": "battery", "unit_of_measurement": "%"}
CELSIUS = {"device_class": "temperature", "unit_of_measurement": "°C"}
FAHRENHEIT = {"device_class": "temperature", "unit_of_measurement": "°F"}
PROBLEM = {"device_class": "problem"}

THERMO_BATTERY = "sensor.thermostat_buero_battery"
THERMO_TEMP = "sensor.thermostat_buero_local_temperature"
LAMP = "sensor.lamp_battery"
WASHER = "binary_sensor.washer_error_state"
PLC = "sensor.plc_slow"
ATTIC = "sensor.attic"

CRITICAL = "Change the Thermostat Büro battery"
LAMP_LOW = "Charge or change the Lamp battery"
CHECK_PLC = "Check TP-Link WPA"
CHECK_WASHER = "Check Waschmaschine"
CHECK_ATTIC = "Check the Attic sensor"


class House:
    """Registry devices and entities, the way integrations create them."""

    def __init__(self, hass) -> None:
        self.hass = hass
        self.entry = MockConfigEntry(domain="test_house", title="House")
        self.entry.add_to_hass(hass)
        self.devices: dict[str, str] = {}

    def device(self, name: str, name_by_user: str | None = None) -> str:
        reg = dr.async_get(self.hass)
        device = reg.async_get_or_create(
            config_entry_id=self.entry.entry_id, identifiers={("test_house", name)}, name=name,
        )
        if name_by_user:
            device = reg.async_update_device(device.id, name_by_user=name_by_user)
        self.devices[name] = device.id
        return device.id

    def entity(self, entity_id: str, state: str, attrs: dict | None = None,
               device: str | None = None, name: str | None = None) -> str:
        domain, object_id = entity_id.split(".", 1)
        if device is not None:
            entry = er.async_get(self.hass).async_get_or_create(
                domain, "test_house", object_id, suggested_object_id=object_id,
                config_entry=self.entry, device_id=self.devices[device],
            )
            assert entry.entity_id == entity_id
        attributes = dict(attrs or {})
        if name is not None:
            attributes["friendly_name"] = name
        self.hass.states.async_set(entity_id, state, attributes)
        return entity_id


def owner_like_house(hass) -> House:
    """The odd data of a real house (Review Focus 5), plus healthy devices."""
    h = House(hass)
    h.device("Thermostat Büro")
    h.device("Waschmaschine")
    h.device("TP-Link WPA")
    h.device("Wetterstation")
    # A thermostat head with a flat battery reports 0 % and -327.68 °C.
    h.entity(THERMO_BATTERY, "0", PCT, "Thermostat Büro", "Thermostat Büro Battery")
    h.entity(THERMO_TEMP, "-327.68", CELSIUS, "Thermostat Büro", "Thermostat Büro Local temperature")
    h.entity(LAMP, "14", PCT, name="Lamp Battery")
    # An LG washer's problem flag, and a powerline adapter's problem flag kept in a sensor.
    h.entity(WASHER, "on", PROBLEM, "Waschmaschine", "Waschmaschine Error state")
    h.entity(PLC, "on", PROBLEM, "TP-Link WPA", "TP-Link WPA Slow")
    h.entity(ATTIC, "215", FAHRENHEIT, name="Attic Temperature")
    # Odd or fine: never an item.
    h.entity("sensor.door_battery", "unknown", PCT, name="Door Battery")
    h.entity("sensor.hall_battery", "unavailable", PCT, name="Hall Battery")
    h.entity("sensor.remote_battery", "85", PCT, name="Remote Battery")
    h.entity("sensor.remote_voltage_battery", "2.9", {"device_class": "battery",
                                                      "unit_of_measurement": "V"})
    h.entity("sensor.wetter_temperature", "21.5", CELSIUS, "Wetterstation")
    h.entity("sensor.cellar_temperature", "unavailable", CELSIUS, name="Cellar Temperature")
    h.entity("sensor.oven_temperature", "212", FAHRENHEIT, name="Oven Temperature")  # 100.0 °C
    h.entity("binary_sensor.dryer_problem", "off", PROBLEM, name="Dryer Problem")
    h.entity("binary_sensor.hall_problem", "unavailable", PROBLEM, name="Hall Problem")
    h.entity("sensor.plc_status", "off", PROBLEM, "TP-Link WPA", "TP-Link WPA Status")
    # Laptops and phones the owner leaves out.
    h.entity("sensor.macbook_battery", "8", PCT, name="MacBook Battery")
    return h


def _quest(kind: str, entity: str, title: str, minutes: int, xp: int, week: str = WEEK) -> dict:
    return {"title": title, "minutes": minutes, "xp": xp, "energy": "low",
            "dedupe_key": f"care:{kind}:{entity}:{week}"}


async def _setup(hass, freezer, *, cuest=True, cuest_kwargs=None, house=True, **inputs):
    await at(hass, freezer, "2026-12-08 08:00")
    device, phone = mock_phone(hass)
    calls = mock_cuest(hass, **(cuest_kwargs or {}))
    if house:
        owner_like_house(hass)
    config = {"notify_devices": [device], "exclude_text": ["macbook"]}
    if cuest:
        config["cuest_sensor"] = CUEST_SENSOR
    config.update(inputs)
    await add_automation(hass, CARE, config)
    return phone, calls


def _sent(phone) -> list[tuple[str, str]]:
    return [(c.data["title"], c.data["message"]) for c in phone]


async def test_care_digest_items(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    order = record_service_calls(hass)
    await at(hass, freezer, "2026-12-08 09:59")
    assert phone == [] and calls["add_quest"] == []
    await at(hass, freezer, "2026-12-08 10:00")
    # Kind order (critical, problem, temperature, low), then by name.
    titles = [CRITICAL, CHECK_PLC, CHECK_WASHER, CHECK_ATTIC, LAMP_LOW]
    assert _sent(phone) == [(
        "Device care", "5 small things for your devices: " + "; ".join(titles) + ".",
    )]
    assert phone[0].data["data"]["tag"] == "cuest-device-care-t"
    assert [c.data for c in calls["add_quest"]] == [
        _quest("battery_critical", THERMO_BATTERY, CRITICAL, 5, 30),
        _quest("problem", PLC, CHECK_PLC, 10, 20),
        _quest("problem", WASHER, CHECK_WASHER, 10, 20),
        _quest("temperature", ATTIC, CHECK_ATTIC, 5, 10),
        _quest("battery_low", LAMP, LAMP_LOW, 5, 5),
    ]
    # F1: the message first, then the quests.
    assert order == ["notify.mobile_app_test_phone"] + ["cuest.add_quest"] * 5
    for text in (phone[0].data["message"], *(c.data["title"] for c in calls["add_quest"])):
        for odd in ("None", "unknown", "unavailable", "-327"):
            assert odd not in text
    assert not automation_warnings(caplog)


async def test_care_nothing_found(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, house=False)
    h = House(hass)
    h.entity("sensor.remote_battery", "85", PCT, name="Remote Battery")
    h.entity("sensor.bath_temperature", "22.1", CELSIUS, name="Bath Temperature")
    h.entity("binary_sensor.dryer_problem", "off", PROBLEM, name="Dryer Problem")
    h.entity("sensor.macbook_battery", "8", PCT, name="MacBook Battery")
    order = record_service_calls(hass)
    await at(hass, freezer, "2026-12-08 10:00")
    assert order == [] and phone == [] and calls["add_quest"] == []


async def test_care_one_item(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, house=False)
    House(hass).entity(LAMP, "14", PCT, name="Lamp Battery")
    await at(hass, freezer, "2026-12-08 10:00")
    assert _sent(phone) == [("Device care", f"1 small thing for your devices: {LAMP_LOW}.")]
    assert [c.data for c in calls["add_quest"]] == [_quest("battery_low", LAMP, LAMP_LOW, 5, 5)]


async def test_care_battery_thresholds(blueprints, freezer) -> None:
    hass = blueprints
    _, calls = await _setup(hass, freezer, house=False, battery_threshold=30)
    h = House(hass)
    for name, value in (("A", "5"), ("B", "5.5"), ("C", "30"), ("D", "30.5"), ("E", "-1")):
        h.entity(f"sensor.{name.lower()}_battery", value, PCT, name=f"{name} Battery")
    h.entity("binary_sensor.f_battery", "on", {"device_class": "battery"}, name="F Battery")
    h.entity("binary_sensor.g_battery", "off", {"device_class": "battery"}, name="G Battery")
    await at(hass, freezer, "2026-12-08 10:00")
    assert [(c.data["dedupe_key"], c.data["title"]) for c in calls["add_quest"]] == [
        (f"care:battery_critical:sensor.a_battery:{WEEK}", "Change the A battery"),
        (f"care:battery_critical:sensor.e_battery:{WEEK}", "Change the E battery"),
        (f"care:battery_low:sensor.b_battery:{WEEK}", "Charge or change the B battery"),
        (f"care:battery_low:sensor.c_battery:{WEEK}", "Charge or change the C battery"),
        (f"care:battery_low:binary_sensor.f_battery:{WEEK}", "Charge or change the F battery"),
    ]


async def test_care_odd_temperature_without_a_battery_item(blueprints, freezer) -> None:
    """The -327.68 reading is only folded into a battery item of the same device."""
    hass = blueprints
    _, calls = await _setup(hass, freezer, house=False)
    h = House(hass)
    h.device("Thermostat Bad")
    h.entity("sensor.thermostat_bad_battery", "60", PCT, "Thermostat Bad", "Thermostat Bad Battery")
    h.entity("sensor.thermostat_bad_temperature", "-327.68", CELSIUS, "Thermostat Bad",
             "Thermostat Bad Temperature")
    h.entity("sensor.freezer_temperatur", "-60", CELSIUS, name="Gefriertruhe Temperatur")
    await at(hass, freezer, "2026-12-08 10:00")
    assert [c.data for c in calls["add_quest"]] == [
        _quest("temperature", "sensor.freezer_temperatur", "Check the Gefriertruhe sensor", 5, 10),
        _quest("temperature", "sensor.thermostat_bad_temperature",
               "Check the Thermostat Bad sensor", 5, 10),
    ]


async def test_care_names(blueprints, freezer) -> None:
    """Device name (yours first), else the friendly name without "Battery"; never "None"."""
    hass = blueprints
    phone, calls = await _setup(hass, freezer, house=False)
    h = House(hass)
    h.device("TRV-01", name_by_user="Heizung Küche")
    h.entity("sensor.trv_01_battery", "3", PCT, "TRV-01", "TRV-01 Battery")
    h.entity("sensor.keys_batterie", "10", PCT, name="Schlüssel Batterie")
    h.entity("sensor.no_name_battery", "10", PCT)
    h.entity("sensor.only_battery", "10", PCT, name="Battery")
    await at(hass, freezer, "2026-12-08 10:00")
    assert [c.data["title"] for c in calls["add_quest"]] == [
        "Change the Heizung Küche battery",
        "Charge or change the Battery battery",
        "Charge or change the no name battery",
        "Charge or change the Schlüssel battery",
    ]


async def test_care_same_title_once(blueprints, freezer) -> None:
    """Two problem flags of one device make one item."""
    hass = blueprints
    phone, calls = await _setup(hass, freezer, house=False)
    h = House(hass)
    h.device("TP-Link WPA")
    h.entity(PLC, "on", PROBLEM, "TP-Link WPA", "TP-Link WPA Slow")
    h.entity("sensor.plc_unreachable", "on", PROBLEM, "TP-Link WPA", "TP-Link WPA Unreachable")
    await at(hass, freezer, "2026-12-08 10:00")
    assert _sent(phone) == [("Device care", f"1 small thing for your devices: {CHECK_PLC}.")]
    assert [c.data for c in calls["add_quest"]] == [_quest("problem", PLC, CHECK_PLC, 10, 20)]


async def test_care_exclude(blueprints, freezer) -> None:
    hass = blueprints
    _, calls = await _setup(hass, freezer, exclude=[WASHER, ATTIC], exclude_text=["LAMP", " "])
    await at(hass, freezer, "2026-12-08 10:00")
    assert [c.data["title"] for c in calls["add_quest"]] == [
        CRITICAL, CHECK_PLC, "Charge or change the MacBook battery",
    ]


async def test_care_switches(blueprints, freezer) -> None:
    hass = blueprints
    _, calls = await _setup(hass, freezer, include_problems=False, include_temperatures=False)
    await at(hass, freezer, "2026-12-08 10:00")
    assert [c.data["title"] for c in calls["add_quest"]] == [CRITICAL, LAMP_LOW]


async def test_care_time_and_next_week(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, time="18:15:00")
    await at(hass, freezer, "2026-12-08 10:00")
    assert phone == []
    await at(hass, freezer, "2026-12-08 18:15")
    assert len(phone) == 1 and len(calls["add_quest"]) == 5
    # Daily: the same keys again this week (Cuest keeps one quest), new keys next week.
    await at(hass, freezer, "2026-12-09 18:15")
    assert len(phone) == 2
    assert [c.data["dedupe_key"] for c in calls["add_quest"][5:]] == [
        c.data["dedupe_key"] for c in calls["add_quest"][:5]
    ]
    await at(hass, freezer, "2026-12-14 18:15")
    assert calls["add_quest"][-1].data == _quest("battery_low", LAMP, LAMP_LOW, 5, 5, "2026-W51")


async def test_care_quiet_hours_skip_the_message(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, time="06:30:00")
    await at(hass, freezer, "2026-12-09 06:30")
    assert phone == [] and len(calls["add_quest"]) == 5


async def test_care_german_wording(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(
        hass, freezer,
        title="Geräte-Pflege",
        message="{n} Kleinigkeiten für deine Geräte: {items}.",
        message_one="Eine Kleinigkeit für deine Geräte: {items}.",
        battery_critical_title="Batterie von {name} tauschen",
        battery_low_title="{name}: Batterie laden oder tauschen",
        problem_title="{name} prüfen",
        temperature_title="Sensor {name} prüfen",
    )
    await at(hass, freezer, "2026-12-08 10:00")
    titles = ["Batterie von Thermostat Büro tauschen", "TP-Link WPA prüfen", "Waschmaschine prüfen",
              "Sensor Attic prüfen", "Lamp: Batterie laden oder tauschen"]
    assert _sent(phone) == [
        ("Geräte-Pflege", "5 Kleinigkeiten für deine Geräte: " + "; ".join(titles) + "."),
    ]
    assert [c.data["title"] for c in calls["add_quest"]] == titles


async def test_care_quest_titles_are_clamped(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, house=False, problem_title="  ",
                                battery_low_title="{name} " + "x" * 200)
    h = House(hass)
    h.device("Waschmaschine")
    h.entity(WASHER, "on", PROBLEM, "Waschmaschine", "Waschmaschine Error state")
    h.entity(LAMP, "14", PCT, name="Lamp Battery")
    await at(hass, freezer, "2026-12-08 10:00")
    titles = [c.data["title"] for c in calls["add_quest"]]
    assert titles == [CHECK_WASHER, ("Lamp " + "x" * 200)[:120]]


async def test_care_without_cuest(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, cuest=False)
    await at(hass, freezer, "2026-12-08 10:00")
    assert len(phone) == 1 and calls["add_quest"] == []


async def test_care_cuest_sensor_unavailable(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer)
    set_cuest_state(hass, state="unavailable")
    await at(hass, freezer, "2026-12-08 10:00")
    assert len(phone) == 1 and calls["add_quest"] == []


async def test_care_cuest_down(blueprints, freezer, caplog) -> None:
    """Review Focus 2: every item is still tried, the message is already out."""
    hass = blueprints
    phone, calls = await _setup(
        hass, freezer, cuest_kwargs={"raise_exception": HomeAssistantError("not connected")},
    )
    await at(hass, freezer, "2026-12-08 10:00")
    assert len(phone) == 1 and len(calls["add_quest"]) == 5
    assert "not connected" in caplog.text
    assert hass.states.get("automation.t").state == "on"


async def test_care_cuest_without_add_quest(blueprints, freezer, caplog) -> None:
    hass = blueprints
    phone, _ = await _setup(hass, freezer, cuest_kwargs={"unregistered": ("add_quest",)})
    await at(hass, freezer, "2026-12-08 10:00")
    assert len(phone) == 1
    assert "Service not found" in caplog.text
    assert hass.states.get("automation.t").state == "on"


async def test_care_quests_already_there_is_fine(blueprints, freezer, caplog) -> None:
    """Review Focus 3: a fault that lasts for days keeps one quest (created: false)."""
    hass = blueprints
    _, calls = await _setup(hass, freezer, cuest_kwargs={"created": False})
    await at(hass, freezer, "2026-12-08 10:00")
    await at(hass, freezer, "2026-12-09 10:00")
    assert len(calls["add_quest"]) == 10
    assert not automation_warnings(caplog)


async def test_care_without_phones(blueprints, freezer) -> None:
    hass = blueprints
    phone, calls = await _setup(hass, freezer, notify_devices=[])
    await at(hass, freezer, "2026-12-08 10:00")
    assert phone == [] and len(calls["add_quest"]) == 5


@pytest.mark.parametrize("text", [["macbook"], ["MacBook"]])
async def test_care_exclude_text_ignores_case(blueprints, freezer, text) -> None:
    hass = blueprints
    _, calls = await _setup(hass, freezer, exclude_text=text)
    await at(hass, freezer, "2026-12-08 10:00")
    assert all("MacBook" not in c.data["title"] for c in calls["add_quest"])
