import type { HomeAssistant } from '../hass-types';

/** Pure state-to-mode helpers for the living village in the header. */

const LONG_OPEN_MS = 5 * 60_000;

const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

const stateOf = (h: HomeAssistant, id: string | undefined): string | undefined => (id ? h.states[id]?.state : undefined);

/**
 * Chimney smoke. With a heating entity: `on`/`heat`/`heating` or a number above 0.
 * Without one: any thermostat reporting `hvac_action: heating`.
 */
export function smokeOn(h: HomeAssistant, id: string | undefined): boolean {
  if (id) {
    const s = stateOf(h, id);
    if (s === undefined) return false;
    if (['on', 'heat', 'heating'].includes(s)) return true;
    const n = Number(s);
    return s.trim() !== '' && Number.isFinite(n) && n > 0;
  }
  return Object.entries(h.states).some(([eid, s]) => eid.startsWith('climate.') && s.attributes?.hvac_action === 'heating');
}

export type DoorMode = 'none' | 'closed' | 'open' | 'long';

/** Front door: open, or long once it has been open for five minutes. */
export function doorMode(h: HomeAssistant, id: string | undefined, now: number): DoorMode {
  const s = id ? h.states[id] : undefined;
  if (!s) return 'none';
  if (s.state === 'off' || s.state === 'closed') return 'closed';
  if (s.state !== 'on' && s.state !== 'open') return 'none';
  const since = Date.parse(s.last_changed);
  return Number.isFinite(since) && now - since >= LONG_OPEN_MS ? 'long' : 'open';
}

export type WeatherKind = 'none' | 'rain' | 'heavy' | 'snow' | 'mix' | 'storm' | 'flash';

const WEATHER: Record<string, WeatherKind> = {
  rainy: 'rain',
  hail: 'rain',
  pouring: 'heavy',
  snowy: 'snow',
  'snowy-rainy': 'mix',
  'lightning-rainy': 'storm',
  lightning: 'flash',
};

/** What falls over the village right now. */
export function weatherKind(h: HomeAssistant, id: string | undefined): WeatherKind {
  const s = stateOf(h, id);
  return (s !== undefined && has(WEATHER, s) ? WEATHER[s] : undefined) ?? 'none';
}

export type VacuumMode = 'none' | 'roam' | 'return' | 'park' | 'error';

const VACUUM: Record<string, VacuumMode> = { cleaning: 'roam', returning: 'return', docked: 'park', idle: 'park', paused: 'park', error: 'error' };

/** Where the little robot is in the village. */
export function vacuumMode(h: HomeAssistant, id: string | undefined): VacuumMode {
  const s = stateOf(h, id);
  return (s !== undefined && has(VACUUM, s) ? VACUUM[s] : undefined) ?? 'none';
}

export interface SkyWeather {
  cover: number;
  clouds: number;
  speed: 1 | 2;
  mist: 1 | 2;
  snow: boolean;
}

const SKY_CLEAR: SkyWeather = { cover: 0, clouds: 0, speed: 1, mist: 1, snow: false };

const sw = (cover: number, clouds: number, speed: 1 | 2 = 1, mist: 1 | 2 = 1, snow = false): SkyWeather => ({ cover, clouds, speed, mist, snow });

const SKY_WEATHER: Record<string, SkyWeather> = {
  partlycloudy: sw(0.1, 3),
  windy: sw(0.15, 3, 2),
  'windy-variant': sw(0.15, 3, 2),
  cloudy: sw(0.55, 6),
  exceptional: sw(0.55, 6),
  fog: sw(0.5, 2, 1, 2),
  rainy: sw(0.65, 6),
  hail: sw(0.65, 6),
  pouring: sw(0.75, 7),
  snowy: sw(0.45, 5, 1, 1, true),
  'snowy-rainy': sw(0.55, 6, 1, 1, true),
  lightning: sw(0.8, 7, 2),
  'lightning-rainy': sw(0.8, 7, 2),
};

/** Cloud cover, cloud count, drift speed, mist and snow for the village sky. */
export function skyWeather(h: HomeAssistant, id: string | undefined): SkyWeather {
  const s = stateOf(h, id);
  return { ...(s !== undefined && has(SKY_WEATHER, s) ? SKY_WEATHER[s] : SKY_CLEAR) };
}
