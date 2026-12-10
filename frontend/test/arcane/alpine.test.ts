import { describe, expect, it } from 'vitest';
import { fakeHass, st } from './fake-hass';
import { alpineScene, VIEW, type Layout, type SceneInput } from '../../src/arcane/alpine';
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
const durations = (svg: string): number[] =>
  all(svg, 'g.cloud').map(g => Number(/animation-duration:\s*([\d.]+)s/.exec(g.getAttribute('style') ?? '')?.[1]));

describe('alpineScene', () => {
  it('exposes the two view boxes', () => {
    expect(VIEW.phone).toEqual({ w: 130, h: 70, box: '0 0 130 70', aspect: 'xMidYMax meet' });
    expect(VIEW.wide).toEqual({ w: 430, h: 57, box: '0 0 430 57', aspect: 'xMinYMax slice' });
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

  it('draws as many clouds as the weather asks for', () => {
    expect(all(scene({ weather: wx('cloudy') }).svg, 'g.cloud')).toHaveLength(6);
    expect(all(scene({ weather: wx('pouring') }).svg, 'g.cloud')).toHaveLength(7);
    expect(all(scene().svg, 'g.cloud')).toHaveLength(0);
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
        for (const state of ['snowy', 'fog', 'lightning']) {
          const { svg } = scene({ layout, sun, weather: wx(state), fall: 'mix', lit: 5 });
          expect(svg).not.toMatch(/(?:x|y|width|height)="-?\d*\.\d/);
        }
      }
    }
  });

  it('stays within the element budget in the worst case', () => {
    for (const layout of ['phone', 'wide'] as Layout[]) {
      const { svg } = scene({ layout, sun: night, weather: wx('snowy'), fall: 'snow', lit: 5 });
      expect(countElements(svg)).toBeLessThanOrEqual(1500);
    }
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
