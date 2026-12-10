import { describe, expect, it } from 'vitest';
import { fakeHass, st } from './fake-hass';
import { clamp01, lightLevel, mix, moonXY, skyColors, starOpacity, sunInfo, sunXY } from '../../src/arcane/sky';

const box = { x0: 10, x1: 120, horizon: 58, top: 6 };
const at = (h: number, m = 0) => new Date(2026, 11, 10, h, m).getTime();

describe('skyColors', () => {
  it('hits the stops and clamps outside them', () => {
    expect(skyColors(-30, 0)).toEqual({ top: '#0b0f24', bottom: '#1e2550' });
    expect(skyColors(0, 0)).toEqual({ top: '#33397a', bottom: '#f08a5d' });
    expect(skyColors(40, 0)).toEqual({ top: '#4a8ad6', bottom: '#bfe0f7' });
  });
  it('greys the sky with cover', () => {
    expect(skyColors(14, 1).top).toBe(mix('#4a8ad6', mix('#242838', '#8d96a6', 1), 1));
  });
});

describe('light and stars', () => {
  it('light level', () => {
    expect(lightLevel(-6)).toBe(0);
    expect(lightLevel(8)).toBe(1);
    expect(lightLevel(1)).toBe(0.5);
    expect(clamp01(2)).toBe(1);
  });
  it('star opacity', () => {
    expect(starOpacity(-20, 0)).toBe(1);
    expect(starOpacity(-20, 0.7)).toBe(0);
    expect(starOpacity(5, 0)).toBe(0);
  });
});

describe('sunInfo', () => {
  it('reads elevation and day progress from the entity', () => {
    const h = fakeHass({
      states: {
        'sun.sun': st('above_horizon', {
          elevation: 12,
          next_rising: new Date(2026, 11, 11, 7, 40).toISOString(),
          next_setting: new Date(2026, 11, 10, 16, 10).toISOString(),
        }),
      },
    });
    const s = sunInfo(h, 'sun.sun', at(11, 55));
    expect(s.elevation).toBe(12);
    expect(Math.abs(s.dayProgress - 0.5)).toBeLessThan(0.01);
  });
  it('falls back to the clock when the entity is unusable', () => {
    const h = fakeHass({ states: { 'sun.sun': st('unavailable') } });
    expect(Math.abs(sunInfo(h, 'sun.sun', at(13)).elevation - 35)).toBeLessThan(0.01);
    const n = sunInfo(h, 'sun.sun', at(1));
    expect(n.elevation).toBeLessThan(0);
    expect(n.nightProgress).toBeGreaterThan(0);
    expect(n.nightProgress).toBeLessThan(1);
    expect(sunInfo(h, undefined, at(1))).toEqual(n);
    expect(sunInfo(fakeHass(), 'sun.sun', at(1))).toEqual(n);
  });
  it('pins dayProgress in twilight: 0 at dawn, 1 at dusk', () => {
    const next = { next_rising: new Date(2026, 11, 11, 7, 40).toISOString(), next_setting: new Date(2026, 11, 11, 16, 10).toISOString() };
    const dawn = fakeHass({ states: { 'sun.sun': st('below_horizon', { elevation: -3, rising: true, ...next }) } });
    const dusk = fakeHass({ states: { 'sun.sun': st('below_horizon', { elevation: -3, rising: false, ...next }) } });
    expect(sunInfo(dawn, 'sun.sun', at(7)).dayProgress).toBe(0);
    expect(sunInfo(dusk, 'sun.sun', at(16, 30)).dayProgress).toBe(1);
  });
  it('runs the clock fallback in the Home Assistant time zone', () => {
    // 12:00 UTC is 21:00 in Tokyo (night) and 07:00 in New York (sunrise).
    const noonUtc = Date.UTC(2026, 11, 10, 12, 0);
    const tz = (time_zone: string, local = false) =>
      Object.assign(fakeHass(), { config: { time_zone }, locale: { language: 'en', ...(local ? { time_zone: 'local' } : {}) } });
    expect(sunInfo(tz('Asia/Tokyo'), undefined, noonUtc).elevation).toBeLessThan(0);
    expect(sunInfo(tz('Asia/Tokyo'), undefined, noonUtc).dayProgress).toBe(1);
    const ny = sunInfo(tz('America/New_York'), undefined, noonUtc);
    expect(ny.dayProgress).toBe(0);
    expect(Math.abs(ny.elevation)).toBeLessThan(0.01);
    // The profile's "local" setting and an unknown zone use the browser's zone.
    const browser = sunInfo(fakeHass(), undefined, noonUtc);
    expect(sunInfo(tz('Asia/Tokyo', true), undefined, noonUtc)).toEqual(browser);
    expect(sunInfo(tz('Not/AZone'), undefined, noonUtc)).toEqual(browser);
  });
  it('pins dayProgress in the clock fallback: 0 before 07:00, 1 after 19:00', () => {
    expect(sunInfo(fakeHass(), undefined, at(1)).dayProgress).toBe(0);
    expect(sunInfo(fakeHass(), undefined, at(6, 30)).dayProgress).toBe(0);
    expect(sunInfo(fakeHass(), undefined, at(20)).dayProgress).toBe(1);
  });
  it('keeps the elevation when rising or setting is missing or garbage', () => {
    for (const attrs of [{ elevation: 9 }, { elevation: 9, next_rising: 'garbage', next_setting: 'garbage' }]) {
      const s = sunInfo(fakeHass({ states: { 'sun.sun': st('above_horizon', attrs) } }), 'sun.sun', at(10));
      expect(s.elevation).toBe(9);
      expect(s.dayProgress).toBeGreaterThanOrEqual(0);
      expect(s.dayProgress).toBeLessThanOrEqual(1);
    }
  });
});

