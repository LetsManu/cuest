import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectClean, fakeHass, mount, st, text } from './fake-hass';
import { CuestArcaneHeader, sunSteps } from '../../src/arcane/header';
import { clockLine } from '../../src/arcane/format';
import { skyColors } from '../../src/arcane/sky';
import '../../src/arcane/orb';

const TAG = 'cuest-arcane-header';
const root = (el: HTMLElement) => el.shadowRoot!;

const lights = (on: number) => ({
  'light.a': st(on >= 1 ? 'on' : 'off'),
  'light.b': st(on >= 2 ? 'on' : 'off'),
  'light.c': st(on >= 3 ? 'on' : 'off'),
  'light.d': st(on >= 4 ? 'on' : 'off'),
  'light.all': st('on', { entity_id: ['light.a', 'light.b'] }),
});

const NEXT = { next_rising: new Date(2026, 10, 25, 7, 30).toISOString(), next_setting: new Date(2026, 10, 25, 16, 30).toISOString() };
/** A sun.sun entity at the given elevation. */
const sun = (elevation: number) => ({ 'sun.sun': st(elevation > 0 ? 'above_horizon' : 'below_horizon', { elevation, ...NEXT }) });
const NIGHT = sun(-25);
const DAY = sun(15);
const css = () => CuestArcaneHeader.styles.map((s) => (s as { cssText: string }).cssText).join('\n');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 24, 16, 40, 0));
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('header phone', () => {
  it('lights windows by share of lights on, ignoring groups', async () => {
    const el = await mount(TAG, {}, fakeHass({ states: { ...lights(3), ...NIGHT } }));
    expect(root(el).querySelectorAll('.win').length).toBe(5);
    expect(root(el).querySelectorAll('.win.lit').length).toBe(4);
  });

  it('keeps every window dark when nothing is on', async () => {
    const el = await mount(TAG, {}, fakeHass({ states: lights(0) }));
    expect(root(el).querySelectorAll('.win.lit').length).toBe(0);
  });

  it('lights one window for a single light on of many', async () => {
    const states: Record<string, ReturnType<typeof st>> = {};
    for (let i = 0; i < 20; i++) states[`light.l${i}`] = st(i === 0 ? 'on' : 'off');
    const el = await mount(TAG, {}, fakeHass({ states }));
    expect(root(el).querySelectorAll('.win.lit').length).toBe(1);
  });

  it('shows title, clock line and mood; village is hidden from assistive tech', async () => {
    const el = await mount(TAG, {}, fakeHass({ states: lights(1) }));
    expect(root(el).querySelector('h1')!.textContent).toBe('Cuest Home');
    expect(text(el)).toContain('Tuesday 16:40 · the house is happy');
    expect(root(el).querySelector('svg.village')!.getAttribute('aria-hidden')).toBe('true');
    expect(root(el).querySelector('svg.village .chimney')).not.toBeNull();
    expectClean(el);
  });

  it('shows configured temperatures and omits missing ones', async () => {
    const h = fakeHass({ states: { ...lights(1), 'sensor.outside': st('-0.7'), 'sensor.inside': st('21.5') } });
    const el = await mount(TAG, { outside: 'sensor.outside', inside: 'sensor.inside' }, h);
    expect(text(el)).toContain('-0.7° outside');
    expect(text(el)).toContain('21.5° inside');
  });

  it('omits the line for a missing or unavailable decorative entity', async () => {
    const h = fakeHass({ states: { ...lights(1), 'sensor.inside': st('unavailable') } });
    const el = await mount(TAG, { outside: 'sensor.outside', inside: 'sensor.inside' }, h);
    expect(text(el)).not.toContain('outside');
    expect(text(el)).not.toContain('inside');
    expect(root(el).querySelector('.warn')).toBeNull();
    expectClean(el);
  });

  it('re-renders when the outside temperature changes', async () => {
    const el = await mount<{ hass: unknown }>(TAG, { outside: 'sensor.outside' }, fakeHass({ states: { 'sensor.outside': st('1') } }));
    expect(text(el)).toContain('1° outside');
    el.hass = fakeHass({ states: { 'sensor.outside': st('2') } });
    await (el as unknown as { updateComplete: Promise<boolean> }).updateComplete;
    expect(text(el)).toContain('2° outside');
  });

  it('re-renders when the inside temperature changes', async () => {
    const el = await mount<{ hass: unknown }>(TAG, { inside: 'sensor.inside' }, fakeHass({ states: { 'sensor.inside': st('20') } }));
    expect(text(el)).toContain('20° inside');
    el.hass = fakeHass({ states: { 'sensor.inside': st('22') } });
    await (el as unknown as { updateComplete: Promise<boolean> }).updateComplete;
    expect(text(el)).toContain('22° inside');
  });

  it('draws the village on the pixel grid, bottom-centred at 210 px', async () => {
    const el = await mount(TAG, {}, fakeHass({ states: lights(1) }));
    const svg = root(el).querySelector('svg.village')!;
    expect(svg.getAttribute('width')).toBe('100%');
    expect(svg.getAttribute('height')).toBe('210');
    expect(svg.getAttribute('viewBox')).toBe('0 0 130 70');
    expect(svg.getAttribute('preserveAspectRatio')).toBe('xMidYMax meet');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('shape-rendering')).toBe('crispEdges');
    expect(css()).toMatch(/\.village\{[^}]*width:100%/);
  });

  it('fills a gap above the scene with sky on cards narrower than 390 px', async () => {
    const el = await mount(TAG, {}, fakeHass({ states: { ...lights(1), ...DAY } }));
    const sky = root(el).querySelector<HTMLElement>('.sky')!;
    expect(sky.getAttribute('style')).toContain(`background:${skyColors(15, 0).top}`);
    // The scene itself paints sky above the viewBox, from y -30.
    const ys = Array.from(root(el).querySelectorAll('svg.village > rect')).map((r) => Number(r.getAttribute('y')));
    expect(Math.min(...ys)).toBeLessThanOrEqual(-30);
  });

  it('backs only the small text with tight dark plates and keeps the sky undimmed', async () => {
    const el = await mount(TAG, { outside: 'sensor.o' }, fakeHass({ states: { 'sensor.o': st('3'), ...DAY } }));
    expect(root(el).querySelector('.scrim')).toBeNull();
    expect(root(el).querySelector('.status')!.classList.contains('textplate')).toBe(true);
    expect(root(el).querySelector('.temps')!.classList.contains('textplate')).toBe(true);
    expect(root(el).querySelector('h1')!.classList.contains('textplate')).toBe(false);
    const rule = css().match(/\.textplate\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toMatch(/background:rgba\(12,\s*14,\s*32,\s*\.62\)/);
    expect(rule![1]).toMatch(/border-radius:6px/);
    expect(rule![1]).toMatch(/padding:2px 8px/);
    expect(rule![1]).toMatch(/width:fit-content/);
    expect(css()).toMatch(/text-shadow:0 1px 0 rgba\(0,\s*0,\s*0,\s*\.55\),\s*0 0 3px rgba\(0,\s*0,\s*0,\s*\.45\)/);
  });

  it('outlines the title two units wide on every side', () => {
    const rule = css().match(/\.sky h1\{text-shadow:([^}]*)\}/);
    expect(rule).not.toBeNull();
    for (const off of ['2px 0 0', '-2px 0 0', '0 2px 0', '0 -2px 0', '2px 2px 0', '-2px -2px 0']) expect(rule![1], off).toContain(off);
  });

  it('is a rounded card like the others', async () => {
    const css = CuestArcaneHeader.styles.map((s) => (s as { cssText: string }).cssText).join('\n');
    expect(css).toMatch(/--arc-radius:18px/);
    expect(css).toMatch(/\.sky\{[^}]*border-radius:var\(--arc-radius\)/);
    expect(css).toMatch(/\.panel\{[^}]*border-radius:var\(--arc-radius\)/);
    const el = await mount(TAG, {}, fakeHass({ states: lights(1) }));
    expect(root(el).querySelector('.sky')).not.toBeNull();
  });

  it('keeps the wide orbs in a compact row of three on narrow cards', async () => {
    const css = CuestArcaneHeader.styles.map((s) => (s as { cssText: string }).cssText).join('\n');
    expect(css).toMatch(/:host\{[^}]*container-type:inline-size/);
    const m = css.match(/@container \(max-width:\s*600px\)\{(.*?)\n\s*\}/s);
    expect(m).not.toBeNull();
    expect(m![1]).toMatch(/\.orbrow\{[^}]*display:grid[^}]*repeat\(var\(--orbs/);
    expect(m![1]).toMatch(/\.orbitem svg\.orb\{[^}]*width:56px[^}]*height:56px/);
    const el = await mount(TAG, { variant: 'wide', orbs: [{ preset: 'online' }, { preset: 'lights' }, { preset: 'health' }] }, fakeHass({ states: lights(1) }));
    expect(root(el).querySelector('.orbrow .orbitem svg.orb')).not.toBeNull();
  });

  it('sets --orbs from the orb count so a 4th orb does not wrap alone', async () => {
    const mk = (n: number) => mount(TAG, { variant: 'wide', orbs: Array.from({ length: n }, () => ({ preset: 'online' })) }, fakeHass({ states: lights(1) }));
    for (const n of [1, 3, 4]) {
      const el = await mk(n);
      expect(root(el).querySelector<HTMLElement>('.orbrow')!.getAttribute('style')).toMatch(new RegExp(`--orbs:\\s*${n}\\b`));
    }
  });

  it('flickers lit windows but honours reduced motion', () => {
    expect(css()).toMatch(/\.win\.lit\{[^}]*animation:flicker 4s/);
    expect(css()).toMatch(/@media \(prefers-reduced-motion: reduce\)\{[^}]*\.win\.lit\{animation:none\}/);
  });
});

