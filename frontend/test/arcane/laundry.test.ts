import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HassState } from '../../src/hass-types';
import { expectClean, fakeHass, mount, st, text } from './fake-hass';
import { CuestLaundryCard, leftText, progressSegments } from '../../src/arcane/laundry';
import '../../src/arcane/laundry';
import { arcaneBase } from '../../src/arcane/theme';
import { ARCANE_COPY_DE } from '../../src/arcane/copy-de';
import { setArcaneLanguage } from '../../src/arcane/copy';

const TAG = 'cuest-laundry-card';
const PH = 'sensor.washer_status';
const FIN = 'sensor.washer_finish';
const TOT = 'sensor.washer_total';
const CFG = { entity: PH, finish: FIN, total: TOT };
const NOW = '2026-12-10T09:53:00Z';

const root = (el: HTMLElement) => el.shadowRoot!;
const card = (el: HTMLElement) => root(el).querySelector<HTMLElement>('.laundry')!;
const main = (el: HTMLElement) => root(el).querySelector<HTMLElement>('.main')!;
const emptyBtn = (el: HTMLElement) => root(el).querySelector<HTMLButtonElement>('button.empty');
const sprite = (el: HTMLElement) => root(el).querySelector('svg.machine')!;
const bar = (el: HTMLElement) => root(el).querySelector('.bar');
const segs = (el: HTMLElement) => Array.from(root(el).querySelectorAll('.bar .seg'));
const meta = (el: HTMLElement) => root(el).querySelector('.meta')?.textContent?.trim() ?? null;
const done = (el: HTMLElement) => (el as unknown as { updateComplete: Promise<boolean> }).updateComplete;

