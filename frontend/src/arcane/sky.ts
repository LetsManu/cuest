import type { HomeAssistant } from '../hass-types';
import { clockZone } from './format';

/** Pure sun and sky maths for the alpine village. Nothing here touches the DOM. */

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

const rgb = (c: string): [number, number, number] => [
  parseInt(c.slice(1, 3), 16),
  parseInt(c.slice(3, 5), 16),
  parseInt(c.slice(5, 7), 16),
];

/** Linear blend of two `#rrggbb` colours; returns lowercase `#rrggbb`. */
export function mix(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return (
    '#' +
    x
      .map((v, i) =>
        Math.round(v + (y[i] - v) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

const STOPS: { e: number; top: string; bottom: string }[] = [
  { e: -18, top: '#0b0f24', bottom: '#1e2550' },
  { e: -6, top: '#1b2350', bottom: '#4a3f70' },
  { e: 0, top: '#33397a', bottom: '#f08a5d' },
  { e: 5, top: '#4e7cc0', bottom: '#f2c38c' },
  { e: 14, top: '#4a8ad6', bottom: '#bfe0f7' },
];

/** Light level 0 (night) to 1 (full day). */
export const lightLevel = (elevation: number): number => clamp01((elevation + 6) / 14);

/** Sky gradient colours for a sun elevation (degrees) and cloud cover 0..1. */
export function skyColors(elevation: number, cover: number): { top: string; bottom: string } {
  const e = Math.min(14, Math.max(-18, elevation));
  let i = 0;
  while (i < STOPS.length - 2 && e > STOPS[i + 1].e) i++;
  const a = STOPS[i];
  const b = STOPS[i + 1];
  const t = (e - a.e) / (b.e - a.e);
  const top = mix(a.top, b.top, t);
  const bottom = mix(a.bottom, b.bottom, t);
  const grey = mix('#242838', '#8d96a6', lightLevel(elevation));
  return { top: mix(top, grey, cover), bottom: mix(bottom, grey, cover * 0.85) };
}

/** Star opacity: stars need a dark, clear sky. */
export const starOpacity = (elevation: number, cover: number): number =>
  clamp01((-elevation - 5) / 8) * clamp01(1 - cover * 1.6);

export interface SunInfo {
  elevation: number;
  /** 0 at sunrise, 1 at sunset. */
  dayProgress: number;
  /** 0 at sunset, 1 at the next sunrise. */
  nightProgress: number;
}

const DAY_MS = 86_400_000;

const HOURS = new Map<string, Intl.DateTimeFormat | null>();

/** Local hour of day (fractional) in `zone`, or in the browser's zone when it is missing or unknown. */
function hourOfDay(now: number, zone: string | undefined): number {
  let f = zone ? HOURS.get(zone) : null;
  if (zone && f === undefined) {
    try {
      f = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: 'numeric', hourCycle: 'h23', timeZone: zone });
    } catch {
      f = null;
    }
    HOURS.set(zone, f);
  }
  if (f) {
    const parts = f.formatToParts(new Date(now));
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const h = get('hour');
    const m = get('minute');
    if (Number.isFinite(h) && Number.isFinite(m)) return (h % 24) + m / 60;
  }
  const d = new Date(now);
  return d.getHours() + d.getMinutes() / 60;
}

/** Clock-only sun: day from 07:00 to 19:00 local time. */
function clockSun(now: number, zone: string | undefined): SunInfo {
  const t = hourOfDay(now, zone);
  if (t >= 7 && t < 19) {
    const p = (t - 7) / 12;
    return { elevation: 35 * Math.sin(Math.PI * p), dayProgress: p, nightProgress: 0 };
  }
  const nf = (t >= 19 ? t - 19 : t + 5) / 12;
  return { elevation: -40 * Math.sin(Math.PI * nf), dayProgress: t >= 19 ? 1 : 0, nightProgress: nf };
}

/** Sun elevation and day/night progress from a sun entity, with a clock fallback in Home Assistant's zone. */
export function sunInfo(h: HomeAssistant, id: string | undefined, now: number): SunInfo {
  const s = id ? h.states[id] : undefined;
  const usable = s !== undefined && s.state !== 'unavailable' && s.state !== 'unknown';
  const raw = usable ? s.attributes?.elevation : undefined;
  const elevation = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  const clock = clockSun(now, clockZone(h.locale, h.config));
  if (!usable || !Number.isFinite(elevation)) return clock;
  const rising = Date.parse(String(s.attributes?.next_rising));
  const setting = Date.parse(String(s.attributes?.next_setting));
  if (!Number.isFinite(rising) || !Number.isFinite(setting)) {
    return { elevation, dayProgress: clock.dayProgress, nightProgress: clock.nightProgress };
  }
  // Below the horizon the day is over (dusk) or not begun (dawn); the attributes point at tomorrow.
  const twilight = s.state === 'below_horizon' ? (s.attributes?.rising === true ? 0 : 1) : undefined;
  const sunrise = rising - DAY_MS;
  const lastSet = setting - DAY_MS;
  const frac = (v: number, from: number, to: number): number => (to > from ? clamp01((v - from) / (to - from)) : 0);
  return {
    elevation,
    dayProgress: twilight ?? frac(now, sunrise, setting),
    nightProgress: frac(now, lastSet, rising),
  };
}

export interface SkyBox {
  x0: number;
  x1: number;
  horizon: number;
  top: number;
  /**
   * Keeps the sun and moon below a text block in the top-left corner: left of `x` an orb sits no higher than `y`,
   * and over the next `ramp` units that limit rises to `top`.
   */
  clear?: { x: number; y: number; ramp: number };
}

/** The highest an orb may sit at x: `top`, or lower under the text block. */
function ceiling(box: SkyBox, x: number): number {
  const c = box.clear;
  if (!c || x >= c.x + c.ramp) return box.top;
  if (x <= c.x) return c.y;
  return c.y - ((x - c.x) / c.ramp) * (c.y - box.top);
}

const place = (box: SkyBox, progress: number, height: number): { x: number; y: number } => {
  const x = Math.round(box.x0 + clamp01(progress) * (box.x1 - box.x0));
  const y = box.horizon - clamp01(height) * (box.horizon - box.top);
  return { x, y: Math.round(Math.max(y, ceiling(box, x))) };
};

/** Sun position, or null when it is down. Rounded to whole scene units. */
export function sunXY(s: SunInfo, box: SkyBox): { x: number; y: number } | null {
  if (!(s.elevation > -5)) return null;
  return place(box, s.dayProgress, s.elevation / 20);
}

/** Moon position on an arc through the night, or null by day. Rounded to whole scene units. */
export function moonXY(s: SunInfo, box: SkyBox): { x: number; y: number } | null {
  if (!(s.elevation < -3)) return null;
  return place(box, s.nightProgress, Math.sin(Math.PI * clamp01(s.nightProgress)));
}
