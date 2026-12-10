import { describe, expect, it } from 'vitest';
import { fakeHass, st } from './fake-hass';
import { alpineScene, DRIFT, VIEW, type Layout, type SceneInput } from '../../src/arcane/alpine';
import { countElements } from '../../src/arcane/pixel';
import type { SunInfo } from '../../src/arcane/sky';
import { skyWeather, type SkyWeather, type WeatherKind } from '../../src/arcane/village';

const day: SunInfo = { elevation: 15, dayProgress: 0.5, nightProgress: 0 };
const night: SunInfo = { elevation: -25, dayProgress: 0, nightProgress: 0.5 };
const wx = (state: string): SkyWeather => skyWeather(fakeHass({ states: { 'weather.home': st(state) } }), 'weather.home');
const clear = wx('sunny');

const scene = (o: Partial<SceneInput> = {}) =>
  alpineScene({ layout: 'phone', sun: day, weather: clear, fall: 'none', lit: 0, ...o });

/** Parses the scene's inner markup inside an <svg> so it can be queried. */
const dom = (svg: string): HTMLElement => {
  const div = document.createElement('div');
  div.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">${svg}</svg>`;
  return div;
};
const all = (svg: string, sel: string): Element[] => [...dom(svg).querySelectorAll(sel)];
const num = (el: Element, a: string): number => Number(el.getAttribute(a));

/** Bounding box, in scene units, of the rects and polygons in `els`. */
const bbox = (els: Element[]) => {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const e of els) {
    if (e.tagName.toLowerCase() === 'rect') {
      xs.push(num(e, 'x'), num(e, 'x') + num(e, 'width'));
      ys.push(num(e, 'y'), num(e, 'y') + num(e, 'height'));
    } else {
      for (const p of (e.getAttribute('points') ?? '').trim().split(/\s+/)) {
        const [x, y] = p.split(',').map(Number);
        xs.push(x);
        ys.push(y);
      }
    }
  }
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
};
const parts = (g: Element) => [...g.querySelectorAll(':scope > rect, :scope > polygon')];
const durations = (svg: string): number[] =>
  all(svg, 'g.cloud').map(g => Number(/animation-duration:\s*([\d.]+)s/.exec(g.getAttribute('style') ?? '')?.[1]));

/** Each cloud's duration, delay and horizontal extent (relative to its drift offset). */
const cloudsOf = (svg: string) =>
  all(svg, 'g.cloud').map(g => {
    const style = g.getAttribute('style') ?? '';
    const { left, right } = bbox(parts(g));
    return {
      dur: Number(/animation-duration:\s*([\d.]+)s/.exec(style)![1]),
      delay: Number(/animation-delay:\s*(-?[\d.]+)s/.exec(style)![1]),
      left,
      right,
    };
  });

/** Where a cloud's drift has taken it `t` seconds after the scene was mounted (steps() of one unit). */
const driftX = (layout: Layout, c: { dur: number; delay: number }, t: number): number => {
  const { from, to } = DRIFT[layout];
  const frac = (((t - c.delay) % c.dur) + c.dur) % c.dur / c.dur;
  return from + Math.floor(frac * (to - from));
};

/** The part of the scene a card of w x h px shows: `meet` scale, anchored bottom (and left for wide). */
const viewport = (layout: Layout, w: number, h: number) => {
  const v = VIEW[layout];
  const k = Math.min(w / v.w, h / v.h);
  const uw = w / k;
  const x0 = layout === 'wide' ? 0 : (v.w - uw) / 2;
  return { x0, x1: x0 + uw, y0: v.h - h / k, y1: v.h };
};