describe('header title and section', () => {
  it('renders a page title with an optional link and no village, clock or timers', async () => {
    const el = await mount(TAG, { variant: 'title', title: 'Quest board', link: { name: 'Home', path: '/system-ok/ok' } }, fakeHass({ states: lights(1) }));
    expect(root(el).querySelector('h1')!.textContent).toBe('Quest board');
    expect(root(el).querySelector('svg.village')).toBeNull();
    expect(root(el).querySelector('.star')).toBeNull();
    expect(text(el)).not.toContain('16:40');
    expect(vi.getTimerCount()).toBe(0);
    const spy = vi.fn();
    window.addEventListener('location-changed', spy);
    const link = root(el).querySelector<HTMLButtonElement>('button.link')!;
    expect(link.textContent).toBe('Home');
    link.click();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(location.pathname).toBe('/system-ok/ok');
    window.removeEventListener('location-changed', spy);
    expectClean(el);
  });

  it('renders a section heading as h2 on its own dusk plate', async () => {
    const el = await mount(TAG, { variant: 'section', title: 'Scenes' }, fakeHass());
    expect(root(el).querySelector('h2')!.textContent).toBe('Scenes');
    expect(root(el).querySelector('h1')).toBeNull();
    expect(root(el).querySelector('.plate')).not.toBeNull();
    expect(root(el).querySelector('button')).toBeNull();
  });

  it('paints headings independent of the Home Assistant theme', () => {
    const css = CuestArcaneHeader.styles.map((s) => (s as { cssText: string }).cssText).join('\n');
    expect(css).toMatch(/\.plate\{background:#14172A;border-radius:var\(--arc-radius\)\}/);
    expect(css).toMatch(/h1\{[^}]*font-weight:700[^}]*color:#F7D27A[^}]*font-size:28px/);
    expect(css).toMatch(/h2\{[^}]*font-family:'Pixelify Sans'[^}]*font-weight:700[^}]*font-size:18px[^}]*color:#F7D27A/);
    expect(css).toMatch(/\.heading\.plate\{border-radius:6px\}/);
    expect(css).toMatch(/\.heading \.link\{[^}]*min-height:44px[^}]*text-decoration:underline/);
  });

  it('checks title and link options', () => {
    const c = document.createElement(TAG) as unknown as { setConfig(c: unknown): void };
    expect(() => c.setConfig({ variant: 'title' })).toThrow(/"title" is required for variant: title/);
    expect(() => c.setConfig({ variant: 'section', title: 'x', link: 'home' })).toThrow(/"link" must be an object/);
    expect(() => c.setConfig({ variant: 'section', title: 'x', link: { name: 'Home' } })).toThrow(/"path" is required/);
    expect(() => c.setConfig({ link: { name: 'Home', path: '/' } })).toThrow(/"link" works only with variant: title or section/);
  });
});

