import { deepCopy, fillInPlace, langOf, type Lang } from '../lang';
import { ARCANE_COPY_DE } from './copy-de';

export { languageOf } from '../lang';

/** Every string the Arcane cards show, in English. Kind wording only: no shame words, no emoji. */
export const ARCANE_COPY_EN = {
  boardTitle: 'Quest board',
  boardEmpty: 'Everything is well.',
  quickQuests: 'Quick quests',
  allLink: 'All {n} →',
  chips: {
    devices: '{n} devices',
    device: '1 device',
    batteries: '{n} batteries',
    battery: '1 battery',
    updates: '{n} updates',
    update: '1 update',
    sensors: '{n} sensors',
    sensor: '1 sensor',
  },
  boardFooter: 'Everything else is well. New problems appear here by themselves.',
  boardSummary: '{n} small quests. Nothing urgent.',
  boardSummaryOne: '1 small quest. Nothing urgent.',
  boardSummaryGentle: '{n} small quests. One step at a time.',
  boardSummaryGentleOne: '1 small quest. One step at a time.',
  moreText: '+ {n} more on the board',
  more: '+ {n} more on the board →',
  xp: '+{n} XP',
  batteryCritical: 'Change the {name} battery',
  batteryLow: 'Charge or change the {name} battery',
  batteryDetail: 'Battery {n} %',
  batteryLowBinary: 'Battery is low',
  /** Compact teaser rows: "{device}" is the device model, else batteryShortDevice. */
  batteryShort: '{device} at {n} %',
  batteryShortDevice: 'Battery',
  tempMerged: " · it reads {v} °C until then",
  tempOwn: 'Check the {name} sensor',
  tempOwnDetail: "It reads {v} °C, which can't be right",
  problemOne: 'Check {name}',
  problemGroup: 'Check {n} {model} devices',
  /** Compact teaser rows: "{models}" is the plural model name ("thermostat valves"). */
  problemGroupShort: 'Check {n} {models}',
  problemGroupShortDevices: 'Check {n} devices',
  problemDetail: '{places} report a small problem',
  problemDetailOne: '{places} reports a small problem',
  problemDetailNoArea: 'Reports a small problem',
  updateDetail: '{installed} → {latest} ready',
  updateDetailUnknown: 'Update ready',
  install: 'Install',
  installing: 'Installing…',
  installFailed: 'The update could not start. Try again soon.',
  add: 'Add to my Cuest quests',
  added: 'Added to your quests',
  already: 'Already on your quest list',
  addFailed: 'Cuest could not take it right now. Try again soon.',
  alliesTitle: 'Resting allies',
  alliesAwake: '{awake} of {total}',
  alliesAria: '{name}: {awake} of {total} awake',
  alliesMore: '+ {n} more allies',
  alliesMoreOne: '+ 1 more ally',
  alliesNone: 'All allies are awake.',
  heroLine: 'Lv {level} {title}',
  heroRest: '{xp} XP to level {next}',
  streak: '{n}-day streak',
  keys: '{n} chest keys',
  keyOne: '1 chest key',
  heroMissing: 'Your hero is not here yet. Set up Cuest first.',
  roomsTitle: 'Rooms',
  lit: '{n} lit',
  dark: 'dark',
  battery: 'battery',
  check: 'check',
  noRooms: 'No rooms yet. Add areas in Home Assistant.',
  bardTitle: 'Bard · {name}',
  bardDozing: 'The bard dozes',
  bardPick: 'Pick a scroll.',
  bardFrom: 'from “{playlist}”',
  bardWaking: 'Waking {speaker}…',
  bardStarting: 'Starting {speaker}…',
  bardStepOn: 'switched on',
  bardStepWait: 'waiting for Music Assistant',
  bardStepStart: 'starting {name}',
  bardFailed: 'The bard could not do that right now. Try again soon.',
  bardVolume: 'Volume',
  bardVolumeSet: 'Volume {n} of 10',
  bardPlay: 'Play',
  bardPause: 'Pause',
  bardPrev: 'Previous',
  bardNext: 'Next',
  bardProgress: 'Track progress',
  bardShelf: 'Playlists',
  bardNoPlaylists: 'Mark playlists as favourites in Music Assistant',
  bardSpeakers: 'Speakers',
  bardAwake: '{speaker}, awake',
  bardAsleep: '{speaker}, asleep',
  bardAsleepTitle: '{speaker} sleeps deeply',
  bardAsleepBody: 'Not reachable after {seconds} seconds. Network standby on?',
  bardPlayFailedTitle: '{speaker} would not start the music',
  bardRetry: 'Try again',
  bardOther: 'Play on {speaker}',
  bardQuestDone: 'Quest done · {title}',
  bardXp: '+{xp} XP',
  spellPress: 'Press',
  spellRun: 'Run',
  spellOn: 'On',
  spellOff: 'Off',
  spellGroupOn: '{n} on',
  spellBrightness: 'On · {n} %',
  spellFailed: 'The spell could not be cast right now. Try again soon.',
  spellHoldHint: 'Hold to run',
  spellUnlockHint: 'Hold to unlock',
  spellLock: { locked: 'Locked', unlocked: 'Unlocked', locking: 'Locking…', unlocking: 'Unlocking…', open: 'Open', opening: 'Opening…', jammed: 'Stuck' },
  spellAgo: { now: 'just now', min: '{n} min ago', hour: '{n} h ago', day1: '1 day ago', day: '{n} days ago', never: 'never' },
  runeTitle: '{Rune} rune · {action}',
  runeTo: '{Rune} rune · to {t}',
  runeNow: 'now {v}',
  runeResting: '{Rune} rune · resting',
  runeWindowOpen: 'Window open',
  runeNames: { fire: 'Fire', water: 'Water', arcane: 'Arcane' },
  runeAria: '{Rune} rune: {centre}',
  runeAriaSub: '{Rune} rune: {centre}, {sub}',
  /** Climate `hvac_action` values as the rune label says them; an action not listed here is shown as it comes. */
  runeActions: {
    heating: 'heating',
    cooling: 'cooling',
    drying: 'drying',
    fan: 'fan',
    idle: 'idle',
    off: 'off',
    resting: 'resting',
    preheating: 'preheating',
    defrosting: 'defrosting',
  },
  runeCooler: 'Cooler',
  runeWarmer: 'Warmer',
  orb: {
    online: { label: 'Mana', unit: 'online' },
    health: { label: 'Health', unit: '{n} quests', unitOne: '1 quest' },
    lights: { label: 'Glow', unit: 'lights on', unitOne: '1 light on' },
  },
  orbAria: {
    percent: '{name}: {n} percent',
    online: '{name}: {n} percent of devices online',
    lights: '{name}: {n} {unit}',
    lightsOne: '{name}: {unit}',
    unknown: '{name}: unknown',
  },
  header: {
    title: 'Cuest Home',
    mood: 'the house is happy',
    outside: '{t} outside',
    inside: '{t} inside',
  },
  staminaTitle: 'Stamina',
  staminaNone: 'Every battery is full of stamina.',
  staminaPct: '{n} %',
  staminaAria: '{name} battery {n} percent',
  trailTitle: 'Warmth trail',
  trailHours: '{n} h',
  trailAria: '{name} over the last {hours} hours, between {min} and {max} {unit}',
  trailAriaEmpty: '{name}: no history in the last {hours} h',
  laundryDoneAt: 'done at {time} · {left} left',
  laundryWorking: 'working out the time',
  laundryFinished: 'finished {time}',
  laundryPaused: 'paused · {left} left',
  laundryReserved: 'starts later · done at {time}',
  laundryError: 'needs a look',
  laundryWaiting: 'waiting to be emptied',
  laundryEmptied: 'Emptied',
  laundryEmptiedAria: 'Mark the laundry as emptied',
  laundryEmptiedFailed: 'Cuest could not mark it emptied right now. Try again soon.',
  laundryMin: '{n} min',
  laundryHours: '{h} h',
  laundryHoursMin: '{h} h {m} min',
  missing: 'Entity not found: {id}',
} as const;

type Widen<T> = { readonly [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };
/** The shape of a copy table: the English keys, any text. */
export type ArcaneCopy = Widen<typeof ARCANE_COPY_EN>;

/**
 * The live table every Arcane card reads (`const C = ARCANE_COPY`). `setArcaneLanguage` fills it in place, nested
 * objects included, so module-level aliases stay valid. English until a card receives `hass`.
 */
export const ARCANE_COPY: ArcaneCopy = deepCopy(ARCANE_COPY_EN);

let current: Lang = 'en';

/** Switches the live table to German for `de`, `de-AT`, … and to English for anything else. */
export function setArcaneLanguage(lang: string | undefined): void {
  const want = langOf(lang);
  if (want === current) return;
  current = want;
  fillInPlace(ARCANE_COPY as unknown as Record<string, unknown>, (want === 'de' ? ARCANE_COPY_DE : ARCANE_COPY_EN) as unknown as Record<string, unknown>);
}

/** Replaces `{name}` placeholders; unknown placeholders are left as written. */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