describe('alpineScene', () => {
  it('exposes the two view boxes', () => {
    expect(VIEW.phone).toEqual({ w: 130, h: 70, box: '0 0 130 70', aspect: 'xMidYMax meet' });
    expect(VIEW.wide).toEqual({ w: 430, h: 57, box: '0 0 430 57', aspect: 'xMinYMax meet' });
  });

  it('lights the first slots in order by daylight, without halos', () => {
    const { svg } = scene({ lit: 3 });
    const wins = all(svg, 'rect.win');
    expect(wins).toHaveLength(5);
    expect(all(svg, '.win.lit')).toHaveLength(3);
    expect(wins.map(w => w.classList.contains('lit'))).toEqual([true, true, true, false, false]);
    expect(all(svg, '.halo')).toHaveLength(0);
    for (const w of all(svg, '.win.lit')) expect(w.getAttribute('style')).toMatch(/animation-delay/);
  });

  it('adds halos at night only for lit windows', () => {
    expect(all(scene({ sun: night, lit: 3 }).svg, '.halo').length).toBeGreaterThanOrEqual(3);
    const dark = scene({ sun: night, lit: 0 }).svg;
    expect(all(dark, '.win.lit')).toHaveLength(0);
    expect(all(dark, '.halo')).toHaveLength(0);
  });

  it('draws the weather clouds per view width, scaled up to the whole drift path', () => {
    // Phone: the drift path is 430 units, the 390 px view 130; wide: 925 units over a 430-unit (1280 px) view.
    expect(all(scene({ weather: wx('partlycloudy') }).svg, 'g.cloud')).toHaveLength(10);
    expect(all(scene({ weather: wx('cloudy') }).svg, 'g.cloud')).toHaveLength(20);
    expect(all(scene({ weather: wx('pouring') }).svg, 'g.cloud')).toHaveLength(23);
    expect(all(scene({ layout: 'wide', weather: wx('cloudy') }).svg, 'g.cloud')).toHaveLength(13);
    expect(all(scene().svg, 'g.cloud')).toHaveLength(0);
  });

  it('keeps at least two partly-cloudy clouds over the phone view at any time', () => {
    for (const clock of [0, 1234.5, 86_399, 1_765_000_000]) {
      const cs = cloudsOf(scene({ weather: wx('partlycloudy'), clock }).svg);
      for (const t of [0, 7, 19, 33, 48, 61, 77, 95, 140, 333]) {
        const over = cs.filter(c => {
          const x = driftX('phone', c, t);
          return x + c.right > 0 && x + c.left < 130;
        });
        expect(over.length, `clock ${clock}, t ${t}`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('keeps the cloud drift continuous when the scene is rebuilt later', () => {
    for (const layout of ['phone', 'wide'] as Layout[]) {
      const t0 = 1_765_000_000;
      const a = cloudsOf(scene({ layout, weather: wx('cloudy'), clock: t0 }).svg);
      for (const dt of [61, 300, 3600]) {
        const b = cloudsOf(scene({ layout, weather: wx('cloudy'), clock: t0 + dt }).svg);
        expect(b.length).toBe(a.length);
        a.forEach((c, k) => {
          // dt seconds into the old scene, each cloud is where the new scene starts it (within one step).
          expect(Math.abs(driftX(layout, c, dt) - driftX(layout, b[k], 0)), `${layout} ${dt} ${k}`).toBeLessThanOrEqual(1);
        });
      }
    }
  });

  it('drifts clouds faster in storms', () => {
    const storm = durations(scene({ weather: wx('lightning') }).svg);
    expect(storm.length).toBeGreaterThan(0);
    for (const d of storm) expect(d).toBeLessThanOrEqual(55);
    const calm = durations(scene({ weather: wx('partlycloudy') }).svg);
    expect(calm.length).toBeGreaterThan(0);
    for (const d of calm) {
      expect(d).toBeGreaterThanOrEqual(70);
      expect(d).toBeLessThanOrEqual(110);
    }
    for (const g of all(scene({ weather: wx('cloudy') }).svg, 'g.cloud')) {
      expect(g.getAttribute('style')).toMatch(/animation-delay:\s*-[\d.]+s/);
    }
  });

  it('adds snow overlays only while snowing; mountain snowcaps are not overlays', () => {
    expect(all(scene({ weather: wx('snowy') }).svg, '.snow').length).toBeGreaterThan(0);
    expect(all(scene({ weather: wx('rainy') }).svg, '.snow')).toHaveLength(0);
    expect(all(scene().svg, '.snow')).toHaveLength(0);
  });

  it('draws fall particles for the weather kind', () => {
    const count = (fall: WeatherKind) => {
      const { svg } = scene({ fall });
      return { drop: all(svg, 'rect.drop').length, flake: all(svg, 'rect.flake').length, flash: all(svg, 'rect.flash').length };
    };
    const rain = count('rain');
    expect(rain.drop).toBeGreaterThan(0);
    expect(rain.flake).toBe(0);
    const mixed = count('mix');
    expect(mixed.drop).toBeGreaterThan(0);
    expect(mixed.flake).toBeGreaterThan(0);
    expect(count('storm').flash).toBeGreaterThan(0);
    expect(count('none')).toEqual({ drop: 0, flake: 0, flash: 0 });
  });

  it('shows the sun by day and the moon at night', () => {
    const d = scene().svg;
    const n = scene({ sun: night }).svg;
    expect(all(d, 'g.sun')).toHaveLength(1);
    expect(all(d, 'g.moon')).toHaveLength(0);
    expect(all(n, 'g.sun')).toHaveLength(0);
    expect(all(n, 'g.moon')).toHaveLength(1);
  });

  it('keeps stars on the grid inside g.tw and reports light, stars and top colour', () => {
    const n = scene({ sun: night });
    expect(all(n.svg, 'g.tw > rect.star').length).toBeGreaterThan(0);
    expect(n.light).toBe(0);
    expect(n.stars).toBeGreaterThan(0);
    expect(n.top).toMatch(/^#[0-9a-f]{6}$/);
    const d = scene();
    expect(d.light).toBe(1);
    expect(d.stars).toBe(0);
    expect(all(d.svg, 'rect.star')).toHaveLength(0);
  });

  it('puts every coordinate on the integer grid', () => {
    for (const layout of ['phone', 'wide'] as Layout[]) {
      for (const sun of [day, night, { elevation: 2, dayProgress: 0.93, nightProgress: 0 }]) {
        for (const state of ['snowy', 'fog', 'lightning', 'partlycloudy']) {
          const { svg } = scene({ layout, sun, weather: wx(state), fall: 'mix', lit: 5 });
          expect(svg).not.toMatch(/(?:x|y|width|height)="-?\d*\.\d/);
        }
      }
    }
  });

  it('stays within the element budget in the worst case', () => {
    const cases: [string, WeatherKind][] = [['snowy', 'snow'], ['snowy-rainy', 'mix'], ['pouring', 'heavy'], ['lightning-rainy', 'storm'], ['cloudy', 'none']];
    for (const layout of ['phone', 'wide'] as Layout[]) {
      for (const sun of [night, day, { elevation: -4, dayProgress: 1, nightProgress: 0.02 }]) {
        for (const [state, fall] of cases) {
          const { svg } = scene({ layout, sun, weather: wx(state), fall, lit: 5 });
          expect(countElements(svg), `${layout} ${state}`).toBeLessThanOrEqual(1500);
        }
      }
    }
  });

  it('twinkles the stars in a few shared groups, not one animation per star', () => {
    for (const layout of ['phone', 'wide'] as Layout[]) {
      const svg = scene({ layout, sun: night }).svg;
      expect(all(svg, 'g.tw').length).toBeLessThanOrEqual(4);
      expect(all(svg, 'g.tw > rect.star').length).toBeGreaterThan(50);
    }
  });

  it('draws the clouds in front of the mist and behind the pine row', () => {
    const els = all(scene({ weather: wx('fog') }).svg, '*');
    const mist = els.findIndex(e => e.classList.contains('mist'));
    const cloud = els.findIndex(e => e.classList.contains('cloud'));
    const meadow = els.findIndex(e => e.classList.contains('meadow'));
    expect(mist).toBeGreaterThanOrEqual(0);
    expect(cloud).toBeGreaterThan(mist);
    expect(meadow).toBeGreaterThan(cloud);
  });

  it('softens the mist band with a fainter row above and below', () => {
    const g = all(scene({ weather: wx('fog') }).svg, 'g.mist');
    expect(g).toHaveLength(1);
    const rows = [...g[0].querySelectorAll('rect')];
    expect(rows).toHaveLength(3);
    const [band, above, below] = rows;
    expect(num(above, 'y')).toBe(num(band, 'y') - 1);
    expect(num(below, 'y')).toBe(num(band, 'y') + num(band, 'height'));
    for (const r of [above, below]) {
      expect(num(r, 'height')).toBe(1);
      expect(r.getAttribute('style')).toMatch(/opacity:0\.50/);
    }
  });

  it('fills every wide card from 900 to 2560 px with sky, landscape and its sun, moon and clouds', () => {
    const noon = { elevation: 20, dayProgress: 0.5, nightProgress: 0 };
    for (const [w, h] of [[900, 213], [1000, 170], [1280, 170], [1564, 170], [1900, 170], [2560, 170]]) {
      const v = viewport('wide', w, h);
      const day = scene({ layout: 'wide', sun: noon, weather: wx('partlycloudy') });
      const rects = all(day.svg, 'rect');
      const covers = (x: number, y: number) => rects.some(r => num(r, 'x') <= x && num(r, 'x') + num(r, 'width') >= x && num(r, 'y') <= y && num(r, 'y') + num(r, 'height') >= y);
      for (const [x, y] of [[v.x0, v.y0], [v.x1, v.y0], [v.x0, v.y1], [v.x1, v.y1]]) expect(covers(x, y), `${w} sky at ${x},${y}`).toBe(true);
      const meadow = all(day.svg, '.meadow').flatMap(m => (m.getAttribute('points') ?? '').trim().split(/\s+/).map(p => Number(p.split(',')[0])));
      expect(Math.max(...meadow), `${w} meadow`).toBeGreaterThanOrEqual(v.x1);
      // The disc of the sun or moon and each cloud body (not the faint halo rings) lie inside the view.
      const inside = (el: Element) => {
        const b = bbox(parts(el));
        return b.top >= v.y0 && b.bottom <= v.y1;
      };
      expect(inside(all(day.svg, 'g.sun')[0]), `${w} sun`).toBe(true);
      for (const c of all(day.svg, 'g.cloud')) expect(inside(c), `${w} cloud`).toBe(true);
      for (const c of all(scene({ layout: 'wide', weather: wx('pouring') }).svg, 'g.cloud')) expect(inside(c), `${w} cloud`).toBe(true);
      const moon = all(scene({ layout: 'wide', sun: night }).svg, 'g.moon')[0];
      expect(inside(moon), `${w} moon`).toBe(true);
      expect(DRIFT.wide.to, `${w} drift`).toBeGreaterThanOrEqual(v.x1);
    }
  });

  it('reports the door colour for the light level', () => {
    expect(scene().door).toBe('#6a3e22');
    expect(scene({ sun: night }).door).toBe('#24160f');
  });

  it('places the phone landscape wide and the buildings in the middle', () => {
    const s = scene({ lit: 5 });
    for (const w of all(s.svg, 'rect.win')) {
      expect(num(w, 'x')).toBeGreaterThanOrEqual(0);
      expect(num(w, 'x') + num(w, 'width')).toBeLessThanOrEqual(130);
    }
    expect(s.anchors.door).toBeDefined();
    expect(s.anchors.chimney).toBeDefined();
    expect(s.anchors.robot).toBeDefined();
    const door = s.anchors.door!;
    expect(door.x).toBeGreaterThanOrEqual(0);
    expect(door.x + door.w).toBeLessThanOrEqual(130);
    const rects = all(s.svg, 'rect');
    expect(rects.some(r => num(r, 'x') <= -130 && num(r, 'x') + num(r, 'width') >= 260)).toBe(true);
    expect(rects.some(r => num(r, 'y') <= -30)).toBe(true);
  });

  it('spreads phone stars over the whole phone sky', () => {
    const stars = all(scene({ sun: night }).svg, 'rect.star');
    const xs = stars.map(r => num(r, 'x'));
    const ys = stars.map(r => num(r, 'y'));
    expect(Math.min(...xs)).toBeLessThanOrEqual(-100);
    expect(Math.max(...xs)).toBeGreaterThanOrEqual(230);
    expect(Math.min(...ys)).toBeLessThanOrEqual(-20);
    expect(Math.max(...ys)).toBeLessThanOrEqual(34);
    const middle = stars.filter(r => num(r, 'x') >= 0 && num(r, 'x') < 130 && num(r, 'y') >= -6 && num(r, 'y') < 34);
    expect(middle.length).toBeGreaterThanOrEqual(20);
    expect(middle.length).toBeLessThanOrEqual(50);
  });

  it('spreads phone rain and snow over the margins at about the same middle density', () => {
    for (const [fall, sel] of [['rain', 'rect.drop'], ['snow', 'rect.flake']] as [WeatherKind, string][]) {
      const xs = all(scene({ fall }).svg, sel).map(r => num(r, 'x'));
      expect(Math.min(...xs)).toBeLessThanOrEqual(-100);
      expect(Math.max(...xs)).toBeGreaterThanOrEqual(230);
      const middle = xs.filter(x => x >= 0 && x < 130).length;
      expect(middle).toBeGreaterThanOrEqual(8);
      expect(middle).toBeLessThanOrEqual(22);
    }
  });

  it('draws a dark doorway on phone (the header adds the leaf) and a closed door on wide', () => {
    const doorRect = (layout: Layout) =>
      all(scene({ layout }).svg, 'rect').find(r => num(r, 'x') === 25 && num(r, 'y') === 52 && num(r, 'width') === 5 && num(r, 'height') === 7);
    const phone = doorRect('phone');
    const wide = doorRect('wide');
    expect(phone).toBeDefined();
    expect(wide).toBeDefined();
    expect(phone!.getAttribute('fill')).not.toBe(wide!.getAttribute('fill'));
  });

  it('keeps the wide buildings in the left third with no phone anchors', () => {
    const s = scene({ layout: 'wide', lit: 5 });
    const wins = all(s.svg, 'rect.win');
    expect(wins).toHaveLength(5);
    for (const w of wins) {
      expect(num(w, 'x')).toBeGreaterThanOrEqual(0);
      expect(num(w, 'x') + num(w, 'width')).toBeLessThanOrEqual(143);
    }
    expect(s.anchors.door).toBeUndefined();
    expect(s.anchors.chimney).toBeUndefined();
    expect(s.anchors.robot).toBeUndefined();
    const meadow = all(s.svg, '.meadow');
    expect(meadow.length).toBeGreaterThan(0);
    const xs = meadow.flatMap(m => (m.getAttribute('points') ?? '').trim().split(/\s+/).map(p => Number(p.split(',')[0])));
    expect(Math.max(...xs)).toBeGreaterThanOrEqual(430);
  });

  it('is deterministic', () => {
    const i: SceneInput = { layout: 'wide', sun: night, weather: wx('snowy'), fall: 'mix', lit: 4 };
    expect(alpineScene(i).svg).toBe(alpineScene({ ...i }).svg);
    expect(scene({ weather: wx('cloudy') }).svg).toBe(scene({ weather: wx('cloudy') }).svg);
  });
});