describe('header clock', () => {
  it('moves to the next minute on the boundary and clears timers on disconnect', async () => {
    const el = await mount(TAG, {}, fakeHass({ states: lights(1) }));
    expect(text(el)).toContain('16:40');
    vi.advanceTimersByTime(60_000);
    await (el as unknown as { updateComplete: Promise<boolean> }).updateComplete;
    expect(text(el)).toContain('16:41');
    vi.advanceTimersByTime(60_000);
    await (el as unknown as { updateComplete: Promise<boolean> }).updateComplete;
    expect(text(el)).toContain('16:42');
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("uses Home Assistant's time zone unless the user picked their own", async () => {
    vi.setSystemTime(new Date(Date.UTC(2026, 10, 24, 15, 40)));
    const withTz = (time_zone?: 'local' | 'server') =>
      Object.assign(fakeHass({ states: lights(1) }), { config: { time_zone: 'Asia/Tokyo' }, locale: { language: 'en', ...(time_zone ? { time_zone } : {}) } });
    const server = await mount(TAG, {}, withTz('server'));
    expect(text(server)).toContain('Wednesday 00:40 · the house is happy');
    const unset = await mount(TAG, {}, withTz());
    expect(text(unset)).toContain('Wednesday 00:40');
    const local = await mount(TAG, {}, withTz('local'));
    expect(text(local)).toContain(`${clockLine(new Date(), 'en')} · the house is happy`);
    const wide = await mount(TAG, { variant: 'wide' }, withTz('server'));
    expect(text(wide)).toContain('Wednesday 00:40');
  });

  it('aligns the first tick to the minute boundary', async () => {
    vi.setSystemTime(new Date(2026, 10, 24, 16, 40, 45));
    const el = await mount(TAG, {}, fakeHass({ states: lights(1) }));
    vi.advanceTimersByTime(15_000);
    await (el as unknown as { updateComplete: Promise<boolean> }).updateComplete;
    expect(text(el)).toContain('16:41');
  });
});

describe('header wide', () => {
  const states = {
    ...lights(1),
    'sensor.outside': st('-0.7'),
    'sensor.b1_battery': st('3', { device_class: 'battery', unit_of_measurement: '%' }),
  };
  const orbs = [{ preset: 'online' }, { preset: 'health' }, { preset: 'lights' }];

  it('shows the village, a larger title and three 72px orbs', async () => {
    const el = await mount(TAG, { variant: 'wide', outside: 'sensor.outside', orbs }, fakeHass({ states }));
    const village = root(el).querySelector('svg.village')!;
    expect(village).not.toBeNull();
    const svgs = root(el).querySelectorAll('svg[role="img"]');
    expect(svgs.length).toBe(3);
    for (const s of Array.from(svgs)) expect(s.getAttribute('width')).toBe('72');
    expect(new Set(Array.from(root(el).querySelectorAll('clipPath')).map((c) => c.id)).size).toBe(3);
    expect(text(el)).toContain('Tuesday 16:40 · the house is happy · -0.7° outside');
    expect(text(el)).toContain('Mana · online');
    expect(root(el).querySelectorAll('.spin').length).toBe(0);
    for (const c of Array.from(root(el).querySelectorAll('circle[r="54"]'))) expect(c.getAttribute('stroke-width')).toBe('5');
    expect(root(el).querySelector('.orbitem .val')!.classList.contains('num')).toBe(true);
    expect(css()).toMatch(/\.orbitem \.val\{[^}]*font-family:Inter[^}]*font-weight:700[^}]*tabular-nums/);
    expect(css()).not.toMatch(/drop-shadow/);
    expect(text(el)).toContain('Glow · 1 light on');
    expectClean(el);
  });

  it('shows the whole wide village from the bottom-left of a 170 px sky, with the title left-aligned over it', async () => {
    const el = await mount(TAG, { variant: 'wide' }, fakeHass({ states }));
    const svg = root(el).querySelector('svg.village')!;
    expect(svg.getAttribute('viewBox')).toBe('0 0 430 57');
    expect(svg.getAttribute('preserveAspectRatio')).toBe('xMinYMax meet');
    expect(css()).toMatch(/\.inner\{[^}]*margin:0;/);
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('shape-rendering')).toBe('crispEdges');
    expect(css()).toMatch(/\.sky\.wide\{[^}]*min-height:170px/);
    expect(root(el).querySelector('.scrim')).toBeNull();
  });

  it('backs the wide status line and each orb label with a plate', async () => {
    const el = await mount(TAG, { variant: 'wide', orbs }, fakeHass({ states }));
    expect(root(el).querySelector('.status')!.classList.contains('textplate')).toBe(true);
    const items = root(el).querySelectorAll('.orbitem');
    expect(items.length).toBe(3);
    for (const it of Array.from(items)) {
      const plate = it.querySelector('.textplate')!;
      expect(plate).not.toBeNull();
      expect(plate.querySelector('.val')).not.toBeNull();
      expect(plate.querySelector('.what')).not.toBeNull();
    }
  });

  it('shows the inside temperature too, like the phone header', async () => {
    const h = fakeHass({ states: { ...states, 'sensor.inside': st('21.5') } });
    const el = await mount(TAG, { variant: 'wide', outside: 'sensor.outside', inside: 'sensor.inside' }, h);
    expect(text(el)).toContain('Tuesday 16:40 · the house is happy · -0.7° outside · 21.5° inside');
    const only = await mount(TAG, { variant: 'wide', inside: 'sensor.inside' }, h);
    expect(text(only)).toContain('the house is happy · 21.5° inside');
  });

  it('rejects orbs on the phone variant', () => {
    const c = document.createElement(TAG) as unknown as { setConfig(c: unknown): void };
    expect(() => c.setConfig({ variant: 'phone', orbs })).toThrow(/only with variant: wide/);
    expect(() => c.setConfig({ orbs })).toThrow(/only with variant: wide/);
    expect(() => c.setConfig({ variant: 'wide', orbs: Array(5).fill(orbs[0]) })).toThrow(/at most 4/);
  });

  it('reports grid options and card size per variant', () => {
    const mk = (cfg: object) => {
      const el = document.createElement(TAG) as unknown as { setConfig(c: unknown): void; getGridOptions(): unknown; getCardSize(): number };
      el.setConfig(cfg);
      return el;
    };
    // Content height, so a sections view neither clips the card nor leaves a gap under it.
    expect(mk({}).getGridOptions()).toEqual({ columns: 'full', rows: 'auto' });
    expect(mk({}).getCardSize()).toBe(4);
    expect(mk({ variant: 'wide' }).getGridOptions()).toEqual({ columns: 'full', rows: 'auto' });
    expect(mk({ variant: 'wide' }).getCardSize()).toBe(3);
    expect(mk({ variant: 'title', title: 'Spells' }).getCardSize()).toBe(1);
  });

  it('shows the warning for a required orb entity that is missing', async () => {
    const el = await mount(TAG, { variant: 'wide', orbs: [{ preset: 'percent', entity: 'sensor.nope' }] }, fakeHass());
    expect(text(el)).toContain('Entity not found: sensor.nope');
  });
});

