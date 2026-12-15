import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectClean, fakeHass, mount, st, text } from './fake-hass';
import { CuestSpellTile, agoParts } from '../../src/arcane/spell-tile';
import '../../src/arcane/spell-tile';
import { setArcaneLanguage } from '../../src/arcane/copy';

const TAG = 'cuest-spell-tile';
const root = (el: HTMLElement) => el.shadowRoot!;
const done = (el: HTMLElement) => (el as unknown as { updateComplete: Promise<boolean> }).updateComplete;
const tile = (el: HTMLElement) => root(el).querySelector<HTMLButtonElement>('button.tile')!;
const css = () => CuestSpellTile.styles.map((s) => (s as { cssText: string }).cssText).join('\n');
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const light = (state = 'on', over: Record<string, unknown> = {}) => st(state, { friendly_name: 'Ceiling', brightness: 204, ...over });
const one = (id: string, s = light()) => fakeHass({ states: { [id]: s } });
const deferred = () => {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const press = (b: HTMLElement) => b.dispatchEvent(new Event('pointerdown', { bubbles: true }));
const release = (b: HTMLElement) => b.dispatchEvent(new Event('pointerup', { bubbles: true }));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('light tile', () => {
  it('wide: name, brightness percent, lit glow, toggles on tap', async () => {
    const h = one('light.ceiling');
    const el = await mount(TAG, { entity: 'light.ceiling', variant: 'wide' }, h);
    expect(root(el).querySelector('.name')!.textContent!.trim()).toBe('Ceiling');
    expect(text(el)).toContain('Ceiling');
    expect(text(el)).toContain('On · 80 %');
    expect(tile(el).classList.contains('lit')).toBe(true);
    expect(tile(el).getAttribute('aria-pressed')).toBe('true');
    expect(root(el).querySelector('.state .num')!.textContent).toBe('80');
    tile(el).click();
    expect(h.callService).toHaveBeenCalledWith('light', 'toggle', { entity_id: 'light.ceiling' });
    expectClean(el);
  });

  it('off: Off, not lit, aria-pressed false', async () => {
    const el = await mount(TAG, { entity: 'light.ceiling', variant: 'wide' }, one('light.ceiling', light('off')));
    expect(text(el)).toContain('Off');
    expect(text(el)).not.toContain('%');
    expect(tile(el).classList.contains('lit')).toBe(false);
    expect(tile(el).getAttribute('aria-pressed')).toBe('false');
  });

  it('brightness boundaries: 255 is 100 %, 1 is 0..1 rounded, missing is plain On', async () => {
    const a = await mount(TAG, { entity: 'light.c', variant: 'wide' }, one('light.c', light('on', { brightness: 255 })));
    expect(text(a)).toContain('On · 100 %');
    const b = await mount(TAG, { entity: 'light.c', variant: 'wide' }, one('light.c', light('on', { brightness: 128 })));
    expect(text(b)).toContain('On · 50 %');
    const c = await mount(TAG, { entity: 'light.c', variant: 'wide' }, one('light.c', light('on', { brightness: undefined })));
    expect(root(c).querySelector('.state')!.textContent!.trim()).toBe('On');
    const d = await mount(TAG, { entity: 'light.c', variant: 'wide' }, one('light.c', light('on', { brightness: 'x' })));
    expect(root(d).querySelector('.state')!.textContent!.trim()).toBe('On');
    for (const e of [a, b, c, d]) expectClean(e);
  });

  it('a light group shows how many members are on', async () => {
    const members = Array.from({ length: 12 }, (_, i) => `light.m${i}`);
    const states: Record<string, ReturnType<typeof st>> = { 'light.all': st('on', { friendly_name: 'All lights', entity_id: members, brightness: 100 }) };
    members.forEach((m, i) => (states[m] = st(i < 11 ? 'on' : 'off')));
    const el = await mount(TAG, { entity: 'light.all', variant: 'wide' }, fakeHass({ states }));
    expect(text(el)).toContain('11 on');
    expect(text(el)).not.toContain('%');
    expect(root(el).querySelector('.state .num')!.textContent).toBe('11');
  });

  it('a group whose members are not visible still reads sensibly', async () => {
    const states = { 'light.all': st('on', { friendly_name: 'All', entity_id: ['light.a', 'light.b'] }) };
    const el = await mount(TAG, { entity: 'light.all', variant: 'wide' }, fakeHass({ states }));
    expect(text(el)).toContain('2 on');
  });

  it('state_text overrides the line', async () => {
    const el = await mount(TAG, { entity: 'light.ceiling', variant: 'wide', state_text: 'Cozy' }, one('light.ceiling'));
    expect(text(el)).toContain('Cozy');
    expect(text(el)).not.toContain('80 %');
  });

  it('icon variant shows no state line; name is the label', async () => {
    const el = await mount(TAG, { entity: 'light.ceiling', variant: 'icon' }, one('light.ceiling'));
    expect(root(el).querySelector('.state')).toBeNull();
    expect(text(el)).toContain('Ceiling');
    expect(tile(el).classList.contains('icon')).toBe(true);
  });

  it('name config wins; friendly name and id are fallbacks', async () => {
    const a = await mount(TAG, { entity: 'light.ceiling', name: 'Lamp' }, one('light.ceiling'));
    expect(root(a).querySelector('.name')!.textContent).toContain('Lamp');
    const b = await mount(TAG, { entity: 'light.x' }, one('light.x', st('on')));
    expect(root(b).querySelector('.name')!.textContent).toContain('x');
  });
});

describe('default taps', () => {
  const cases: [string, string, string][] = [
    ['switch.fan', 'switch', 'toggle'],
    ['input_boolean.guest', 'input_boolean', 'toggle'],
    ['fan.bed', 'fan', 'toggle'],
    ['scene.movie', 'scene', 'turn_on'],
    ['script.bedtime', 'script', 'turn_on'],
    ['button.doorbell', 'button', 'press'],
  ];
  it.each(cases)('%s calls %s.%s', async (id, domain, service) => {
    const h = one(id, st(domain === 'scene' || domain === 'button' ? '2026-11-24T10:00:00+00:00' : 'off', { friendly_name: 'Thing' }));
    const el = await mount(TAG, { entity: id }, h);
    tile(el).click();
    expect(h.callService).toHaveBeenCalledWith(domain, service, { entity_id: id });
    expectClean(el);
  });

  it('other domains open more-info', async () => {
    const h = one('sensor.t', st('21', { friendly_name: 'Temp' }));
    const el = await mount(TAG, { entity: 'sensor.t' }, h);
    const seen: string[] = [];
    document.body.addEventListener('hass-more-info', (e) => seen.push((e as CustomEvent).detail.entityId));
    tile(el).click();
    expect(seen).toEqual(['sensor.t']);
    expect(h.callService).not.toHaveBeenCalled();
    expect(tile(el).hasAttribute('aria-pressed')).toBe(false);
  });

  it('scene tile: scene.turn_on, scene variant, never lit by its timestamp state', async () => {
    const h = one('scene.movie', st('2026-11-24T10:00:00+00:00', { friendly_name: 'Movie night' }));
    const el = await mount(TAG, { entity: 'scene.movie', variant: 'scene' }, h);
    expect(tile(el).classList.contains('scene')).toBe(true);
    expect(tile(el).classList.contains('lit')).toBe(false);
    expect(tile(el).hasAttribute('aria-pressed')).toBe(false);
    expect(text(el)).toContain('Movie night');
    tile(el).click();
    expect(h.callService).toHaveBeenCalledWith('scene', 'turn_on', { entity_id: 'scene.movie' });
  });

  it('explicit actions: none does nothing, more-info opens, toggle toggles', async () => {
    const h = one('light.a');
    const none = await mount(TAG, { entity: 'light.a', tap_action: { action: 'none' } }, h);
    tile(none).click();
    expect(h.callService).not.toHaveBeenCalled();
    const seen: string[] = [];
    document.body.addEventListener('hass-more-info', (e) => seen.push((e as CustomEvent).detail.entityId));
    const mi = await mount(TAG, { entity: 'light.a', tap_action: { action: 'more-info' } }, h);
    tile(mi).click();
    expect(seen).toEqual(['light.a']);
    const hs = one('sensor.s', st('on'));
    const tg = await mount(TAG, { entity: 'sensor.s', tap_action: { action: 'toggle' } }, hs);
    tile(tg).click();
    expect(hs.callService).toHaveBeenCalledWith('homeassistant', 'toggle', { entity_id: 'sensor.s' });
  });
});

describe('call-service', () => {
  it('calls the service with its own data and shows state_text', async () => {
    const h = one('vacuum.robo', st('docked', { friendly_name: 'Robo' }));
    const el = await mount(
      TAG,
      { entity: 'vacuum.robo', variant: 'wide', icon: 'mdi:robot-vacuum', state_text: 'Docked · tap to clean', tap_action: { action: 'call-service', service: 'vacuum.start', data: { entity_id: 'vacuum.robo' } } },
      h,
    );
    expect(text(el)).toContain('Docked · tap to clean');
    tile(el).click();
    expect(h.callService).toHaveBeenCalledWith('vacuum', 'start', { entity_id: 'vacuum.robo' });
    const ic = root(el).querySelector('ha-icon')!;
    expect(ic.getAttribute('icon')).toBe('mdi:robot-vacuum');
    expect(ic.getAttribute('aria-hidden')).toBe('true');
  });

  it('works without an entity and sends no data when none is given', async () => {
    const h = fakeHass();
    const el = await mount(TAG, { name: 'Wake PC', icon: 'pc', tap_action: { action: 'call-service', service: 'script.wake_pc' } }, h);
    expect(text(el)).toContain('Wake PC');
    tile(el).click();
    expect(h.callService).toHaveBeenCalledWith('script', 'wake_pc', {});
    expectClean(el);
  });

  it('cleaning is lit', async () => {
    const el = await mount(TAG, { entity: 'vacuum.robo', tap_action: { action: 'call-service', service: 'vacuum.pause' } }, one('vacuum.robo', st('cleaning', { friendly_name: 'Robo' })));
    expect(tile(el).classList.contains('lit')).toBe(true);
    const p = await mount(TAG, { entity: 'media_player.m' }, one('media_player.m', st('playing', { friendly_name: 'M' })));
    expect(tile(p).classList.contains('lit')).toBe(true);
    const o = await mount(TAG, { entity: 'media_player.m' }, one('media_player.m', st('paused', { friendly_name: 'M' })));
    expect(tile(o).classList.contains('lit')).toBe(false);
  });
});

describe('busy guard and failures', () => {
  it('a double tap sends one call, re-enables after a rejection with kind copy', async () => {
    const d = deferred();
    const h = one('light.a');
    h.callService.mockImplementationOnce(() => d.promise);
    const el = await mount(TAG, { entity: 'light.a' }, h);
    tile(el).click();
    tile(el).click();
    expect(h.callService).toHaveBeenCalledTimes(1);
    d.reject(new Error('x'));
    await flush();
    await done(el);
    expect(tile(el).hasAttribute('aria-disabled')).toBe(false);
    expect(text(el)).toContain('could not be cast right now');
    expect(text(el)).not.toMatch(/error|failed|broken/i);
    tile(el).click();
    expect(h.callService).toHaveBeenCalledTimes(2);
    await flush();
    await done(el);
    expect(text(el)).not.toContain('could not be cast');
  });
});

describe('hold', () => {
  it('500 ms hold opens more-info and does not tap', async () => {
    const h = one('light.a');
    const el = await mount(TAG, { entity: 'light.a' }, h);
    const seen: string[] = [];
    document.body.addEventListener('hass-more-info', (e) => seen.push((e as CustomEvent).detail.entityId));
    press(tile(el));
    vi.advanceTimersByTime(600);
    release(tile(el));
    tile(el).click();
    expect(seen).toEqual(['light.a']);
    expect(h.callService).not.toHaveBeenCalled();
    // the next ordinary tap works again
    press(tile(el));
    vi.advanceTimersByTime(100);
    release(tile(el));
    tile(el).click();
    expect(h.callService).toHaveBeenCalledTimes(1);
    expect(seen.length).toBe(1);
  });

  it('boundary: 499 ms is a tap, 500 ms is a hold', async () => {
    const h = one('light.a');
    const el = await mount(TAG, { entity: 'light.a' }, h);
    const seen: string[] = [];
    document.body.addEventListener('hass-more-info', (e) => seen.push((e as CustomEvent).detail.entityId));
    press(tile(el));
    vi.advanceTimersByTime(499);
    release(tile(el));
    tile(el).click();
    expect(h.callService).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([]);
    press(tile(el));
    vi.advanceTimersByTime(500);
    release(tile(el));
    tile(el).click();
    expect(seen).toEqual(['light.a']);
    expect(h.callService).toHaveBeenCalledTimes(1);
  });

  it('leaving cancels the hold; a stale hold never swallows a later tap', async () => {
    const h = one('light.a');
    const el = await mount(TAG, { entity: 'light.a' }, h);
    const seen: string[] = [];
    document.body.addEventListener('hass-more-info', (e) => seen.push((e as CustomEvent).detail.entityId));
    press(tile(el));
    tile(el).dispatchEvent(new Event('pointerleave'));
    vi.advanceTimersByTime(800);
    expect(seen).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    press(tile(el));
    vi.advanceTimersByTime(600);
    tile(el).dispatchEvent(new Event('pointerleave'));
    expect(seen).toEqual(['light.a']);
    // A click right after (touch fires pointerleave before click) still belongs to the hold.
    tile(el).click();
    expect(h.callService).not.toHaveBeenCalled();
    // A later click is a new tap.
    vi.advanceTimersByTime(500);
    tile(el).click();
    expect(h.callService).toHaveBeenCalledTimes(1);
  });

  it('removing the tile mid-press clears the timer', async () => {
    const el = await mount(TAG, { entity: 'light.a' }, one('light.a'));
    press(tile(el));
    expect(vi.getTimerCount()).toBe(1);
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a tile with only a service call has no more-info to hold for', async () => {
    const h = fakeHass();
    const el = await mount(TAG, { name: 'Go', tap_action: { action: 'call-service', service: 'script.go' } }, h);
    press(tile(el));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a hold that ends without a click does not swallow the next keyboard activation', async () => {
    const h = one('light.a');
    const el = await mount(TAG, { entity: 'light.a' }, h);
    press(tile(el));
    vi.advanceTimersByTime(600);
    release(tile(el));
    tile(el).dispatchEvent(new Event('keydown', { bubbles: true }));
    tile(el).click();
    expect(h.callService).toHaveBeenCalledTimes(1);
  });

  it('keeps keyboard focus on a busy tile', async () => {
    const d = deferred();
    const h = one('light.a');
    h.callService.mockImplementationOnce(() => d.promise);
    const el = await mount(TAG, { entity: 'light.a' }, h);
    tile(el).focus();
    tile(el).click();
    await done(el);
    expect(root(el).activeElement).toBe(tile(el));
    expect(tile(el).getAttribute('aria-disabled')).toBe('true');
    tile(el).click();
    expect(h.callService).toHaveBeenCalledTimes(1);
    d.resolve();
    await flush();
  });
});

describe('look', () => {
  it('colours: gold lit, green tone, no emoji, inline svg icons', async () => {
    const lit = await mount(TAG, { entity: 'light.a' }, one('light.a'));
    expect(root(lit).querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    expect(css()).toMatch(/\.tile\.lit\{[^}]*border-color:#C9A14A[^}]*color:#FFE7A8/);
    expect(css()).toMatch(/\.tile\.green\{[^}]*border-color:#3E7A55[^}]*background:#1F3A2C[^}]*color:#CFEBD6/);
    const g = await mount(TAG, { entity: 'light.a', tone: 'green' }, one('light.a', light('off')));
    expect(tile(g).classList.contains('green')).toBe(true);
    expect(text(lit)).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it.each(['bulb', 'tv', 'pc', 'shield', 'spark'])('icon %s renders an inline svg, not ha-icon', async (icon) => {
    const el = await mount(TAG, { entity: 'light.a', icon }, one('light.a', light('off')));
    expect(root(el).querySelector('svg path, svg rect')).not.toBeNull();
    expect(root(el).querySelector('ha-icon')).toBeNull();
    // nested html`` would put the shapes in the HTML namespace, where they never paint
    const shape = root(el).querySelector('svg path, svg rect')!;
    expect(shape.namespaceURI).toBe('http://www.w3.org/2000/svg');
  });

  it('wide and scene tiles are text only like the mockup unless an icon is configured', async () => {
    for (const variant of ['wide', 'scene']) {
      const plain = await mount(TAG, { entity: 'light.a', variant }, one('light.a'));
      expect(root(plain).querySelector('.glyph'), variant).toBeNull();
      const withIcon = await mount(TAG, { entity: 'light.a', variant, icon: 'bulb' }, one('light.a'));
      expect(root(withIcon).querySelector('.glyph svg'), variant).not.toBeNull();
    }
    const icon = await mount(TAG, { entity: 'light.a' }, one('light.a'));
    expect(root(icon).querySelector('.glyph svg')).not.toBeNull();
  });

  it('wide and scene tiles follow the mockup sizes', () => {
    expect(css()).toMatch(/\.tile\.wide\{min-height:80px;[^}]*padding:12px;text-align:left/);
    expect(css()).toMatch(/\.wide \.name\{font-size:15px;font-weight:700;color:#ECE4D2\}/);
    expect(css()).toMatch(/\.state\{[^}]*font-size:13px;font-weight:400;color:#A9A3BE\}/);
    expect(css()).toMatch(/\.lit \.name,\.lit \.state\{color:#FFE7A8\}/);
    expect(css()).toMatch(/\.tile\.scene\{min-height:56px;[^}]*border-radius:12px;font-size:13px\}/);
  });

  it('every variant has a min-height of at least 56px on its own rule', async () => {
    for (const variant of ['icon', 'wide', 'scene']) {
      const el = await mount(TAG, { entity: 'light.a', variant }, one('light.a'));
      expect(tile(el).classList.contains('tile')).toBe(true);
      expect(tile(el).classList.contains(variant)).toBe(true);
      const m = css().match(new RegExp(`\\.tile\\.${variant}\\{[^}]*min-height:(\\d+)px`));
      expect(m, variant).not.toBeNull();
      expect(Number(m![1])).toBeGreaterThanOrEqual(56);
    }
    expect(css()).toMatch(/\.tile\{[^}]*min-height:56px/);
  });

  it('words in Pixelify-free Inter, numbers tabular, no div in button', async () => {
    expect(css()).toMatch(/\.num\{[^}]*tabular-nums/);
    const el = await mount(TAG, { entity: 'light.a', variant: 'wide' }, one('light.a'));
    expect(root(el).querySelector('button div, span div')).toBeNull();
  });

  it('describes the tile for assistive tech', async () => {
    const el = await mount(TAG, { entity: 'light.a', variant: 'wide' }, one('light.a'));
    expect(tile(el).getAttribute('aria-label')).toBe('Ceiling, On · 80 %');
    const s = await mount(TAG, { entity: 'light.a', variant: 'icon' }, one('light.a'));
    expect(tile(s).getAttribute('aria-label')).toBe('Ceiling');
  });
});

describe('updates and config', () => {
  it('re-renders on brightness change that does not touch last_changed', async () => {
    const h = one('light.a');
    const el = await mount<CuestSpellTile>(TAG, { entity: 'light.a', variant: 'wide' }, h);
    h.states['light.a'] = light('on', { brightness: 51 });
    el.hass = { ...h };
    await done(el);
    expect(text(el)).toContain('On · 20 %');
  });

  it('missing entity shows the warning panel', async () => {
    const el = await mount(TAG, { entity: 'light.gone' }, fakeHass());
    expect(text(el)).toContain('Entity not found: light.gone');
  });

  it('unavailable reads as a dash, stays clean', async () => {
    const el = await mount(TAG, { entity: 'light.a', variant: 'wide' }, one('light.a', st('unavailable', { friendly_name: 'Ceiling' })));
    expect(root(el).querySelector('.state')!.textContent!.trim()).toBe('—');
    expect(tile(el).classList.contains('lit')).toBe(false);
    expectClean(el);
  });

  it('grid options and stub', () => {
    const g = (c: object) => {
      const el = document.createElement(TAG) as unknown as CuestSpellTile;
      el.setConfig(c);
      return el.getGridOptions();
    };
    expect(g({ entity: 'light.a' })).toEqual({ columns: 3, rows: 'auto' });
    expect(g({ entity: 'light.a', variant: 'icon' })).toEqual({ columns: 3, rows: 'auto' });
    expect(g({ entity: 'light.a', variant: 'wide' })).toEqual({ columns: 6, rows: 'auto' });
    expect(g({ entity: 'scene.a', variant: 'scene' })).toEqual({ columns: 4, rows: 'auto' });
    const h = fakeHass({ states: { 'switch.s': st('on'), 'light.l': st('on') } });
    expect(CuestSpellTile.getStubConfig(h)).toEqual({ entity: 'light.l' });
    expect(CuestSpellTile.getStubConfig()).toEqual({ entity: 'light.living_room' });
  });

  it('rejects bad config', () => {
    const mk = (c: unknown) => () => (document.createElement(TAG) as unknown as CuestSpellTile).setConfig(c);
    expect(mk({})).toThrow(/cuest-spell-tile.*entity.*call-service/);
    expect(mk({ tap_action: { action: 'toggle' } })).toThrow(/entity/);
    expect(mk({ tap_action: { action: 'call-service' } })).toThrow(/service/);
    expect(mk({ tap_action: { action: 'call-service', service: 'nope' } })).toThrow(/service/);
    expect(mk({ tap_action: { action: 'call-service', service: 'a.b', data: 'x' } })).toThrow(/data/);
    expect(mk({ entity: 'light.a', tap_action: { action: 'jump' } })).toThrow(/action.*one of/);
    expect(mk({ entity: 'light.a', variant: 'huge' })).toThrow(/variant/);
    expect(mk({ entity: 'light.a', tone: 'red' })).toThrow(/tone/);
    expect(mk({ entity: 'light.a', icon: 'banana' })).toThrow(/icon/);
    expect(mk({ entity: 'light.a', icon: 'mdi:lamp' })).not.toThrow();
    expect(mk({ tap_action: { action: 'call-service', service: 'a.b' } })).not.toThrow();
  });

  it('tap_action without action toggles a toggleable tile and is an error otherwise', async () => {
    const mk = (c: unknown) => () => (document.createElement(TAG) as unknown as CuestSpellTile).setConfig(c);
    const msg = 'cuest-spell-tile: "tap_action": "action" is required';
    expect(mk({ entity: 'vacuum.robo', tap_action: { service: 'vacuum.start' } })).toThrow(msg);
    expect(mk({ entity: 'light.a', tap_action: { service: 'script.x' } })).toThrow(msg);
    expect(mk({ entity: 'scene.a', tap_action: {} })).toThrow(msg);
    expect(mk({ tap_action: {} })).toThrow(msg);
    const h = one('light.a');
    const el = await mount(TAG, { entity: 'light.a', tap_action: {} }, h);
    tile(el).click();
    expect(h.callService).toHaveBeenCalledWith('light', 'toggle', { entity_id: 'light.a' });
    expect(tile(el).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('button and scene action text', () => {
  const wideText = (el: HTMLElement) => root(el).querySelector('.state')?.textContent;
  it.each([
    ['button.doorbell', 'unknown', 'Press'],
    ['button.doorbell', '2026-11-24T10:00:00+00:00', 'Press'],
    ['scene.movie', 'unknown', 'Run'],
    ['scene.movie', '2026-11-24T10:00:00+00:00', 'Run'],
  ])('%s in state %s shows %s on a wide tile', async (id, state, word) => {
    const el = await mount(TAG, { entity: id, variant: 'wide' }, one(id, st(state, { friendly_name: 'Thing' })));
    expect(wideText(el)).toBe(word);
  });
  it('state_text still overrides', async () => {
    const el = await mount(TAG, { entity: 'button.doorbell', variant: 'wide', state_text: 'Ring' }, one('button.doorbell', st('unknown', { friendly_name: 'Bell' })));
    expect(wideText(el)).toBe('Ring');
  });
  it('lights still show a dash when unknown', async () => {
    const el = await mount(TAG, { entity: 'light.a', variant: 'wide' }, one('light.a', light('unknown')));
    expect(wideText(el)).toBe('—');
  });
});

describe('navigate and hold_action', () => {
  const nav = () => {
    const seen: string[] = [];
    window.addEventListener('location-changed', () => seen.push(location.pathname));
    return seen;
  };
  it('tap_action navigate opens the path, also without an entity', async () => {
    const seen = nav();
    const h = fakeHass({ states: {} });
    const el = await mount(TAG, { name: 'Settings', tap_action: { action: 'navigate', navigation_path: '/config/automation/edit/cuest_muell' } }, h);
    tile(el).click();
    expect(seen).toEqual(['/config/automation/edit/cuest_muell']);
    expect(h.callService).not.toHaveBeenCalled();
  });
  it('hold_action navigate opens the path; tap still toggles', async () => {
    const seen = nav();
    const h = fakeHass({ states: { 'automation.muell': st('on', { friendly_name: 'Muell' }) } });
    const el = await mount(TAG, { entity: 'automation.muell', variant: 'wide', tap_action: { action: 'toggle' }, hold_action: { action: 'navigate', navigation_path: '/config/automation/edit/cuest_muell' } }, h);
    const mi: string[] = [];
    document.body.addEventListener('hass-more-info', (e) => mi.push((e as CustomEvent).detail.entityId));
    press(tile(el));
    vi.advanceTimersByTime(600);
    release(tile(el));
    tile(el).click();
    expect(seen).toEqual(['/config/automation/edit/cuest_muell']);
    expect(mi).toEqual([]);
    expect(h.callService).not.toHaveBeenCalled();
    tile(el).click();
    expect(h.callService).toHaveBeenCalledWith('homeassistant', 'toggle', { entity_id: 'automation.muell' });
  });
  it('hold_action none disables the hold; a call-service tile can hold to navigate', async () => {
    const h = one('light.a');
    const el = await mount(TAG, { entity: 'light.a', hold_action: { action: 'none' } }, h);
    const mi: string[] = [];
    document.body.addEventListener('hass-more-info', (e) => mi.push((e as CustomEvent).detail.entityId));
    press(tile(el));
    vi.advanceTimersByTime(600);
    release(tile(el));
    expect(mi).toEqual([]);
    const seen = nav();
    const s = await mount(TAG, { tap_action: { action: 'call-service', service: 'automation.trigger' }, hold_action: { action: 'navigate', navigation_path: '/config/automation' } }, h);
    press(tile(s));
    vi.advanceTimersByTime(600);
    release(tile(s));
    tile(s).click();
    expect(seen).toEqual(['/config/automation']);
  });
  it('rejects a navigate without a path starting with /', () => {
    const mk = (c: unknown) => () => (document.createElement(TAG) as unknown as CuestSpellTile).setConfig(c);
    expect(mk({ tap_action: { action: 'navigate' } })).toThrow(/navigation_path/);
    expect(mk({ tap_action: { action: 'navigate', navigation_path: 'http://x' } })).toThrow(/navigation_path/);
    expect(mk({ entity: 'light.a', hold_action: { action: 'navigate' } })).toThrow(/navigation_path/);
    expect(mk({ entity: 'light.a', hold_action: { action: 'call-service', service: 'a.b' } })).toThrow(/hold_action.*one of/);
    expect(mk({ entity: 'light.a', hold_action: 'x' })).toThrow(/hold_action/);
  });
});

describe('spell tile spin and glow', () => {
  type El = HTMLElement & { hass: unknown };
  const wash = (s: string, extra: Record<string, ReturnType<typeof st>> = {}) =>
    fakeHass({ states: { 'sensor.w': st('Wäscht'), 'sensor.s': st(s), ...extra } });

  it('spins the icon while the matched entity is in a listed state', async () => {
    const cfg = { entity: 'sensor.w', icon: 'mdi:washing-machine', variant: 'wide', spin: { entity: 'sensor.s', state: ['running', 'rinsing'] } };
    const el = await mount<El>(TAG, cfg, wash('running'));
    expect(root(el).querySelector('.glyph.spinning')).not.toBeNull();
    el.hass = wash('end');
    await done(el);
    expect(root(el).querySelector('.glyph.spinning')).toBeNull();
  });

  it('spin defaults to the tile entity and accepts a single state string', async () => {
    const el = await mount(TAG, { entity: 'switch.x', icon: 'mdi:fan', spin: { state: 'on' } }, one('switch.x', st('on')));
    expect(root(el).querySelector('.glyph.spinning')).not.toBeNull();
  });

  it('glows while the glow entity matches', async () => {
    const h = (g: string) => fakeHass({ states: { 'sensor.w': st('Aus'), 'binary_sensor.g': st(g) } });
    const el = await mount<El>(TAG, { entity: 'sensor.w', variant: 'wide', glow: { entity: 'binary_sensor.g', state: 'on' } }, h('on'));
    expect(tile(el).classList.contains('glowing')).toBe(true);
    el.hass = h('off');
    await done(el);
    expect(tile(el).classList.contains('glowing')).toBe(false);
  });

  it('ignores spin and glow entities that do not exist', async () => {
    const cfg = { entity: 'sensor.w', icon: 'mdi:washing-machine', variant: 'wide', spin: { entity: 'sensor.nope', state: 'on' }, glow: { entity: 'sensor.nope', state: 'on' } };
    const el = await mount(TAG, cfg, wash('x'));
    expect(root(el).querySelector('.spinning')).toBeNull();
    expect(root(el).querySelector('.glowing')).toBeNull();
    expect(root(el).querySelector('.warn')).toBeNull();
    expectClean(el);
  });

  it('rejects a spin without state', () => {
    const mk = (c: unknown) => () => (document.createElement(TAG) as unknown as CuestSpellTile).setConfig(c);
    expect(mk({ entity: 'sensor.w', spin: { entity: 'sensor.s' } })).toThrow(/"spin" needs a "state"/);
    expect(mk({ entity: 'sensor.w', glow: 'on' })).toThrow(/"glow"/);
  });

  it('stops spin and glow under reduced motion', () => {
    const reduced = css().split('prefers-reduced-motion').slice(1).join('');
    expect(reduced).toMatch(/\.spinning[^{]*\{[^}]*animation:\s*none/);
    expect(reduced).toMatch(/\.glowing[^{]*\{[^}]*animation:\s*none/);
  });
});

describe('spell tile glow without an entity', () => {
  it('updates the glow of a call-service tile when the glow entity changes', async () => {
    type El = HTMLElement & { hass: unknown };
    const h = (g: string) => fakeHass({ states: { 'binary_sensor.g': st(g) } });
    const cfg = { name: 'Erledigt', variant: 'wide', tap_action: { action: 'call-service', service: 'script.turn_on' }, glow: { entity: 'binary_sensor.g', state: 'on' } };
    const el = await mount<El>(TAG, cfg, h('off'));
    expect(tile(el).classList.contains('glowing')).toBe(false);
    el.hass = h('on');
    await done(el);
    expect(tile(el).classList.contains('glowing')).toBe(true);
  });
});

describe('lock tiles', () => {
  const lock = (state: string) => one('lock.front', st(state, { friendly_name: 'Front door' }));

  it('unlocked: Unlocked, lit, a tap locks', async () => {
    const h = lock('unlocked');
    const el = await mount(TAG, { entity: 'lock.front', variant: 'wide' }, h);
    expect(text(el)).toContain('Unlocked');
    expect(tile(el).classList.contains('lit')).toBe(true);
    tile(el).click();
    expect(h.callService).toHaveBeenCalledWith('lock', 'lock', { entity_id: 'lock.front' });
    expectClean(el);
  });

  it('open: Open, a tap locks', async () => {
    const h = lock('open');
    const el = await mount(TAG, { entity: 'lock.front', variant: 'wide' }, h);
    expect(text(el)).toContain('Open');
    tile(el).click();
    expect(h.callService).toHaveBeenCalledWith('lock', 'lock', { entity_id: 'lock.front' });
  });

  it('locked: a short tap only shows the hint; a 1000 ms hold unlocks, 999 ms does nothing', async () => {
    const h = lock('locked');
    const el = await mount(TAG, { entity: 'lock.front', variant: 'wide' }, h);
    expect(text(el)).toContain('Locked');
    expect(tile(el).classList.contains('lit')).toBe(false);
    press(tile(el));
    vi.advanceTimersByTime(999);
    release(tile(el));
    tile(el).click();
    await done(el);
    expect(h.callService).not.toHaveBeenCalled();
    expect(text(el)).toContain('Hold to unlock');
    vi.advanceTimersByTime(3000);
    await done(el);
    expect(text(el)).not.toContain('Hold to unlock');
    press(tile(el));
    vi.advanceTimersByTime(1000);
    release(tile(el));
    tile(el).click();
    expect(h.callService).toHaveBeenCalledTimes(1);
    expect(h.callService).toHaveBeenCalledWith('lock', 'unlock', { entity_id: 'lock.front' });
  });

  it.each(['locking', 'unlocking', 'opening'])('%s: in-between word, a tap or hold calls nothing', async (state) => {
    const h = lock(state);
    const el = await mount(TAG, { entity: 'lock.front', variant: 'wide' }, h);
    expect(text(el)).toMatch(/…/);
    tile(el).click();
    press(tile(el));
    vi.advanceTimersByTime(1500);
    release(tile(el));
    tile(el).click();
    expect(h.callService).not.toHaveBeenCalled();
  });

  it.each(['jammed', 'unavailable', 'unknown'])('%s: a tap opens more-info and calls nothing', async (state) => {
    const h = lock(state);
    const el = await mount(TAG, { entity: 'lock.front', variant: 'wide' }, h);
    if (state === 'jammed') expect(text(el)).toContain('Stuck');
    const seen: string[] = [];
    document.body.addEventListener('hass-more-info', (e) => seen.push((e as CustomEvent).detail.entityId));
    tile(el).click();
    expect(seen).toEqual(['lock.front']);
    expect(h.callService).not.toHaveBeenCalled();
  });

  it('German words', async () => {
    const h = fakeHass({ states: { 'lock.front': st('locked') }, language: 'de' });
    const el = await mount(TAG, { entity: 'lock.front', variant: 'wide' }, h);
    expect(text(el)).toContain('Abgesperrt');
    setArcaneLanguage('en');
  });
});

describe('hold_to_run', () => {
  const cfg = {
    entity: 'lock.opener',
    variant: 'wide',
    tap_action: { action: 'call-service', service: 'lock.open', data: { entity_id: 'lock.opener' } },
    hold_to_run: true,
    state_text: 'Hold to open',
  };
  const opener = () => one('lock.opener', st('locked', { friendly_name: 'Gate' }));

  it('a short tap shows the hint and runs nothing; 1000 ms runs once, the click after it does not run again', async () => {
    const h = opener();
    const el = await mount(TAG, cfg, h);
    tile(el).click();
    await done(el);
    expect(h.callService).not.toHaveBeenCalled();
    expect(text(el)).toContain('Hold to open');
    press(tile(el));
    vi.advanceTimersByTime(999);
    expect(h.callService).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(h.callService).toHaveBeenCalledWith('lock', 'open', { entity_id: 'lock.opener' });
    release(tile(el));
    tile(el).click();
    expect(h.callService).toHaveBeenCalledTimes(1);
  });

  it('the default hint when there is no state_text', async () => {
    const h = opener();
    const { state_text: _, ...rest } = cfg;
    const el = await mount(TAG, rest, h);
    tile(el).click();
    await done(el);
    expect(text(el)).toContain('Hold to run');
  });

  it('arming while held; leaving mid-hold cancels and clears it', async () => {
    const h = opener();
    const el = await mount(TAG, cfg, h);
    press(tile(el));
    await done(el);
    expect(tile(el).classList.contains('arming')).toBe(true);
    vi.advanceTimersByTime(500);
    tile(el).dispatchEvent(new Event('pointerleave'));
    await done(el);
    expect(tile(el).classList.contains('arming')).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(h.callService).not.toHaveBeenCalled();
  });

  it('arming fill respects reduced motion', () => {
    expect(css()).toMatch(/\.tile\.arming/);
    expect(css()).toMatch(/prefers-reduced-motion[^\n]*\.tile\.arming::after\{transition:none\}/);
  });

  it('rejects hold_to_run that is not true or false', () => {
    const mk = (c: unknown) => () => (document.createElement(TAG) as unknown as CuestSpellTile).setConfig(c);
    expect(mk({ ...cfg, hold_to_run: 'yes' })).toThrow(/hold_to_run/);
    expect(mk({ ...cfg, hold_to_run: false })).not.toThrow();
  });
});

describe('time tiles', () => {
  const NOW = Date.parse('2026-12-15T18:00:00Z');
  const stamp = (msAgo: number) =>
    st('2026-12-15 18:55:00', { has_date: true, has_time: true, timestamp: (NOW - msAgo) / 1000, friendly_name: 'Bell' });

  beforeEach(() => vi.setSystemTime(NOW));

  it('input_datetime reads 5 min ago and moves on after a minute; never lit; tap opens more-info', async () => {
    const h = one('input_datetime.bell', stamp(5 * 60_000));
    const el = await mount(TAG, { entity: 'input_datetime.bell', variant: 'wide' }, h);
    expect(text(el)).toContain('5 min ago');
    expect(tile(el).classList.contains('lit')).toBe(false);
    vi.advanceTimersByTime(60_000);
    await done(el);
    expect(text(el)).toContain('6 min ago');
    const seen: string[] = [];
    document.body.addEventListener('hass-more-info', (e) => seen.push((e as CustomEvent).detail.entityId));
    tile(el).click();
    expect(seen).toEqual(['input_datetime.bell']);
    expectClean(el);
  });

  it('a timestamp sensor reads 2 h ago', async () => {
    const iso = new Date(NOW - 2 * 3600_000 - 60_000).toISOString();
    const el = await mount(TAG, { entity: 'sensor.last', variant: 'wide' }, one('sensor.last', st(iso, { device_class: 'timestamp' })));
    expect(text(el)).toContain('2 h ago');
  });

  it('unknown reads never; a date-only helper and a junk sensor read a dash', async () => {
    const a = await mount(TAG, { entity: 'input_datetime.bell', variant: 'wide' }, one('input_datetime.bell', st('unknown', { has_date: true, has_time: true })));
    expect(text(a)).toContain('never');
    const b = await mount(TAG, { entity: 'input_datetime.day', variant: 'wide' }, one('input_datetime.day', st('2026-12-15', { has_date: true, has_time: false, timestamp: NOW / 1000 })));
    expect(text(b)).not.toMatch(/ago|never/);
    const c = await mount(TAG, { entity: 'sensor.last', variant: 'wide' }, one('sensor.last', st('soon', { device_class: 'timestamp' })));
    expect(text(c)).toContain('—');
    expectClean(c);
  });

  it('a stamp in the future reads just now', async () => {
    const el = await mount(TAG, { entity: 'input_datetime.bell', variant: 'wide' }, one('input_datetime.bell', stamp(-3 * 60_000)));
    expect(text(el)).toContain('just now');
  });

  it('German', async () => {
    const el = await mount(TAG, { entity: 'input_datetime.bell', variant: 'wide' }, fakeHass({ states: { 'input_datetime.bell': stamp(3 * 3600_000) }, language: 'de' }));
    expect(text(el)).toContain('vor 3 Std.');
    setArcaneLanguage('en');
  });

  it('agoParts boundaries', () => {
    const s = 1000;
    const m = 60 * s;
    const hr = 60 * m;
    expect(agoParts(-5 * m)).toEqual({ key: 'now' });
    expect(agoParts(59 * s)).toEqual({ key: 'now' });
    expect(agoParts(60 * s)).toEqual({ key: 'min', n: 1 });
    expect(agoParts(59 * m + 59 * s)).toEqual({ key: 'min', n: 59 });
    expect(agoParts(60 * m)).toEqual({ key: 'hour', n: 1 });
    expect(agoParts(23 * hr + 59 * m)).toEqual({ key: 'hour', n: 23 });
    expect(agoParts(24 * hr)).toEqual({ key: 'day1' });
    expect(agoParts(48 * hr)).toEqual({ key: 'day', n: 2 });
  });

  it('the minute timer stops when the tile is removed', async () => {
    const el = await mount(TAG, { entity: 'input_datetime.bell', variant: 'wide' }, one('input_datetime.bell', stamp(60_000)));
    expect(vi.getTimerCount()).toBe(1);
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('review fixes', () => {
  const NOW = Date.parse('2026-12-15T18:00:00Z');
  beforeEach(() => vi.setSystemTime(NOW));

  it('a time tile keeps counting after it is removed and added back', async () => {
    const h = one('input_datetime.bell', st('x', { has_date: true, has_time: true, timestamp: (NOW - 5 * 60_000) / 1000 }));
    const el = await mount(TAG, { entity: 'input_datetime.bell', variant: 'wide' }, h);
    el.remove();
    document.body.appendChild(el);
    vi.advanceTimersByTime(60_000);
    await done(el);
    expect(text(el)).toContain('6 min ago');
  });

  it.each([0, -3600, 946684799])('a helper at %s (before 2000, never set) reads never', async (ts) => {
    const h = one('input_datetime.bell', st('1970-01-01 00:00:00', { has_date: true, has_time: true, timestamp: ts }));
    const el = await mount(TAG, { entity: 'input_datetime.bell', variant: 'wide' }, h);
    expect(text(el)).toContain('never');
  });

  it('touch: the click after a long unlock hold does not lock again', async () => {
    const h = one('lock.front', st('locked'));
    const el = await mount(TAG, { entity: 'lock.front', variant: 'wide' }, h);
    press(tile(el));
    vi.advanceTimersByTime(1000);
    await flush();
    expect(h.callService).toHaveBeenCalledWith('lock', 'unlock', { entity_id: 'lock.front' });
    (el as unknown as { hass: unknown }).hass = one('lock.front', st('unlocked'));
    await done(el);
    vi.advanceTimersByTime(1500);
    release(tile(el));
    tile(el).dispatchEvent(new Event('pointerleave'));
    tile(el).click();
    const calls = [...(h.callService as ReturnType<typeof vi.fn>).mock.calls, ...((el as unknown as { hass: { callService: ReturnType<typeof vi.fn> } }).hass.callService.mock.calls)];
    expect(calls).toEqual([['lock', 'unlock', { entity_id: 'lock.front' }]]);
  });
});