/** A house in Vienna whose phase sensor is `state`; HA formats states as "Fmt <state>". */
function house(state: string | null, finish?: string, total?: string, lastChanged?: string) {
  const states: Record<string, HassState> = {};
  if (state !== null) {
    states[PH] = { ...st(state, { friendly_name: 'Waschmaschine' }), ...(lastChanged ? { last_changed: lastChanged } : {}) };
  }
  if (finish !== undefined) states[FIN] = st(finish, { device_class: 'timestamp' });
  if (total !== undefined) states[TOT] = st(total, { unit_of_measurement: 'min' });
  return Object.assign(fakeHass({ states }), {
    config: { time_zone: 'Europe/Vienna' },
    formatEntityState: (s: HassState) => `Fmt ${s.state}`,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(NOW));
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('time helpers', () => {
  it('leftText reads minutes, hours, or both, rounded up and never 0 min', () => {
    expect(leftText(38)).toBe('38 min');
    expect(leftText(160)).toBe('2 h 40 min');
    expect(leftText(60)).toBe('1 h');
    expect(leftText(0.2)).toBe('1 min');
    expect(leftText(0)).toBe('1 min');
    expect(leftText(59.1)).toBe('1 h');
  });

  it('progressSegments fills 12 segments, clamped; null without valid numbers', () => {
    expect(progressSegments(38, 272)).toBe(10);
    expect(progressSegments(null, 272)).toBeNull();
    expect(progressSegments(38, 0)).toBeNull();
    expect(progressSegments(38, NaN)).toBeNull();
    expect(progressSegments(38, null)).toBeNull();
    expect(progressSegments(400, 272)).toBe(0);
    expect(progressSegments(-5, 272)).toBe(12);
  });
});

describe('laundry card', () => {
  it('drying: phase, finish time, minutes left, gold border, dry sprite and a 10 of 12 bar', async () => {
    const el = await mount(TAG, CFG, house('drying', '2026-12-10T10:31:54+00:00', '272'));
    expect(text(el)).toContain('Waschmaschine');
    expect(text(el)).toContain('Fmt drying');
    expect(meta(el)).toBe('done at 11:31 · 38 min left');
    expect(card(el).classList.contains('active')).toBe(true);
    expect(sprite(el).classList.contains('p-dry')).toBe(true);
    expect(segs(el)).toHaveLength(12);
    expect(segs(el).filter((s) => s.classList.contains('on'))).toHaveLength(10);
    expectClean(el);
  });

  it('weighing without a finish time is working out the time, with no bar', async () => {
    const el = await mount(TAG, CFG, house('detecting', 'unknown', '272'));
    expect(meta(el)).toBe('working out the time');
    expect(sprite(el).classList.contains('p-weigh')).toBe(true);
    expect(bar(el)).toBeNull();
    expectClean(el);
  });

  it('end: finished at the time the phase entity entered end, well-done, door open, no bar', async () => {
    const el = await mount(TAG, CFG, house('end', '2026-12-10T10:31:54+00:00', '272', '2026-12-10T10:31:00Z'));
    expect(meta(el)).toBe('finished 11:31');
    expect(card(el).classList.contains('well')).toBe(true);
    expect(card(el).classList.contains('active')).toBe(false);
    expect(sprite(el).classList.contains('p-done')).toBe(true);
    expect(bar(el)).toBeNull();
    expectClean(el);
  });

  it('pause: time left frozen at the pause, with the bar; it does not count down', async () => {
    // Paused at 09:43 (phase entity changed then); the finish sensor is stale at 10:53.
    const el = await mount(TAG, CFG, house('pause', '2026-12-10T10:53:00Z', '272', '2026-12-10T09:43:00Z'));
    expect(meta(el)).toBe('paused · 1 h 10 min left');
    expect(card(el).classList.contains('active')).toBe(false);
    expect(sprite(el).classList.contains('p-pause')).toBe(true);
    const filled = () => segs(el).filter((s) => s.classList.contains('on')).length;
    expect(segs(el)).toHaveLength(12);
    expect(filled()).toBe(9); // round(12 * (1 - 70 / 272))
    vi.advanceTimersByTime(5 * 60_000);
    await done(el);
    expect(meta(el)).toBe('paused · 1 h 10 min left');
    expect(filled()).toBe(9);
    expectClean(el);
  });

  it('pause: a finish sensor that changed after the pause counts from its own change', async () => {
    const h = house('pause', '2026-12-10T10:53:00Z', '272', '2026-12-10T09:43:00Z');
    h.states[FIN] = { ...h.states[FIN], last_changed: '2026-12-10T09:48:00Z' };
    const el = await mount(TAG, CFG, h);
    expect(meta(el)).toBe('paused · 1 h 5 min left');
  });

  it('reserved (delayed start): starts later with the finish time, no bar', async () => {
    const el = await mount(TAG, CFG, house('reserved', '2026-12-10T13:00:00Z', '272'));
    expect(meta(el)).toBe('starts later · done at 14:00');
    expect(sprite(el).classList.contains('p-pause')).toBe(true);
    expect(bar(el)).toBeNull();
    expectClean(el);
  });

  it('initial (standby) is a still machine, not washing', async () => {
    const el = await mount(TAG, CFG, house('initial', '2026-12-10T10:31:54+00:00', '272'));
    expect(sprite(el).classList.contains('p-off')).toBe(true);
    expect(card(el).classList.contains('active')).toBe(false);
    expect(meta(el)).toBeNull();
  });

  it.each([
    ['1', 'h', 4],
    ['3600', 's', 4],
    ['60', 'min', 4],
    ['60', undefined, 4],
    ['0.0416667', 'd', 4],
  ])('total %s %s is read in its unit', async (total, unit, on) => {
    const h = house('drying', '2026-12-10T10:31:54+00:00');
    h.states[TOT] = st(total, unit ? { unit_of_measurement: unit } : {});
    const el = await mount(TAG, CFG, h); // 38 min left
    expect(segs(el).filter((s) => s.classList.contains('on'))).toHaveLength(on);
  });

  it('error needs a look and has the error border', async () => {
    const el = await mount(TAG, CFG, house('error', '2026-12-10T10:31:54+00:00', '272'));
    expect(meta(el)).toBe('needs a look');
    expect(card(el).classList.contains('error')).toBe(true);
    expect(sprite(el).classList.contains('p-error')).toBe(true);
    expect(bar(el)).toBeNull();
  });

  it('power_off: no meta line, off sprite', async () => {
    const el = await mount(TAG, CFG, house('power_off', 'unknown', 'unknown'));
    expect(meta(el)).toBeNull();
    expect(sprite(el).classList.contains('p-off')).toBe(true);
    expect(card(el).className).not.toMatch(/\b(active|well|error)\b/);
    expect(bar(el)).toBeNull();
    expectClean(el);
  });

  it.each(['unavailable', 'garbage', '2026-12-10T09:00:00+00:00'])('finish %s while drying: no time and no bar', async (finish) => {
    const el = await mount(TAG, CFG, house('drying', finish, '272'));
    expect(meta(el)).toBeNull();
    expect(bar(el)).toBeNull();
    expect(text(el)).not.toMatch(/\d\d:\d\d|NaN/);
    expectClean(el);
  });

  it('the last minute reads 1 min left, never 0', async () => {
    const el = await mount(TAG, CFG, house('drying', '2026-12-10T09:53:30Z', '272'));
    expect(meta(el)).toBe('done at 10:53 · 1 min left');
    expect(segs(el).filter((s) => s.classList.contains('on'))).toHaveLength(12);
  });

  it('the meta line may wrap after a "·", never inside a clause or a time', async () => {
    const el = await mount(TAG, CFG, house('running', '2026-12-10T12:33:00Z', '272'));
    expect(meta(el)).toBe('done at 13:33 · 2 h 40 min left');
    expect(Array.from(root(el).querySelectorAll('.meta .nw')).map((n) => n.textContent)).toEqual(['done at 13:33', '2 h 40 min left']);
    const css = CuestLaundryCard.styles.map((s) => (s as { cssText: string }).cssText).join('\n');
    expect(css).toMatch(/\.nw\{white-space:nowrap\}/);
    expect(css).not.toMatch(/\.meta\{[^}]*(nowrap|ellipsis)/);
    expect(main(el).getAttribute('aria-label')).toBe('Waschmaschine, Fmt running, done at 13:33 · 2 h 40 min left');
  });

  it('total unknown: time shown, no bar', async () => {
    const el = await mount(TAG, CFG, house('drying', '2026-12-10T10:31:54+00:00', 'unknown'));
    expect(meta(el)).toBe('done at 11:31 · 38 min left');
    expect(bar(el)).toBeNull();
  });

  it('works without finish and total configured', async () => {
    const el = await mount(TAG, { entity: PH }, house('running'));
    expect(sprite(el).classList.contains('p-wash')).toBe(true);
    expect(meta(el)).toBeNull();
    expect(bar(el)).toBeNull();
    expectClean(el);
  });

  it('unavailable phase entity is off; a missing one shows the friendly panel', async () => {
    const off = await mount(TAG, CFG, house('unavailable'));
    expect(sprite(off).classList.contains('p-off')).toBe(true);
    const gone = await mount(TAG, CFG, house(null));
    expect(root(gone).querySelector('.warn')).not.toBeNull();
    expect(text(gone)).toContain(`Entity not found: ${PH}`);
    expectClean(gone);
  });

  it('uses the raw state without formatEntityState, and the config name over the friendly name', async () => {
    const h = house('drying');
    delete (h as { formatEntityState?: unknown }).formatEntityState;
    const el = await mount(TAG, { entity: PH, name: 'Keller' }, h);
    expect(root(el).querySelector('.phase')!.textContent!.trim()).toBe('drying');
    expect(root(el).querySelector('.name')!.textContent!.trim()).toBe('Keller');
  });

  it('re-renders the phase name when HA finishes loading its state translations', async () => {
    // Before HA's entity translations arrive, formatEntityState gives back the raw state.
    const early = Object.assign(house('power_off'), { formatEntityState: (s: HassState) => s.state });
    const el = await mount(TAG, CFG, early);
    expect(root(el).querySelector('.phase')!.textContent!.trim()).toBe('power_off');
    // Same state, same minute: only the translation changed.
    (el as unknown as { hass: unknown }).hass = Object.assign(house('power_off'), { formatEntityState: () => 'Aus' });
    await done(el);
    expect(root(el).querySelector('.phase')!.textContent!.trim()).toBe('Aus');
  });

  it('phases maps extra states; an unknown phase key is a config error', async () => {
    const el = await mount(TAG, { entity: PH, phases: { washing: 'wash' } }, house('washing'));
    expect(sprite(el).classList.contains('p-wash')).toBe(true);
    const bad = document.createElement(TAG) as unknown as { setConfig(c: unknown): void };
    expect(() => bad.setConfig({ entity: PH, phases: { x: 'boil' } })).toThrow(/cuest-laundry-card: "phases".*"x"/);
    expect(() => bad.setConfig({ entity: PH, phases: ['wash'] })).toThrow(/"phases"/);
    expect(() => bad.setConfig({})).toThrow(/"entity" is required/);
    expect(() => bad.setConfig({ entity: PH, finish: 'nope' })).toThrow(/"finish"/);
  });

  it('ticks every minute without a new hass and stops when removed', async () => {
    const before = vi.getTimerCount();
    const el = await mount(TAG, CFG, house('drying', '2026-12-10T10:31:54+00:00', '272'));
    expect(meta(el)).toBe('done at 11:31 · 38 min left');
    vi.advanceTimersByTime(60_000);
    await done(el);
    expect(meta(el)).toBe('done at 11:31 · 37 min left');
    el.remove();
    expect(vi.getTimerCount()).toBe(before);
  });

  it('keeps the same sprite element while the phase stays, and swaps it when the phase changes', async () => {
    const el = await mount(TAG, CFG, house('drying', '2026-12-10T10:31:54+00:00', '272'));
    const first = sprite(el);
    vi.advanceTimersByTime(60_000);
    await done(el);
    (el as unknown as { hass: unknown }).hass = house('drying', '2026-12-10T10:35:00+00:00', '272');
    await done(el);
    expect(sprite(el)).toBe(first);
    (el as unknown as { hass: unknown }).hass = house('spinning', '2026-12-10T10:35:00+00:00', '272');
    await done(el);
    expect(sprite(el).classList.contains('p-spin')).toBe(true);
  });

  it('tap, Enter and Space open more-info for the phase entity', async () => {
    const el = await mount(TAG, CFG, house('drying'));
    const seen: string[] = [];
    document.body.addEventListener('hass-more-info', (e) => seen.push((e as CustomEvent).detail.entityId));
    const c = main(el);
    expect(c.getAttribute('role')).toBe('button');
    expect(c.getAttribute('tabindex')).toBe('0');
    c.click();
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    c.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(seen).toEqual([PH, PH, PH]);
  });

  it('stub picks a sensor in a washer state, else the placeholder', () => {
    const stub = (h?: unknown) => (CuestLaundryCard as unknown as { getStubConfig(h?: unknown): object }).getStubConfig(h);
    expect(stub(undefined)).toEqual({ entity: 'sensor.washer_status' });
    const h = fakeHass({ states: { 'switch.drying': st('drying'), 'sensor.t': st('21'), 'sensor.lg': st('end') } });
    expect(stub(h)).toEqual({ entity: 'sensor.lg' });
  });

  it('styles: no rotate and no filter anywhere, reduced motion stops the sprite', () => {
    const own = CuestLaundryCard.styles
      .filter((s) => s !== arcaneBase)
      .map((s) => (s as { cssText: string }).cssText)
      .join('\n');
    expect(own).toContain('.machine');
    expect(own).not.toMatch(/rotate|filter:/);
    expect(own).toContain('prefers-reduced-motion: reduce');
    expect(own).toMatch(/\.phase\{[^}]*overflow-wrap:anywhere;hyphens:auto/);
  });

  describe('waiting to be emptied', () => {
    const WAIT = 'binary_sensor.laundry_waiting';
    const withWait = (state: string, waiting: string | null, finish?: string) => {
      const h = house(state, finish);
      if (waiting !== null) h.states[WAIT] = st(waiting);
      return h;
    };

    it('glows and shows the Emptied button while the waiting sensor is on', async () => {
      const el = await mount(TAG, { ...CFG, waiting: WAIT }, withWait('power_off', 'on'));
      expect(card(el).classList.contains('waiting')).toBe(true);
      expect(emptyBtn(el)?.textContent?.trim()).toBe('Emptied');
      expect(emptyBtn(el)?.getAttribute('aria-label')).toBe('Mark the laundry as emptied');
      expect(meta(el)).toBe('waiting to be emptied');
      expectClean(el);
    });

    it('keeps the finished time when the machine reports one', async () => {
      const el = await mount(TAG, { ...CFG, waiting: WAIT }, withWait('end', 'on'));
      expect(meta(el)).toMatch(/^finished /);
      expect(emptyBtn(el)).not.toBeNull();
    });

    it('no glow and no button when the sensor is off, missing, or not configured', async () => {
      for (const [cfg, h] of [
        [{ ...CFG, waiting: WAIT }, withWait('power_off', 'off')],
        [{ ...CFG, waiting: WAIT }, withWait('power_off', null)],
        [CFG, withWait('power_off', 'on')],
      ] as const) {
        const el = await mount(TAG, cfg, h);
        expect(card(el).classList.contains('waiting')).toBe(false);
        expect(emptyBtn(el)).toBeNull();
        expect(meta(el)).toBeNull();
      }
    });

    it('Emptied completes the laundry quest of this machine, once, without opening more-info', async () => {
      const h = withWait('end', 'on');
      const el = await mount(TAG, { ...CFG, waiting: WAIT }, h);
      const seen: string[] = [];
      document.body.addEventListener('hass-more-info', (e) => seen.push((e as CustomEvent).detail.entityId));
      emptyBtn(el)!.click();
      await done(el);
      expect(emptyBtn(el)!.getAttribute('aria-disabled')).toBe('true');
      emptyBtn(el)!.click();
      expect(h.callService).toHaveBeenCalledTimes(1);
      expect(h.callService).toHaveBeenCalledWith('cuest', 'complete_quest', { dedupe_key: 'laundry:sensor.washer_status:*' });
      expect(seen).toEqual([]);
      await vi.advanceTimersByTimeAsync(0);
      await done(el);
      expect(emptyBtn(el)!.getAttribute('aria-disabled')).toBe('false');
    });

    it('a failed call shows a note and frees the button; the next tap clears the note', async () => {
      const h = withWait('end', 'on');
      (h.callService as unknown as { mockRejectedValueOnce(e: unknown): void }).mockRejectedValueOnce(new Error('quest_not_found'));
      const el = await mount(TAG, { ...CFG, waiting: WAIT }, h);
      emptyBtn(el)!.click();
      await vi.advanceTimersByTimeAsync(0);
      await done(el);
      expect(root(el).querySelector('.note[role="status"]')?.textContent).toBe('Cuest could not mark it emptied right now. Try again soon.');
      expect(emptyBtn(el)!.getAttribute('aria-disabled')).toBe('false');
      emptyBtn(el)!.click();
      await vi.advanceTimersByTimeAsync(0);
      await done(el);
      expect(root(el).querySelector('.note')).toBeNull();
      expect(h.callService).toHaveBeenCalledTimes(2);
    });

    it('gold border wins over the done and error tones while waiting', () => {
      const css = CuestLaundryCard.styles.map((s) => (s as { cssText: string }).cssText).join('\n');
      const at = (sel: string) => css.indexOf(sel);
      expect(at('.laundry.waiting{')).toBeGreaterThan(at('.laundry.well{'));
      expect(at('.laundry.waiting{')).toBeGreaterThan(at('.laundry.error{'));
      // Reduced motion must come after the glow rule or the glow keeps running.
      expect(at('reduce){.laundry.waiting{animation:none}')).toBeGreaterThan(at('.laundry.waiting{border-color'));
    });

    it('quest_key overrides the quest it completes', async () => {
      const h = withWait('end', 'on');
      const el = await mount(TAG, { ...CFG, waiting: WAIT, quest_key: 'laundry:keller' }, h);
      emptyBtn(el)!.click();
      expect(h.callService).toHaveBeenCalledWith('cuest', 'complete_quest', { dedupe_key: 'laundry:keller' });
    });

    it('re-renders when only the waiting sensor changes', async () => {
      const el = await mount(TAG, { ...CFG, waiting: WAIT }, withWait('power_off', 'on'));
      expect(emptyBtn(el)).not.toBeNull();
      (el as unknown as { hass: unknown }).hass = withWait('power_off', 'off');
      await done(el);
      expect(emptyBtn(el)).toBeNull();
    });

    it('rejects a waiting value that is not an entity id', () => {
      const el = document.createElement(TAG) as unknown as { setConfig(c: unknown): void };
      expect(() => el.setConfig({ ...CFG, waiting: 'nope' })).toThrow(/waiting/);
    });

    it('styles: gold glow that reduced motion stops, stacked layout on narrow cards', () => {
      const css = CuestLaundryCard.styles.map((s) => (s as { cssText: string }).cssText).join('\n');
      expect(css).toMatch(/\.laundry\.waiting\{[^}]*animation:glow/);
      expect(css).toMatch(/prefers-reduced-motion: reduce\)\{\.laundry\.waiting\{animation:none\}/);
      expect(css).toMatch(/@container laundry \(max-width: 300px\)\{\.laundry,\.main\{flex-direction:column/);
      expect(css).toMatch(/\.empty\{[^}]*min-height:44px/);
      // The button takes its own line before the name has to break: the text keeps 250 px, the button only what is left.
      expect(css).toMatch(/\.main\{[^}]*flex:999 1 250px/);
      expect(css).toMatch(/\.laundry\{[^}]*flex-wrap:wrap/);
    });
  });
});

describe('laundry card in German', () => {
  const WAIT = 'binary_sensor.laundry_waiting';
  const german = <T extends { locale?: { language: string } }>(h: T, language = 'de-AT'): T => Object.assign(h, { locale: { language } });
  afterEach(() => setArcaneLanguage('en'));

  it('a German Home Assistant gets the German finish time and minutes left', async () => {
    const el = await mount(TAG, CFG, german(house('drying', '2026-12-10T10:31:54+00:00', '272')));
    expect(meta(el)).toBe('fertig um 11:31 · noch 38 Min.');
    expect(leftText(160)).toBe('2 Std. 40 Min.');
    expect(leftText(60)).toBe('1 Std.');
    expectClean(el);
  });

  it('the waiting button and its label come from the German table; English again when the language changes back', async () => {
    const h = german(house('power_off'));
    h.states[WAIT] = st('on');
    const el = await mount(TAG, { ...CFG, waiting: WAIT }, h);
    expect(emptyBtn(el)?.textContent?.trim()).toBe(ARCANE_COPY_DE.laundryEmptied);
    expect(emptyBtn(el)?.getAttribute('aria-label')).toBe(ARCANE_COPY_DE.laundryEmptiedAria);
    expect(meta(el)).toBe(ARCANE_COPY_DE.laundryWaiting);
    expect(ARCANE_COPY_DE.laundryEmptied).toBe('Geleert');

    // Same states, only the language changes: the card still re-renders.
    (el as unknown as { hass: unknown }).hass = { ...h, locale: { language: 'en' } };
    await done(el);
    expect(emptyBtn(el)?.textContent?.trim()).toBe('Emptied');
    expect(meta(el)).toBe('waiting to be emptied');
  });
});