describe('registration', () => {
  it('registers once as Cuest header', () => {
    const cards = (window.customCards ?? []).filter((c) => c.type === TAG);
    expect(cards.length).toBe(1);
    expect(cards[0].name).toBe('Cuest header');
  });
});

describe('header scene', () => {
  type El = HTMLElement & { hass: unknown; updateComplete: Promise<boolean> };
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

  it('draws a chimney always and smoke only while heating', async () => {
    const el = await mount<El>(TAG, { heating: 'sensor.h' }, fakeHass({ states: { 'sensor.h': st('1') } }));
    expect(root(el).querySelector('.chimney')).not.toBeNull();
    expect(root(el).querySelectorAll('.smoke').length).toBe(3);
    el.hass = fakeHass({ states: { 'sensor.h': st('0') } });
    await el.updateComplete;
    expect(root(el).querySelector('.chimney')).not.toBeNull();
    expect(root(el).querySelectorAll('.smoke').length).toBe(0);
  });

  it('opens the door with light and turns it ember after five minutes', async () => {
    const door = { 'binary_sensor.d': { state: 'on', last_changed: ago(60_000), attributes: {} } };
    const el = await mount<El>(TAG, { door: 'binary_sensor.d' }, fakeHass({ states: door }));
    expect(root(el).querySelector('.door.open')).not.toBeNull();
    expect(root(el).querySelector('.door.long')).toBeNull();
    expect(root(el).querySelector('.doorlight')).not.toBeNull();
    expect(root(el).querySelector('.spill')).not.toBeNull();
    vi.advanceTimersByTime(4 * 60_000);
    await el.updateComplete;
    expect(root(el).querySelector('.door.open.long')).not.toBeNull();
  });

  it('keeps the door closed when the sensor is off or not configured', async () => {
    const off = await mount(TAG, { door: 'binary_sensor.d' }, fakeHass({ states: { 'binary_sensor.d': st('off') } }));
    expect(root(off).querySelector('.door')).not.toBeNull();
    expect(root(off).querySelector('.door.open')).toBeNull();
    expect(root(off).querySelector('.doorlight')).toBeNull();
    const none = await mount(TAG, {}, fakeHass({ states: lights(1) }));
    expect(root(none).querySelector('.door.open')).toBeNull();
  });

  it('places the door, smoke and robot at the scene anchors, in scene units', async () => {
    const states = { 'sensor.h': st('1'), 'binary_sensor.d': st('off'), 'vacuum.r': st('docked') };
    const el = await mount(TAG, { heating: 'sensor.h', door: 'binary_sensor.d', vacuum: 'vacuum.r' }, fakeHass({ states }));
    const door = root(el).querySelector('svg.village rect.door')!;
    expect([door.getAttribute('x'), door.getAttribute('y'), door.getAttribute('width'), door.getAttribute('height')]).toEqual(['25', '52', '5', '7']);
    for (const s of Array.from(root(el).querySelectorAll('svg.village .smoke'))) {
      expect(Math.abs(Number(s.getAttribute('x')) - 37)).toBeLessThanOrEqual(2);
      expect(Number(s.getAttribute('y'))).toBeLessThan(33);
    }
    const robot = root(el).querySelector<SVGGElement>('svg.village g.robot')!;
    expect(robot.getAttribute('style')).toMatch(/--roam:\s*44px/);
    for (const r of Array.from(robot.querySelectorAll('rect'))) expect(Number(r.getAttribute('x'))).toBeGreaterThanOrEqual(20);
  });

  it('follows the sun: sun by day, moon and shooting stars at night', async () => {
    for (const variant of ['phone', 'wide']) {
      const day = await mount(TAG, { variant }, fakeHass({ states: DAY }));
      expect(root(day).querySelector('g.sun'), variant).not.toBeNull();
      const stars = Array.from(root(day).querySelectorAll('rect.star')).filter((r) => {
        const g = r.closest('g[style*="opacity"]:not(.tw)') as SVGElement | null;
        return !g || parseFloat(g.style.opacity) > 0;
      });
      expect(stars.length, variant).toBe(0);
      expect(root(day).querySelectorAll('.shoot').length, variant).toBe(0);
      const night = await mount(TAG, { variant }, fakeHass({ states: NIGHT }));
      expect(root(night).querySelector('g.moon'), variant).not.toBeNull();
      expect(root(night).querySelector('g.sun'), variant).toBeNull();
      expect(root(night).querySelectorAll('.shoot').length, variant).toBeGreaterThanOrEqual(2);
    }
  });

  it('sends shooting stars only under a clear, dark sky', async () => {
    const w = (s: string) => fakeHass({ states: { 'weather.w': st(s), ...NIGHT } });
    for (const s of ['cloudy', 'snowy', 'rainy', 'fog']) {
      const el = await mount(TAG, { weather: 'weather.w' }, w(s));
      expect(root(el).querySelectorAll('.shoot').length, s).toBe(0);
    }
    const clear = await mount(TAG, { weather: 'weather.w' }, w('partlycloudy'));
    expect(root(clear).querySelectorAll('.shoot').length).toBeGreaterThan(0);
  });

  it('starts each rebuilt scene from the wall clock, so drifting clouds carry on', async () => {
    const w = (s: string) => fakeHass({ states: { 'weather.w': st(s), ...DAY } });
    const el = await mount<El>(TAG, { weather: 'weather.w' }, w('cloudy'));
    const delays = () => Array.from(root(el).querySelectorAll<SVGGElement>('g.cloud')).map((g) => parseFloat(g.style.animationDelay));
    const before = delays();
    vi.advanceTimersByTime(30_000);
    el.hass = w('rainy');
    await el.updateComplete;
    const after = delays();
    const dur = parseFloat(root(el).querySelector<SVGGElement>('g.cloud')!.style.animationDuration);
    // 30 s later every cloud is 30 s further along its loop.
    after.forEach((d, k) => expect(Math.abs((((before[k] - d) % dur) + dur) % dur - 30)).toBeLessThan(0.2));
  });

  it('draws the phone door leaf in the scene colour for the light', async () => {
    const day = await mount(TAG, { door: 'binary_sensor.d' }, fakeHass({ states: { 'binary_sensor.d': st('off'), ...DAY } }));
    const night = await mount(TAG, { door: 'binary_sensor.d' }, fakeHass({ states: { 'binary_sensor.d': st('off'), ...NIGHT } }));
    expect(root(day).querySelector('rect.door')!.getAttribute('fill')).toBe('#6a3e22');
    expect(root(night).querySelector('rect.door')!.getAttribute('fill')).toBe('#24160f');
  });

  it('reads the sun from a configured entity and rejects a bad id', async () => {
    const el = await mount(TAG, { sun: 'sun.other' }, fakeHass({ states: { 'sun.other': NIGHT['sun.sun'], ...DAY } }));
    expect(root(el).querySelector('g.moon')).not.toBeNull();
    const mk = (c: unknown) => () => (document.createElement(TAG) as unknown as CuestArcaneHeader).setConfig(c);
    expect(mk({ sun: 'not an id' })).toThrow(/"sun"/);
  });

  it('falls back to the clock for an unusable sun, without a warning', async () => {
    const el = await mount(TAG, {}, fakeHass({ states: { 'sun.sun': st('unavailable') } }));
    expect(root(el).querySelector('.warn')).toBeNull();
    expect(root(el).querySelector('svg.village')).not.toBeNull();
    expectClean(el);
  });

  it('draws clouds for the weather and clears them when it turns sunny', async () => {
    const w = (s: string) => fakeHass({ states: { 'weather.w': st(s), ...DAY } });
    const el = await mount<El>(TAG, { weather: 'weather.w' }, w('cloudy'));
    expect(root(el).querySelectorAll('g.cloud').length).toBe(20);
    el.hass = w('sunny');
    await el.updateComplete;
    expect(root(el).querySelectorAll('g.cloud').length).toBe(0);
  });

  it('lets the weather fall only for wet conditions', async () => {
    const w = (s: string) => fakeHass({ states: { 'weather.w': st(s) } });
    const mix = await mount(TAG, { weather: 'weather.w' }, w('snowy-rainy'));
    expect(root(mix).querySelectorAll('svg.village .drop').length).toBeGreaterThan(0);
    expect(root(mix).querySelectorAll('svg.village .flake').length).toBeGreaterThan(0);
    const dry = await mount(TAG, { weather: 'weather.w' }, w('partlycloudy'));
    expect(root(dry).querySelector('.drop, .flake, .flash')).toBeNull();
    const storm = await mount(TAG, { weather: 'weather.w' }, w('lightning-rainy'));
    expect(root(storm).querySelector('svg.village .flash')).not.toBeNull();
    const wide = await mount(TAG, { variant: 'wide', weather: 'weather.w' }, w('snowy'));
    expect(root(wide).querySelectorAll('svg.village .flake').length).toBeGreaterThan(0);
  });

  it('shows the robot per vacuum state', async () => {
    const r = (s: string) => mount(TAG, { vacuum: 'vacuum.r' }, fakeHass({ states: { 'vacuum.r': st(s) } }));
    expect(root(await r('cleaning')).querySelector('.robot.roam')).not.toBeNull();
    expect(root(await r('returning')).querySelector('.robot.return')).not.toBeNull();
    expect(root(await r('docked')).querySelector('.robot.park')).not.toBeNull();
    expect(root(await r('error')).querySelector('.robot.error')).not.toBeNull();
    expect(root(await r('unavailable')).querySelector('.robot')).toBeNull();
    expect(root(await mount(TAG, {}, fakeHass())).querySelector('.robot')).toBeNull();
  });

  it('accepts scene settings on wide without drawing the phone-only parts', async () => {
    const states = { 'sensor.h': st('1'), 'binary_sensor.d': st('on'), 'vacuum.r': st('cleaning') };
    const cfg = { heating: 'sensor.h', door: 'binary_sensor.d', vacuum: 'vacuum.r' };
    const el = await mount(TAG, { variant: 'wide', ...cfg }, fakeHass({ states }));
    for (const sel of ['.door', '.robot', '.smoke']) expect(root(el).querySelector(sel), sel).toBeNull();
    expect(root(el).querySelector('.chimney')).not.toBeNull();
    const phone = await mount(TAG, cfg, fakeHass({ states }));
    expect(root(phone).querySelector('.chimney')).not.toBeNull();
  });

  it('keeps the scene and its overlay nodes across the per-minute clock render', async () => {
    const states = { 'binary_sensor.d': st('off'), 'vacuum.r': st('docked'), ...DAY };
    const el = await mount<El>(TAG, { door: 'binary_sensor.d', vacuum: 'vacuum.r' }, fakeHass({ states }));
    const memo = () => (el as unknown as { _scene?: { scene: unknown } })._scene?.scene;
    const scene = memo();
    const door = root(el).querySelector('.door');
    const robot = root(el).querySelector('.robot');
    const first = root(el).querySelector('svg.village > rect');
    expect(scene).toBeDefined();
    expect(text(el)).toContain('16:40');
    vi.advanceTimersByTime(60_000);
    await el.updateComplete;
    expect(text(el)).toContain('16:41');
    expect(memo()).toBe(scene);
    expect(root(el).querySelector('.door')).toBe(door);
    expect(root(el).querySelector('.robot')).toBe(robot);
    expect(root(el).querySelector('svg.village > rect')).toBe(first);
  });

  it('re-renders when a scene mode changes, not on attribute churn', async () => {
    const w = (s: string, t: number) => fakeHass({ states: { 'weather.w': st(s, { temperature: t }) } });
    const el = await mount<El>(TAG, { weather: 'weather.w' }, w('cloudy', 1));
    const spy = vi.spyOn(el as unknown as { render: () => unknown }, 'render');
    el.hass = w('cloudy', 2);
    await el.updateComplete;
    expect(spy).not.toHaveBeenCalled();
    el.hass = w('rainy', 2);
    await el.updateComplete;
    expect(spy).toHaveBeenCalled();
    expect(root(el).querySelector('svg.village .drop')).not.toBeNull();
  });

  it('re-renders for a whole degree of sun, not for a fraction', async () => {
    for (const variant of ['phone', 'wide']) {
      const el = await mount<El>(TAG, { variant }, fakeHass({ states: sun(15.2) }));
      const spy = vi.spyOn(el as unknown as { render: () => unknown }, 'render');
      el.hass = fakeHass({ states: sun(15.4) });
      await el.updateComplete;
      expect(spy, variant).not.toHaveBeenCalled();
      el.hass = fakeHass({ states: sun(16.1) });
      await el.updateComplete;
      expect(spy, variant).toHaveBeenCalled();
    }
  });

  it('stops or hides every scene animation under reduced motion', () => {
    // The header's own block is the last one; the theme's comes first.
    const blocks = [...css().matchAll(/@media \(prefers-reduced-motion: reduce\)\{(.*?)\n\s*\}/gs)];
    expect(blocks.length).toBeGreaterThan(0);
    const reduced = blocks[blocks.length - 1][1];
    const rule = (sel: string, decl: string) =>
      [...reduced.matchAll(/([^{}]+)\{([^}]*)\}/g)].some(([, sels, body]) => sels.split(',').map((x) => x.trim()).includes(sel) && body.includes(decl));
    expect(rule('.cloud', 'animation-play-state:paused'), '.cloud paused').toBe(true);
    expect(rule('.cloud', 'animation:none'), '.cloud keeps its place').toBe(false);
    for (const c of ['.drop', '.flake', '.flash', '.tw', '.smoke', '.shoot', '.robot', '.win.lit', '.door']) expect(rule(c, 'animation:none'), c).toBe(true);
    for (const c of ['.drop', '.flake', '.flash', '.shoot', '.smoke']) expect(rule(c, 'display:none'), c).toBe(true);
    expect(rule('.door', 'transition:none')).toBe(true);
  });

  it('slants the rain in whole-unit steps', () => {
    const k = css().match(/@keyframes fall\{to\{transform:translate\((\d+)px,\s*(\d+)px\)\}\}/);
    expect(k).not.toBeNull();
    const [dx, dy] = [Number(k![1]), Number(k![2])];
    expect(dx).toBeGreaterThan(0);
    expect(dx).toBeLessThan(dy / 3);
    const steps = Number(css().match(/\.drop\{animation:fall [\d.]+s steps\((\d+)\)/)?.[1]);
    expect(dx % steps).toBe(0);
    expect(dy % steps).toBe(0);
  });

  it('drifts clouds one scene unit per step', () => {
    const travel = (name: string) => {
      const k = css().match(new RegExp(`@keyframes ${name}\\{from\\{transform:translateX\\((-?\\d+)px\\)\\}to\\{transform:translateX\\((-?\\d+)px\\)\\}\\}`));
      expect(k, name).not.toBeNull();
      return Number(k![2]) - Number(k![1]);
    };
    expect(css()).toMatch(new RegExp(`\\.cloud\\{[^}]*animation:cloudp [^}]*steps\\(${travel('cloudp')}\\)`));
    expect(css()).toMatch(new RegExp(`\\.wide \\.cloud\\{[^}]*animation-name:cloudw;[^}]*steps\\(${travel('cloudw')}\\)`));
  });

  it('uses no CSS filters', () => {
    expect(css()).not.toMatch(/filter:/);
  });

  it('rejects scene settings that are not entity ids', () => {
    const mk = (c: unknown) => () => (document.createElement(TAG) as unknown as CuestArcaneHeader).setConfig(c);
    expect(mk({ door: 'not an id' })).toThrow(/"door"/);
    expect(mk({ sun: 'not an id' })).toThrow(/"sun"/);
  });
});

