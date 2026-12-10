"""Constants for the Cuest bridge."""

DOMAIN = "cuest"

EVENT_QUEST_OPENED = "cuest_quest_opened"
EVENT_QUEST_DONE = "cuest_quest_done"
EVENT_LEVEL_UP = "cuest_level_up"

SERVICE_COMPLETE_QUEST = "complete_quest"
SERVICE_START_QUEST = "start_quest"
SERVICE_ADD_QUEST = "add_quest"
SERVICE_BARD_PLAY = "bard_play"

ALLOWED_DOMAINS = frozenset({"notify", "light"})
TREAT_DOMAINS = frozenset({"scene", "script", "switch", "input_boolean"})
CONF_TREATS = "treats"
CONF_CELEBRATION_LIGHTS = "celebration_lights"
CONF_SPRINT_SCENE = "sprint_scene"
CONF_FANFARE = "fanfare"

CONF_URL = "url"
CONF_SECRET = "secret"

VERSION = "0.1.0"  # keep in sync with manifest.json

ISSUE_BAD_SECRET = "bad_secret"