describe('sunXY and moonXY', () => {
  it('places the sun inside the box', () => {
    expect(sunXY({ elevation: 20, dayProgress: 0.5, nightProgress: 0 }, box)).toEqual({ x: 65, y: 6 });
    expect(sunXY({ elevation: 0, dayProgress: 0.5, nightProgress: 0 }, box)?.y).toBe(58);
    expect(sunXY({ elevation: 40, dayProgress: 0.5, nightProgress: 0 }, box)?.y).toBe(6);
    expect(sunXY({ elevation: -6, dayProgress: 0.5, nightProgress: 0 }, box)).toBeNull();
  });
  it('places the moon only at night, on an arc through the night', () => {
    expect(moonXY({ elevation: -2, dayProgress: 0, nightProgress: 0.5 }, box)).toBeNull();
    const m = moonXY({ elevation: -20, dayProgress: 0, nightProgress: 0.5 }, box)!;
    expect(m.x).toBeGreaterThanOrEqual(64);
    expect(m.x).toBeLessThanOrEqual(66);
    expect(m.y).toBe(box.top);
    // The height follows the night, not the sun's depth.
    expect(moonXY({ elevation: -3.01, dayProgress: 0, nightProgress: 0.5 }, box)?.y).toBe(box.top);
    expect(moonXY({ elevation: -20, dayProgress: 0, nightProgress: 0 }, box)).toEqual({ x: box.x0, y: box.horizon });
    expect(moonXY({ elevation: -20, dayProgress: 0, nightProgress: 1 }, box)).toEqual({ x: box.x1, y: box.horizon });
    const quarter = moonXY({ elevation: -20, dayProgress: 0, nightProgress: 0.25 }, box)!;
    expect(quarter.y).toBe(Math.round(box.horizon - Math.SQRT1_2 * (box.horizon - box.top)));
    expect(moonXY({ elevation: -20, dayProgress: 0, nightProgress: 0.75 }, box)!.y).toBe(quarter.y);
  });
  it('keeps the sun and moon below a text block on the left, easing up past it', () => {
    const clear = { ...box, clear: { x: 84, y: 30, ramp: 12 } };
    for (let p = 0; p <= 1; p += 0.02) {
      for (const pos of [sunXY({ elevation: 25, dayProgress: p, nightProgress: 0 }, clear)!, moonXY({ elevation: -25, dayProgress: 0, nightProgress: p }, clear)!]) {
        if (pos.x <= 84) expect(pos.y, `x ${pos.x}`).toBeGreaterThanOrEqual(30);
      }
    }
    expect(sunXY({ elevation: 25, dayProgress: 0.95, nightProgress: 0 }, clear)!.y).toBe(box.top);
    expect(sunXY({ elevation: 25, dayProgress: 0.5, nightProgress: 0 }, clear)!.y).toBe(30);
    expect(sunXY({ elevation: 25, dayProgress: 0.77, nightProgress: 0 }, clear)!.y).toBeLessThan(30);
    expect(sunXY({ elevation: 25, dayProgress: 0.77, nightProgress: 0 }, clear)!.y).toBeGreaterThan(box.top);
    expect(sunXY({ elevation: 2, dayProgress: 0.2, nightProgress: 0 }, clear)).toEqual(sunXY({ elevation: 2, dayProgress: 0.2, nightProgress: 0 }, box));
  });
});