describe('sunSteps', () => {
  const s = (elevation: number, dayProgress = 0.5, nightProgress = 0.5) => ({ elevation, dayProgress, nightProgress });
  it('stays the same past ±21° of elevation', () => {
    expect(sunSteps(s(-21.4, 0, 0.5))).toEqual(sunSteps(s(-40, 0, 0.5)));
    expect(sunSteps(s(-25))).toEqual(sunSteps(s(-60)));
    expect(sunSteps(s(21.2, 0.5, 0))).toEqual(sunSteps(s(35, 0.5, 0)));
    expect(sunSteps(s(25))).toEqual(sunSteps(s(50)));
  });
  it('ignores night progress by day and day progress at night', () => {
    expect(sunSteps(s(15, 0.4, 0))).toEqual(sunSteps(s(15, 0.4, 0.9)));
    expect(sunSteps(s(-25, 0, 0.3))).toEqual(sunSteps(s(-25, 1, 0.3)));
    expect(sunSteps(s(15, 0.4, 0))).not.toEqual(sunSteps(s(15, 0.6, 0)));
    expect(sunSteps(s(-25, 0, 0.3))).not.toEqual(sunSteps(s(-25, 0, 0.5)));
    // Between −5° and −3° both the sun and the moon are drawn.
    expect(sunSteps(s(-4, 0.9, 0.1))).not.toEqual(sunSteps(s(-4, 1, 0.1)));
    expect(sunSteps(s(-4, 1, 0.1))).not.toEqual(sunSteps(s(-4, 1, 0.2)));
  });
});

describe('shooting star timing', () => {
  it('sends one streak every 20 to 40 seconds, never on a regular beat', async () => {
    const el = await mount(TAG, {}, fakeHass({ states: NIGHT }));
    const shoots = Array.from(root(el).querySelectorAll<HTMLElement>('.shoot'));
    const durs = new Set(shoots.map((s) => s.style.animationDuration));
    expect(durs.size).toBe(1);
    const period = parseFloat([...durs][0]);
    const delays = shoots.map((s) => parseFloat(s.style.animationDelay)).sort((a, b) => a - b);
    const gaps = delays.map((d, i) => (i + 1 < delays.length ? delays[i + 1] : delays[0] + period) - d);
    for (const g of gaps) expect(g).toBeGreaterThanOrEqual(20), expect(g).toBeLessThanOrEqual(40);
    expect(new Set(gaps).size).toBeGreaterThan(1);
  });
});
