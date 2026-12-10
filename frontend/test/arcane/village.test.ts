import { describe, expect, it } from 'vitest';
import { fakeHass, st } from './fake-hass';
import { doorMode, skyWeather, smokeOn, vacuumMode, weatherKind } from '../../src/arcane/village';

const one = (id: string, state: string, attrs: Record<string, unknown> = {}) => fakeHass({ states: { [id]: st(state, attrs) } });

describe('smokeOn', () => {
  it('follows a configured heating entity: on/heat/heating or a number above 0', () => {
    for (const s of ['on', 'heat', 'heating', '1', '2.5']) expect(smokeOn(one('sensor.h', s), 'sensor.h')).toBe(true);
    for (const s of ['off', '0', 'unknown', 'unavailable', '-1']) expect(smokeOn(one('sensor.h', s), 'sensor.h')).toBe(false);
    expect(smokeOn(fakeHass(), 'sensor.missing')).toBe(false);
  });
  it('falls back to any thermostat that is actively heating', () => {
    const h = (a: string) => fakeHass({ states: { 'climate.a': st('heat', { hvac_action: 'idle' }), 'climate.b': st('heat', { hvac_action: a }) } });
    expect(smokeOn(h('heating'), undefined)).toBe(true);
    expect(smokeOn(h('idle'), undefined)).toBe(false);
    expect(smokeOn(fakeHass(), undefined)).toBe(false);
  });
});

describe('doorMode', () => {
  const at = (iso: string, state = 'on') => fakeHass({ states: { 'binary_sensor.d': { state, last_changed: iso, attributes: {} } } });
  const t0 = Date.parse('2026-12-09T20:00:00Z');
  it('is open, then long after five minutes', () => {
    expect(doorMode(at('2026-12-09T20:00:00Z'), 'binary_sensor.d', t0 + 299_000)).toBe('open');
    expect(doorMode(at('2026-12-09T20:00:00Z'), 'binary_sensor.d', t0 + 300_000)).toBe('long');
    expect(doorMode(at('2026-12-09T20:00:00Z', 'open'), 'binary_sensor.d', t0)).toBe('open');
  });
  it('is closed when off and none when missing or unavailable', () => {
    expect(doorMode(at('2026-12-09T20:00:00Z', 'off'), 'binary_sensor.d', t0)).toBe('closed');
    expect(doorMode(at('2026-12-09T20:00:00Z', 'closed'), 'binary_sensor.d', t0)).toBe('closed');
    expect(doorMode(at('2026-12-09T20:00:00Z', 'unavailable'), 'binary_sensor.d', t0)).toBe('none');
    expect(doorMode(fakeHass(), 'binary_sensor.d', t0)).toBe('none');
    expect(doorMode(fakeHass(), undefined, t0)).toBe('none');
  });
});

describe('weatherKind', () => {
  it('maps wet and stormy conditions and ignores the rest', () => {
    const map: Record<string, string> = {
      rainy: 'rain', hail: 'rain', pouring: 'heavy', snowy: 'snow', 'snowy-rainy': 'mix',
      'lightning-rainy': 'storm', lightning: 'flash', partlycloudy: 'none', 'clear-night': 'none', fog: 'none', unavailable: 'none',
    };
    for (const [s, k] of Object.entries(map)) expect(weatherKind(one('weather.w', s), 'weather.w'), s).toBe(k);
    expect(weatherKind(fakeHass(), undefined)).toBe('none');
  });
});

describe('vacuumMode', () => {
  it('maps vacuum states to robot modes', () => {
    const map: Record<string, string> = {
      cleaning: 'roam', returning: 'return', docked: 'park', idle: 'park', paused: 'park', error: 'error', unavailable: 'none', unknown: 'none',
    };
    for (const [s, k] of Object.entries(map)) expect(vacuumMode(one('vacuum.r', s), 'vacuum.r'), s).toBe(k);
    expect(vacuumMode(fakeHass(), undefined)).toBe('none');
  });
});

describe('older browsers', () => {
  it('maps weather and vacuum without Object.hasOwn', () => {
    const o = Object as unknown as { hasOwn?: unknown };
    const saved = o.hasOwn;
    delete o.hasOwn;
    try {
      expect(weatherKind(one('weather.w', 'rainy'), 'weather.w')).toBe('rain');
      expect(vacuumMode(one('vacuum.r', 'cleaning'), 'vacuum.r')).toBe('roam');
      expect(weatherKind(one('weather.w', 'constructor'), 'weather.w')).toBe('none');
    } finally {
      o.hasOwn = saved;
    }
  });
});

describe('skyWeather', () => {
  const sky = (s: string) => skyWeather(one('weather.home', s), 'weather.home');
  const clear = { cover: 0, clouds: 0, speed: 1, mist: 1, snow: false };
  it('maps each weather state to its sky', () => {
    const rows: [string[], object][] = [
      [['sunny', 'clear-night'], clear],
      [['partlycloudy'], { cover: 0.1, clouds: 3, speed: 1, mist: 1, snow: false }],
      [['windy', 'windy-variant'], { cover: 0.15, clouds: 3, speed: 2, mist: 1, snow: false }],
      [['cloudy', 'exceptional'], { cover: 0.55, clouds: 6, speed: 1, mist: 1, snow: false }],
      [['fog'], { cover: 0.5, clouds: 2, speed: 1, mist: 2, snow: false }],
      [['rainy', 'hail'], { cover: 0.65, clouds: 6, speed: 1, mist: 1, snow: false }],
      [['pouring'], { cover: 0.75, clouds: 7, speed: 1, mist: 1, snow: false }],
      [['snowy'], { cover: 0.45, clouds: 5, speed: 1, mist: 1, snow: true }],
      [['snowy-rainy'], { cover: 0.55, clouds: 6, speed: 1, mist: 1, snow: true }],
      [['lightning', 'lightning-rainy'], { cover: 0.8, clouds: 7, speed: 2, mist: 1, snow: false }],
    ];
    for (const [states, want] of rows) for (const s of states) expect(sky(s)).toEqual(want);
  });
  it('is clear for unknown states, prototype keys and missing entities', () => {
    expect(sky('unavailable')).toEqual(clear);
    expect(sky('toString')).toEqual(clear);
    expect(skyWeather(fakeHass(), undefined)).toEqual(clear);
    expect(skyWeather(fakeHass(), 'weather.nope')).toEqual(clear);
  });
});
