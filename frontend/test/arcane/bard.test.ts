import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HassState } from '../../src/hass-types';
import { expectClean, fakeHass, mount, st, text } from './fake-hass';
import { CuestBardCard, type BardRun, type Speaker } from '../../src/arcane/bard';
import { parseService } from '../../src/arcane/base';
import { ARCANE_COPY as C, setArcaneLanguage } from '../../src/arcane/copy';
import '../../src/arcane/bard';

const TAG = 'cuest-bard-card';
const SB = 'media_player.soundbar_ma';
const TV = 'media_player.wohnzimmer_3';
const TV_WAKE = 'media_player.wohnzimmer_4';
const BARD = 'sensor.cuest_bard';
const COVER = '/api/media_player_proxy/media_player.soundbar_ma?token=abc&cache=1';
const SPEAKERS = [{ player: SB, name: 'Soundbar' }, { player: TV, name: 'Samsung TV', wake: TV_WAKE }];
const CFG = { name: 'Wohnzimmer', speakers: SPEAKERS };
const NOW = new Date('2026-12-10T12:00:00Z');

/** The card with the members Task 5 builds on; Omit drops the private ones so the intersection stays usable. */
type Card = Omit<CuestBardCard, '_run' | '_callPlay'> & {
  config: Record<string, unknown>;
  _speaker: number;
  _run(): BardRun | null;
  _callPlay(speaker: Speaker, extra: Record<string, unknown>): Promise<void>;
};

const root = (el: HTMLElement) => el.shadowRoot!;
const done = (el: HTMLElement) => (el as unknown as { updateComplete: Promise<boolean> }).updateComplete;
const btn = (el: HTMLElement, label: string) => root(el).querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const stage = (el: HTMLElement) => root(el).querySelector('svg.stage')!;
const segs = (el: HTMLElement) => Array.from(root(el).querySelectorAll('.bar i'));
const on = (els: Element[]) => els.filter((e) => e.classList.contains('on')).length;
const vols = (el: HTMLElement) => Array.from(root(el).querySelectorAll<HTMLButtonElement>('.vol button'));
const setVol = (el: HTMLElement, n: number) => vols(el)[n - 1].click();
const times = (el: HTMLElement) => Array.from(root(el).querySelectorAll('.times span')).map((s) => s.textContent!.trim());
const steps = (el: HTMLElement) => Array.from(root(el).querySelectorAll('.steps span')).map((s) => s.textContent!.replace(/\s+/g, ' ').trim());
const css = () => CuestBardCard.styles.map((s) => (s as { cssText: string }).cssText).join('\n');
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const deferred = () => {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

/** The soundbar playing "Mr. Brightside" from "Abend": 65 s into 222 s at NOW. */
const player = (over: Record<string, unknown> = {}, state = 'playing') =>
  st(state, {
    friendly_name: 'Soundbar MA',
    media_title: 'Mr. Brightside',
    media_artist: 'The Killers',
    media_playlist: 'Abend',
    media_position: 60,
    media_duration: 222,
    media_position_updated_at: '2026-12-10T11:59:55Z',
    volume_level: 0.6,
    entity_picture: COVER,
    ...over,
  });
const asleep = () => st('off', { friendly_name: 'Soundbar MA' });
const sensor = (state: string, over: Record<string, unknown> = {}) =>
  st(state, {
    player: SB,
    media_id: 'library://playlist/7',
    media_type: 'playlist',
    media_name: 'Bangers Only',
    woke: true,
    step_started: '2026-12-10T11:59:58Z',
    error: null,
    timeout: 40,
    playlists: [],
    fanfare_at: null,
    fanfare_title: null,
    fanfare_xp: null,
    ...over,
  });
function house(sb: HassState | null = asleep(), bard: HassState | null = null, extra: Record<string, HassState> = {}) {
  const states: Record<string, HassState> = { [TV]: st('off', { friendly_name: 'Samsung TV' }), ...extra };
  if (sb) states[SB] = sb;
  if (bard) states[BARD] = bard;
  return fakeHass({ states, entities: { [SB]: { area_id: 'wz' } as never }, areas: { wz: { area_id: 'wz', name: 'Stube' } as never } });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('parseService', () => {
  it('splits domain.service and rejects anything else', () => {
    expect(parseService('script.turn_on', TAG)).toEqual(['script', 'turn_on']);
    for (const bad of ['nope', 'a.b.c', 'Script.turn_on', '.x', 'x.', 'a b.c', '']) expect(() => parseService(bad, TAG)).toThrow(/service/);
  });
});

describe('bard config', () => {
  const card = (c: unknown) => {
    const el = document.createElement(TAG) as Card;
    el.setConfig(c);
    return el.config;
  };
  const mk = (c: unknown) => () => card(c);

  it('reads speakers; a single wake entity becomes a list', () => {
    const cfg = card({
      name: 'Wohnzimmer',
      speakers: [{ player: SB }, { player: TV, name: 'Samsung TV', wake: TV_WAKE }, { player: 'media_player.lg', wake: ['switch.a', 'switch.b'] }],
    });
    expect(cfg.speakers).toEqual([
      { player: SB },
      { player: TV, name: 'Samsung TV', wake: [TV_WAKE] },
      { player: 'media_player.lg', wake: ['switch.a', 'switch.b'] },
    ]);
    expect(cfg.name).toBe('Wohnzimmer');
    expect(cfg.playlists).toBe('favorites');
    expect(cfg.status_entity).toBe('sensor.cuest_bard');
  });

  it('takes a hand-made playlist list and another status entity', () => {
    const cfg = card({ speakers: [{ player: SB }], playlists: [{ name: 'Abend', media_id: 'library://playlist/1' }], status_entity: 'sensor.cuest_bard_2' });
    expect(cfg.playlists).toEqual([{ name: 'Abend', media_id: 'library://playlist/1' }]);
    expect(cfg.status_entity).toBe('sensor.cuest_bard_2');
    expect(card({ speakers: [{ player: SB }], playlists: 'favorites' }).playlists).toBe('favorites');
  });

  it('an old entity-only config becomes one speaker without wake', () => {
    expect(card({ entity: SB }).speakers).toEqual([{ player: SB }]);
    expect(card({ entity: TV, speakers: [{ player: SB }] }).speakers).toEqual([{ player: SB }]);
  });

  it('still accepts the old variant and sources', () => {
    const cfg = card({ entity: SB, variant: 'compact', sources: [{ name: 'Radio', service: 'script.radio', data: { x: 1 } }] });
    expect(cfg.variant).toBe('compact');
    expect(cfg.sources).toEqual([{ name: 'Radio', service: 'script.radio', data: { x: 1 } }]);
    const five = Array.from({ length: 5 }, (_, i) => ({ name: `S${i}`, service: 'script.turn_on' }));
    expect(mk({ entity: SB, sources: five })).toThrow(/at most 4/);
    expect(mk({ entity: SB, sources: five.slice(0, 4) })).not.toThrow();
    expect(mk({ entity: SB, sources: [{ name: 'A', service: 'nope' }] })).toThrow(/service/);
    expect(mk({ entity: SB, variant: 'big' })).toThrow(/variant.*one of full, compact/);
  });

  it('rejects bad config with the tag in the message', () => {
    expect(mk({})).toThrow(/cuest-bard-card.*speakers/);
    expect(mk({ speakers: [] })).toThrow(/cuest-bard-card.*speakers/);
    expect(mk({ speakers: 'x' })).toThrow(/speakers/);
    expect(mk({ speakers: [{ name: 'Soundbar' }] })).toThrow(/cuest-bard-card.*player/);
    expect(mk({ speakers: ['x'] })).toThrow(/speakers/);
    expect(mk({ speakers: [{ player: 'light.x' }] })).toThrow(/player.*media_player/);
    expect(mk({ speakers: [{ player: SB, wake: 'nope' }] })).toThrow(/wake/);
    expect(mk({ speakers: [{ player: SB, wake: [1] }] })).toThrow(/wake/);
    expect(mk({ entity: 'light.x' })).toThrow(/media_player/);
    expect(mk({ entity: SB, playlists: 'all' })).toThrow(/playlists/);
    expect(mk({ entity: SB, playlists: [{ name: 'A' }] })).toThrow(/media_id/);
    expect(mk({ entity: SB, playlists: [{ media_id: 'x' }] })).toThrow(/name/);
    expect(mk({ entity: SB, status_entity: 'light.x' })).toThrow(/status_entity/);
  });
});

describe('idle stage', () => {
  it('a German Home Assistant: the dozing bard in German, the speaker list labelled in German', async () => {
    try {
      const el = await mount(TAG, CFG, Object.assign(house(), { locale: { language: 'de' } }));
      expect(text(el)).toContain('Barde · Wohnzimmer');
      expect(text(el)).toContain('Der Barde döst');
      expect(text(el)).toContain('Wähle eine Schriftrolle.');
      expect(text(el)).not.toContain('The bard dozes');
      root(el).querySelector<HTMLButtonElement>('button.chip')!.click();
      await done(el);
      expect(root(el).querySelector('.spks')?.getAttribute('aria-label')).toBe('Lautsprecher');
      expect(root(el).querySelector('.spks button')?.getAttribute('aria-label')).toBe('Soundbar, schläft');
      expectClean(el);
    } finally {
      setArcaneLanguage('en');
    }
  });

  it('a sleeping speaker: dozing bard, title, pick a scroll, no bar or controls', async () => {
    const el = await mount(TAG, CFG, house());
    expect(stage(el).classList.contains('p-sleep')).toBe(true);
    expect(text(el)).toContain('Bard · Wohnzimmer');
    expect(text(el)).toContain('The bard dozes');
    expect(text(el)).toContain('Pick a scroll.');
    expect(text(el)).toContain('Soundbar');
    expect(root(el).querySelector('.bar')).toBeNull();
    expect(btn(el, 'Next')).toBeNull();
    expect(vols(el)).toHaveLength(0);
    expect(root(el).querySelector('.bard')!.classList.contains('on')).toBe(false);
    expectClean(el);
  });

  it.each(['idle', 'on', 'unavailable'])('player %s without music is idle', async (state) => {
    const el = await mount(TAG, CFG, house(st(state, { friendly_name: 'Soundbar MA' })));
    expect(stage(el).classList.contains('p-sleep')).toBe(true);
    expect(text(el)).toContain('The bard dozes');
  });

  it('name: config, else the area of the first speaker, else its friendly name', async () => {
    const { name: _n, ...noName } = CFG;
    const a = await mount(TAG, noName, house());
    expect(text(a)).toContain('Bard · Stube');
    const b = await mount(TAG, { speakers: [{ player: TV }, { player: SB }] }, house());
    expect(text(b)).toContain('Bard · Samsung TV');
  });

  it('works without the status sensor', async () => {
    const el = await mount<Card>(TAG, CFG, house());
    expect(el._run()).toBeNull();
    expectClean(el);
  });

  it('a missing player shows the friendly warning, not a throw', async () => {
    const el = await mount(TAG, { speakers: [{ player: 'media_player.nowhere' }] }, house());
    expect(text(el)).toContain('Entity not found: media_player.nowhere');
    expect(root(el).querySelector('.warn')).not.toBeNull();
    expectClean(el);
  });
});

describe('playing stage', () => {
  it('playing: strumming bard, title, artist, playlist, a 12-segment bar and times', async () => {
    const el = await mount(TAG, CFG, house(player()));
    expect(stage(el).classList.contains('p-play')).toBe(true);
    expect(root(el).querySelector('.title')!.textContent!.trim()).toBe('Mr. Brightside');
    expect(text(el)).toContain('The Killers');
    expect(text(el)).toContain('from “Abend”');
    expect(text(el)).not.toContain('The bard dozes');
    expect(segs(el)).toHaveLength(12);
    expect(on(segs(el))).toBe(4); // round(12 * 65 / 222)
    expect(times(el)).toEqual(['1:05', '3:42']);
    expect(root(el).querySelector('.bard')!.classList.contains('on')).toBe(true);
    expectClean(el);
  });

  it('the cover goes into the painting; no cover leaves the frame empty', async () => {
    const el = await mount(TAG, CFG, house(player()));
    expect(stage(el).querySelector('image')!.getAttribute('href')).toBe(COVER);
    const bare = await mount(TAG, CFG, house(player({ entity_picture: undefined })));
    expect(stage(bare).querySelector('image')).toBeNull();
  });

  it('the bar and times follow the live position every second, only while playing', async () => {
    const el = await mount(TAG, CFG, house(player()));
    vi.advanceTimersByTime(10_000);
    await done(el);
    expect(times(el)).toEqual(['1:15', '3:42']);
    expect(vi.getTimerCount()).toBe(1);
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('paused: awake bard, no tick, the position does not drift, a Play button', async () => {
    const el = await mount(TAG, CFG, house(player({}, 'paused')));
    expect(stage(el).classList.contains('p-wake')).toBe(true);
    expect(times(el)).toEqual(['1:00', '3:42']);
    expect(vi.getTimerCount()).toBe(0);
    expect(btn(el, 'Play')!.querySelector('svg.i-play')).not.toBeNull();
    expect(btn(el, 'Pause')).toBeNull();
    expect(text(el)).toContain('Mr. Brightside');
  });

  it('stops ticking when the music stops', async () => {
    const h = house(player());
    const el = await mount<Card>(TAG, CFG, h);
    expect(vi.getTimerCount()).toBe(1);
    h.states[SB] = player({}, 'paused');
    el.hass = { ...h };
    await done(el);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([[0], [undefined], [-5], ['garbage']])('duration %s: no bar, no NaN', async (dur) => {
    const el = await mount(TAG, CFG, house(player({ media_duration: dur })));
    expect(root(el).querySelector('.bar')).toBeNull();
    expect(root(el).querySelector('.times')).toBeNull();
    expect(text(el)).not.toMatch(/NaN/);
    expectClean(el);
  });

  it('position edge cases: clamped to the duration, 0 without a position, no drift without a stamp', async () => {
    const over = await mount(TAG, CFG, house(player({ media_position: 400 })));
    expect(on(segs(over))).toBe(12);
    expect(times(over)).toEqual(['3:42', '3:42']);
    const none = await mount(TAG, CFG, house(player({ media_position: undefined, media_position_updated_at: undefined })));
    expect(on(segs(none))).toBe(0);
    expect(times(none)).toEqual(['0:00', '3:42']);
    const noStamp = await mount(TAG, CFG, house(player({ media_position_updated_at: 'garbage' })));
    expect(times(noStamp)).toEqual(['1:00', '3:42']);
    for (const e of [over, none, noStamp]) expectClean(e);
  });

  it('without a playlist attribute the run of this speaker names it; a run elsewhere does not', async () => {
    const mine = await mount(TAG, CFG, house(player({ media_playlist: undefined }), sensor('playing')));
    expect(text(mine)).toContain('from “Bangers Only”');
    const other = await mount(TAG, CFG, house(player({ media_playlist: undefined }), sensor('playing', { player: TV })));
    expect(text(other)).not.toContain('from');
    expectClean(other);
  });

  it('no title falls back to the bard title; no artist is left out', async () => {
    const el = await mount(TAG, CFG, house(player({ media_title: undefined, media_artist: undefined })));
    expect(root(el).querySelector('.title')!.textContent!.trim()).toBe('Bard · Wohnzimmer');
    expect(root(el).querySelector('.sub')).toBeNull();
    expectClean(el);
  });

  it('re-renders when the player reports something new', async () => {
    const h = house(player());
    const el = await mount<Card>(TAG, CFG, h);
    h.states[SB] = player({ media_title: 'Jazz' });
    el.hass = { ...h };
    await done(el);
    expect(text(el)).toContain('Jazz');
  });
});

describe('waking stage', () => {
  it('a run waiting on this speaker: awake bard, waking text, three steps, a blinking bar', async () => {
    const el = await mount(TAG, CFG, house(asleep(), sensor('waiting')));
    expect(stage(el).classList.contains('p-wake')).toBe(true);
    expect(text(el)).toContain('Waking Soundbar…');
    expect(steps(el)).toEqual(['✓ switched on', '◆ waiting for Music Assistant', '◇ starting Bangers Only']);
    expect(root(el).querySelector('.bar')!.classList.contains('blink')).toBe(true);
    expect(on(segs(el))).toBe(8);
    expect(root(el).querySelector('.times')).toBeNull();
    expect(btn(el, 'Next')).toBeNull();
    expect(text(el)).not.toContain('The bard dozes');
    expect(root(el).querySelector('.bard')!.classList.contains('on')).toBe(true);
    expectClean(el);
  });

  it.each([
    ['waking', ['◆', '◇', '◇'], 4],
    ['starting', ['✓', '✓', '◆'], 12],
  ])('%s marks the steps and fills the bar by step', async (state, marks, filled) => {
    const el = await mount(TAG, CFG, house(asleep(), sensor(state)));
    expect(steps(el).map((s) => s[0])).toEqual(marks);
    expect(on(segs(el))).toBe(filled);
  });

  it('the same run for another player leaves this card idle', async () => {
    const el = await mount<Card>(TAG, CFG, house(asleep(), sensor('waiting', { player: TV })));
    expect(stage(el).classList.contains('p-sleep')).toBe(true);
    expect(text(el)).toContain('The bard dozes');
    expect(text(el)).not.toContain('Waking');
    expect(root(el).querySelector('.steps')).toBeNull();
    expect(el._run()).toBeNull();
  });

  it('the run wins over what the player still shows', async () => {
    const el = await mount(TAG, CFG, house(player(), sensor('starting')));
    expect(stage(el).classList.contains('p-wake')).toBe(true);
    expect(text(el)).toContain('Waking Soundbar…');
  });

  it('a run without a name starts its media id', async () => {
    const el = await mount(TAG, CFG, house(asleep(), sensor('starting', { media_name: null })));
    expect(steps(el)[2]).toBe('◆ starting library://playlist/7');
    expectClean(el);
  });

  it('a failed run for this speaker shows the failed pose', async () => {
    const el = await mount(TAG, CFG, house(asleep(), sensor('failed', { error: 'timeout' })));
    expect(stage(el).classList.contains('p-failed')).toBe(true);
    expect(text(el)).not.toContain('Waking');
  });

  it('a stale failed run does not hide music started another way', async () => {
    const play = await mount(TAG, CFG, house(player(), sensor('failed', { error: 'timeout' })));
    expect(stage(play).classList.contains('p-play')).toBe(true);
    expect(text(play)).toContain('Mr. Brightside');
    expect(segs(play)).toHaveLength(12);
    expect(btn(play, 'Pause')).not.toBeNull();
    expect(vols(play)).toHaveLength(10);
    const paused = await mount(TAG, CFG, house(player({}, 'paused'), sensor('failed', { error: 'play_failed' })));
    expect(stage(paused).classList.contains('p-wake')).toBe(true);
    expect(btn(paused, 'Play')).not.toBeNull();
    const off = await mount(TAG, CFG, house(asleep(), sensor('failed', { error: 'timeout' })));
    expect(stage(off).classList.contains('p-failed')).toBe(true);
    expect(btn(off, 'Next')).toBeNull();
  });

  it('_run() gives the sensor data for the selected speaker only', async () => {
    const h = house(asleep(), sensor('waiting'));
    const el = await mount<Card>(TAG, CFG, h);
    expect(el._run()).toEqual({
      state: 'waiting',
      player: SB,
      media_id: 'library://playlist/7',
      media_type: 'playlist',
      media_name: 'Bangers Only',
      woke: true,
      step_started: '2026-12-10T11:59:58Z',
      error: null,
      timeout: 40,
    });
    el._speaker = 1;
    expect(el._run()).toBeNull();
  });

  it('a speaker that was already awake only shows the start step', async () => {
    const el = await mount(TAG, CFG, house(st('idle', { friendly_name: 'Soundbar MA' }), sensor('starting', { woke: false })));
    expect(stage(el).classList.contains('p-wake')).toBe(true);
    expect(text(el)).toContain('Starting Soundbar…');
    expect(text(el)).not.toContain('Waking');
    expect(steps(el)).toEqual(['◆ starting Bangers Only']);
    expect(on(segs(el))).toBe(12);
    expectClean(el);
  });

  it('a woken speaker keeps the three steps while starting', async () => {
    const el = await mount(TAG, CFG, house(asleep(), sensor('starting', { woke: true })));
    expect(text(el)).toContain('Waking Soundbar…');
    expect(steps(el)).toEqual(['✓ switched on', '✓ waiting for Music Assistant', '◆ starting Bangers Only']);
  });

  it('a sensor without woke keeps the three steps', async () => {
    const el = await mount(TAG, CFG, house(asleep(), sensor('starting', { woke: undefined })));
    expect(steps(el)).toHaveLength(3);
  });

  it('just after the run reports playing, an idle player keeps the start step for up to 10 s', async () => {
    const h = house(st('idle', { friendly_name: 'Soundbar MA' }), sensor('playing', { step_started: '2026-12-10T11:59:59Z' }));
    const el = await mount(TAG, CFG, h);
    expect(stage(el).classList.contains('p-wake')).toBe(true);
    expect(text(el)).toContain('Waking Soundbar…');
    expect(text(el)).not.toContain('The bard dozes');
    expect(steps(el)).toEqual(['✓ switched on', '✓ waiting for Music Assistant', '◆ starting Bangers Only']);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(9000);
    await done(el);
    expect(text(el)).toContain('The bard dozes');
    expect(root(el).querySelector('.steps')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the start step hold ends as soon as the music plays, and leaving the page clears its timer', async () => {
    const h = house(st('idle', { friendly_name: 'Soundbar MA' }), sensor('playing', { woke: false }));
    const el = await mount<Card>(TAG, CFG, h);
    expect(text(el)).toContain('Starting Soundbar…');
    h.states[SB] = player();
    el.hass = { ...h };
    await done(el);
    expect(stage(el).classList.contains('p-play')).toBe(true);
    expect(text(el)).toContain('Mr. Brightside');
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('an old playing run does not hold the start step', async () => {
    const el = await mount(TAG, CFG, house(st('idle', { friendly_name: 'Soundbar MA' }), sensor('playing', { step_started: '2026-12-10T11:59:40Z' })));
    expect(text(el)).toContain('The bard dozes');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('follows the selected speaker', async () => {
    const h = house(asleep(), sensor('waiting', { player: TV }));
    const el = await mount<Card>(TAG, CFG, h);
    el._speaker = 1;
    el.requestUpdate();
    await done(el);
    expect(text(el)).toContain('Waking Samsung TV…');
  });
});

describe('controls', () => {
  it('transport buttons call the media_player services on the selected speaker', async () => {
    const h = house(player());
    const el = await mount(TAG, CFG, h);
    btn(el, 'Next')!.click();
    expect(h.callService).toHaveBeenLastCalledWith('media_player', 'media_next_track', { entity_id: SB });
    btn(el, 'Previous')!.click();
    expect(h.callService).toHaveBeenLastCalledWith('media_player', 'media_previous_track', { entity_id: SB });
    btn(el, 'Pause')!.click();
    expect(h.callService).toHaveBeenLastCalledWith('media_player', 'media_play_pause', { entity_id: SB });
    expect(btn(el, 'Pause')!.querySelector('svg.i-pause')).not.toBeNull();
  });

  it('a busy control ignores a second tap; a failure says so kindly and clears on the next tap', async () => {
    const d = deferred();
    const h = house(player());
    h.callService.mockImplementationOnce(() => d.promise);
    const el = await mount(TAG, CFG, h);
    btn(el, 'Next')!.focus();
    btn(el, 'Next')!.click();
    btn(el, 'Next')!.click();
    expect(h.callService).toHaveBeenCalledTimes(1);
    await done(el);
    expect(btn(el, 'Next')!.getAttribute('aria-disabled')).toBe('true');
    expect(root(el).activeElement).toBe(btn(el, 'Next'));
    d.reject(new Error('boom'));
    await flush();
    await done(el);
    expect(btn(el, 'Next')!.hasAttribute('aria-disabled')).toBe(false);
    expect(root(el).querySelector('[role="status"]')!.textContent).toContain('could not do that right now');
    btn(el, 'Next')!.click();
    await flush();
    await done(el);
    expect(text(el)).not.toContain('could not do that');
  });

  it('volume: ten buttons, filled by the level, tap 7 sends 0.7', async () => {
    const h = house(player());
    const el = await mount(TAG, CFG, h);
    expect(vols(el)).toHaveLength(10);
    expect(on(vols(el))).toBe(6);
    expect(vols(el)[6].getAttribute('aria-label')).toBe('Volume 7 of 10');
    expect(root(el).querySelector('.vol')!.getAttribute('aria-label')).toBe('Volume');
    setVol(el, 7);
    expect(h.callService).toHaveBeenLastCalledWith('media_player', 'volume_set', { entity_id: SB, volume_level: 0.7 });
    await done(el);
    expect(on(vols(el))).toBe(7);
    await flush();
    setVol(el, 1);
    expect(h.callService).toHaveBeenLastCalledWith('media_player', 'volume_set', { entity_id: SB, volume_level: 0.1 });
    await flush();
    setVol(el, 10);
    expect(h.callService).toHaveBeenLastCalledWith('media_player', 'volume_set', { entity_id: SB, volume_level: 1 });
  });

  it('volume without a level shows nothing filled and stays clean', async () => {
    const el = await mount(TAG, CFG, house(player({ volume_level: undefined })));
    expect(on(vols(el))).toBe(0);
    expectClean(el);
  });

  it('volume: while a call is in flight only the final value is sent next', async () => {
    const d = deferred();
    const h = house(player());
    h.callService.mockImplementationOnce(() => d.promise);
    const el = await mount(TAG, CFG, h);
    setVol(el, 4);
    setVol(el, 6);
    setVol(el, 2);
    expect(h.callService).toHaveBeenCalledTimes(1);
    d.resolve();
    await flush();
    expect(h.callService).toHaveBeenCalledTimes(2);
    expect(h.callService).toHaveBeenLastCalledWith('media_player', 'volume_set', { entity_id: SB, volume_level: 0.2 });
  });

  it('volume: a queued value equal to the one in flight is not sent twice', async () => {
    const d = deferred();
    const h = house(player());
    h.callService.mockImplementationOnce(() => d.promise);
    const el = await mount(TAG, CFG, h);
    setVol(el, 4);
    setVol(el, 6);
    setVol(el, 4);
    d.resolve();
    await flush();
    expect(h.callService).toHaveBeenCalledTimes(1);
  });

  it('volume rejection shows kind copy and the segments go back to the real level', async () => {
    const h = house(player({ volume_level: 0.5 }));
    h.callService.mockRejectedValueOnce(new Error('x'));
    const el = await mount(TAG, CFG, h);
    setVol(el, 1);
    await done(el);
    await flush();
    await done(el);
    expect(on(vols(el))).toBe(5);
    expect(text(el)).toContain('could not do that right now');
  });

  it('without a hass echo the segments go back to the real level after a while', async () => {
    const h = house(player({ volume_level: 0.5 }));
    const el = await mount(TAG, CFG, h);
    setVol(el, 9);
    await flush();
    await done(el);
    expect(on(vols(el))).toBe(9);
    vi.advanceTimersByTime(3000);
    await done(el);
    expect(on(vols(el))).toBe(5);
  });

  it('sends a queued volume when the card leaves the page and leaves no timer', async () => {
    const d = deferred();
    const h = house(player());
    h.callService.mockImplementationOnce(() => d.promise);
    const el = await mount(TAG, CFG, h);
    setVol(el, 4);
    setVol(el, 7);
    el.remove();
    expect(h.callService).toHaveBeenCalledTimes(2);
    expect(h.callService).toHaveBeenLastCalledWith('media_player', 'volume_set', { entity_id: SB, volume_level: 0.7 });
    d.resolve();
    await flush();
    expect(h.callService).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('labels and touch targets', async () => {
    const el = await mount(TAG, CFG, house(player()));
    expect(C.bardPrev).toBe('Previous');
    for (const b of Array.from(root(el).querySelectorAll('button'))) {
      expect(b.textContent!.trim() !== '' || b.getAttribute('aria-label')).toBeTruthy();
    }
    expect(root(el).querySelectorAll('svg:not([aria-hidden="true"])').length).toBe(0);
    expect(css()).toMatch(/\.btn\{[^}]*width:44px[^}]*height:44px/);
    expect(css()).toMatch(/\.btn\.big\{[^}]*width:52px[^}]*height:52px/);
    expect(css()).toMatch(/\.vol button\{[^}]*min-height:44px/);
  });
});

describe('_callPlay', () => {
  it('calls cuest.bard_play with the player, its wake entities and the extra data', async () => {
    const h = house();
    const el = await mount<Card>(TAG, CFG, h);
    await el._callPlay({ player: TV, wake: [TV_WAKE] }, { media_id: 'x', media_name: 'Abend' });
    expect(h.callService).toHaveBeenLastCalledWith('cuest', 'bard_play', { player: TV, wake: [TV_WAKE], media_id: 'x', media_name: 'Abend' });
    await el._callPlay({ player: SB }, { media_id: 'y' });
    expect(h.callService).toHaveBeenLastCalledWith('cuest', 'bard_play', { player: SB, media_id: 'y' });
  });

  it('a failed call shows the kind note', async () => {
    const h = house();
    h.callService.mockRejectedValueOnce(new Error('x'));
    const el = await mount<Card>(TAG, CFG, h);
    await el._callPlay({ player: SB }, { media_id: 'y' });
    await done(el);
    expect(root(el).querySelector('[role="status"]')!.textContent).toContain(C.bardFailed);
  });
});

describe('look', () => {
  it('the scene keeps its 64:30 aspect at full width and stops moving under reduced motion', () => {
    expect(css()).toMatch(/\.scene\{[^}]*aspect-ratio:64\/30/);
    expect(css()).toMatch(/prefers-reduced-motion: reduce\)\{\.stage \*\{animation:none!important\}\}/);
    expect(css()).toMatch(/\.bar\.blink i\.on\{[^}]*animation/);
    expect(css()).toMatch(/prefers-reduced-motion: reduce\)\{[^}]*\.bar\.blink i\.on\{animation:none\}/);
  });

  it('copy is English and complete', () => {
    expect(C.bardDozing).toBe('The bard dozes');
    expect(C.bardPick).toBe('Pick a scroll.');
    expect(C.bardFrom).toBe('from “{playlist}”');
    expect(C.bardWaking).toBe('Waking {speaker}…');
    expect(C.bardVolumeSet).toBe('Volume {n} of 10');
  });

  it('grid options and stub', () => {
    const el = document.createElement(TAG) as Card;
    el.setConfig(CFG);
    expect(el.getGridOptions()).toEqual({ columns: 12, rows: 'auto' });
    const h = fakeHass({ states: { 'light.a': st('on'), 'media_player.tv': st('off') } });
    expect(CuestBardCard.getStubConfig(h)).toEqual({ entity: 'media_player.tv' });
    expect(CuestBardCard.getStubConfig()).toEqual({ entity: 'media_player.living_room' });
  });
});

const FAVS = [
  { name: '80s', media_id: 'library://playlist/1' },
  { name: 'Abend', media_id: 'library://playlist/2' },
  { name: 'Bangers Only', media_id: 'library://playlist/7' },
];
const scrolls = (el: HTMLElement) => Array.from(root(el).querySelectorAll<HTMLButtonElement>('.shelf .scroll'));
const names = (el: HTMLElement) => scrolls(el).map((s) => s.textContent!.trim());
const scroll = (el: HTMLElement, name: string) => scrolls(el).find((s) => s.textContent!.trim() === name)!;
const chip = (el: HTMLElement) => root(el).querySelector<HTMLButtonElement>('button.chip')!;
const picks = (el: HTMLElement) => Array.from(root(el).querySelectorAll<HTMLButtonElement>('.spks button'));
const card = (el: HTMLElement) => root(el).querySelector('.bard')!;
/** A failed-run action button by its visible words. */
const act = (el: HTMLElement, words: string) =>
  Array.from(root(el).querySelectorAll<HTMLButtonElement>('.act button')).find((b) => b.textContent!.trim() === words) ?? null;
const STORE = `cuest-bard-speaker:${SB}`;

describe('scroll shelf', () => {
  it('favourites from the sensor become sealed scrolls in order; a tap plays one on the selected speaker', async () => {
    const h = house(asleep(), sensor('idle', { playlists: FAVS }));
    const el = await mount(TAG, CFG, h);
    expect(names(el)).toEqual(['80s', 'Abend', 'Bangers Only']);
    for (const s of scrolls(el)) {
      expect(s.tagName).toBe('BUTTON');
      expect(s.querySelector('.seal')).not.toBeNull();
    }
    scroll(el, 'Abend').click();
    expect(h.callService).toHaveBeenLastCalledWith('cuest', 'bard_play', {
      player: SB,
      media_id: 'library://playlist/2',
      media_type: 'playlist',
      media_name: 'Abend',
    });
    expectClean(el);
  });

  it('passes the wake entities of the selected speaker', async () => {
    const h = house(asleep(), sensor('idle', { playlists: FAVS }));
    const el = await mount<Card>(TAG, CFG, h);
    el._speaker = 1;
    el.requestUpdate();
    await done(el);
    scroll(el, '80s').click();
    expect(h.callService).toHaveBeenLastCalledWith('cuest', 'bard_play', {
      player: TV,
      wake: [TV_WAKE],
      media_id: 'library://playlist/1',
      media_type: 'playlist',
      media_name: '80s',
    });
  });

  it('a hand-made playlist list wins over the favourites', async () => {
    const el = await mount(TAG, { ...CFG, playlists: [{ name: 'Jazz', media_id: 'jazz' }] }, house(asleep(), sensor('idle', { playlists: FAVS })));
    expect(names(el)).toEqual(['Jazz']);
  });

  it('skips malformed favourites', async () => {
    const bad = [null, 'x', { name: 'No id' }, { media_id: 'no-name' }, { name: ' ', media_id: 'blank' }, FAVS[0]];
    const el = await mount(TAG, CFG, house(asleep(), sensor('idle', { playlists: bad })));
    expect(names(el)).toEqual(['80s']);
    expectClean(el);
  });

  it('the playing scroll is outlined: by the player\'s playlist name', async () => {
    const el = await mount(TAG, CFG, house(player(), sensor('idle', { playlists: FAVS, player: TV })));
    expect(scrolls(el).map((s) => s.classList.contains('on'))).toEqual([false, true, false]);
  });

  it('the playing scroll is outlined: by the media id of this speaker\'s live run', async () => {
    const waking = await mount(TAG, CFG, house(asleep(), sensor('waiting', { playlists: FAVS })));
    expect(scrolls(waking).map((s) => s.classList.contains('on'))).toEqual([false, false, true]);
    const playing = await mount(TAG, CFG, house(player({ media_playlist: undefined }), sensor('playing', { playlists: FAVS })));
    expect(scroll(playing, 'Bangers Only').classList.contains('on')).toBe(true);
    const failed = await mount(TAG, CFG, house(player(), sensor('failed', { playlists: FAVS, error: 'timeout' })));
    expect(scrolls(failed).map((s) => s.classList.contains('on'))).toEqual([false, true, false]);
    const other = await mount(TAG, CFG, house(asleep(), sensor('waiting', { playlists: FAVS, player: TV })));
    expect(scrolls(other).some((s) => s.classList.contains('on'))).toBe(false);
  });

  it('no playlists and no sources: one parchment note; a missing sensor too, without a crash', async () => {
    const empty = await mount(TAG, CFG, house(asleep(), sensor('idle', { playlists: [] })));
    expect(scrolls(empty)).toHaveLength(0);
    expect(root(empty).querySelector('.parch')!.textContent!.trim()).toBe('Mark playlists as favourites in Music Assistant');
    const none = await mount(TAG, CFG, house(asleep()));
    expect(text(none)).toContain('Mark playlists as favourites in Music Assistant');
    expectClean(none);
    const listless = await mount(TAG, CFG, house(asleep(), sensor('idle', { playlists: 'garbage' })));
    expect(text(listless)).toContain('Mark playlists as favourites in Music Assistant');
  });

  it('old sources come after the playlists, without a seal, and call their own service', async () => {
    const h = house(asleep(), sensor('idle', { playlists: FAVS.slice(0, 1) }));
    const el = await mount(TAG, { ...CFG, sources: [{ name: 'Radio', service: 'script.turn_on', data: { entity_id: 'script.radio' } }] }, h);
    expect(names(el)).toEqual(['80s', 'Radio']);
    const radio = scroll(el, 'Radio');
    expect(radio.classList.contains('src')).toBe(true);
    expect(radio.querySelector('.seal')).toBeNull();
    radio.click();
    expect(h.callService).toHaveBeenLastCalledWith('script', 'turn_on', { entity_id: 'script.radio' });
    const only = await mount(TAG, { entity: SB, sources: [{ name: 'Radio', service: 'script.radio' }] }, house());
    expect(names(only)).toEqual(['Radio']);
    expect(root(only).querySelector('.parch')).toBeNull();
  });

  it('a double tap on a scroll sends one call and marks the scroll busy until it returns', async () => {
    const d = deferred();
    const h = house(asleep(), sensor('idle', { playlists: FAVS }));
    h.callService.mockImplementationOnce(() => d.promise);
    const el = await mount(TAG, CFG, h);
    scroll(el, 'Abend').click();
    scroll(el, 'Abend').click();
    expect(h.callService).toHaveBeenCalledTimes(1);
    await done(el);
    expect(scroll(el, 'Abend').getAttribute('aria-disabled')).toBe('true');
    expect(scroll(el, '80s').hasAttribute('aria-disabled')).toBe(false);
    d.resolve();
    await flush();
    await done(el);
    expect(scroll(el, 'Abend').hasAttribute('aria-disabled')).toBe(false);
    scroll(el, 'Abend').click();
    expect(h.callService).toHaveBeenCalledTimes(2);
  });

  it('a failed play says so kindly in a status line', async () => {
    const h = house(asleep(), sensor('idle', { playlists: FAVS }));
    h.callService.mockRejectedValueOnce(new Error('nope'));
    const el = await mount(TAG, CFG, h);
    scroll(el, '80s').click();
    await flush();
    await done(el);
    expect(root(el).querySelector('[role="status"]')!.textContent).toContain(C.bardFailed);
  });

  it('scrolls are big enough to tap and the shelf scrolls sideways', () => {
    expect(css()).toMatch(/\.shelf\{[^}]*overflow-x:auto/);
    expect(css()).toMatch(/\.scroll\{[^}]*min-height:(4[4-9]|[5-9]\d)px/);
    expect(css()).toMatch(/\.scroll\{[^}]*width:(4[4-9]|[5-9]\d|1\d\d)px/);
    expect(css()).toMatch(/\.scroll\.on\{[^}]*outline/);
  });
});

describe('speaker chip', () => {
  it('shows the selected speaker with an awake dot and opens the list of speakers', async () => {
    const el = await mount(TAG, CFG, house(player()));
    expect(chip(el).textContent).toContain('Soundbar');
    expect(chip(el).querySelector('i')!.classList.contains('awake')).toBe(true);
    expect(chip(el).getAttribute('aria-expanded')).toBe('false');
    expect(picks(el)).toHaveLength(0);
    chip(el).click();
    await done(el);
    expect(chip(el).getAttribute('aria-expanded')).toBe('true');
    expect(picks(el).map((b) => b.getAttribute('aria-label'))).toEqual(['Soundbar, awake', 'Samsung TV, asleep']);
    expect(picks(el).map((b) => b.textContent!.trim())).toEqual(['Soundbar', 'Samsung TV']);
    expect(root(el).querySelector('.spks')!.getAttribute('aria-label')).toBe('Speakers');
    chip(el).click();
    await done(el);
    expect(picks(el)).toHaveLength(0);
    expectClean(el);
  });

  it('an asleep speaker has a grey dot', async () => {
    const el = await mount(TAG, CFG, house());
    expect(chip(el).querySelector('i')!.classList.contains('awake')).toBe(false);
  });

  it('picking another speaker while music plays moves the queue there', async () => {
    const h = house(player());
    const el = await mount<Card>(TAG, CFG, h);
    chip(el).click();
    await done(el);
    picks(el)[1].click();
    expect(h.callService).toHaveBeenLastCalledWith('cuest', 'bard_play', { player: TV, wake: [TV_WAKE], transfer_from: SB, media_name: 'Abend' });
    expect(el._speaker).toBe(1);
    await done(el);
    expect(picks(el)).toHaveLength(0);
    expect(localStorage.getItem(STORE)).toBe(TV);
  });

  it('picking while idle only selects and remembers the speaker', async () => {
    const h = house();
    const el = await mount<Card>(TAG, CFG, h);
    chip(el).click();
    await done(el);
    picks(el)[1].click();
    await done(el);
    expect(h.callService).not.toHaveBeenCalled();
    expect(el._speaker).toBe(1);
    expect(chip(el).textContent).toContain('Samsung TV');
    expect(localStorage.getItem(STORE)).toBe(TV);
  });

  it('picking the speaker already selected only closes the list', async () => {
    const h = house(player());
    const el = await mount<Card>(TAG, CFG, h);
    chip(el).click();
    await done(el);
    picks(el)[0].click();
    await done(el);
    expect(h.callService).not.toHaveBeenCalled();
    expect(picks(el)).toHaveLength(0);
  });

  it('restores the remembered speaker when it is still configured', async () => {
    localStorage.setItem(STORE, TV);
    const el = await mount<Card>(TAG, CFG, house());
    expect(el._speaker).toBe(1);
    expect(chip(el).textContent).toContain('Samsung TV');
    localStorage.setItem(STORE, 'media_player.gone');
    const gone = await mount<Card>(TAG, CFG, house());
    expect(gone._speaker).toBe(0);
  });

  it('works when localStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const el = await mount<Card>(TAG, CFG, house());
    expect(el._speaker).toBe(0);
    chip(el).click();
    await done(el);
    picks(el)[1].click();
    await done(el);
    expect(el._speaker).toBe(1);
    expect(chip(el).textContent).toContain('Samsung TV');
  });

  it('a double tap on a speaker while playing sends one transfer', async () => {
    const d = deferred();
    const h = house(player());
    h.callService.mockImplementationOnce(() => d.promise);
    const el = await mount<Card>(TAG, { ...CFG, speakers: [...SPEAKERS, { player: 'media_player.lg', name: 'LG TV' }] }, h);
    chip(el).click();
    await done(el);
    const tv = picks(el)[1];
    tv.click();
    tv.click();
    expect(h.callService).toHaveBeenCalledTimes(1);
    d.resolve();
  });
});

describe('failed run', () => {
  it('timeout: coral card, sleeping bard, the real timeout, Try again and Play on the next speaker', async () => {
    const h = house(asleep(), sensor('failed', { error: 'timeout', timeout: 25 }));
    const el = await mount<Card>(TAG, CFG, h);
    expect(card(el).classList.contains('failed')).toBe(true);
    expect(stage(el).classList.contains('p-failed')).toBe(true);
    expect(text(el)).toContain('Soundbar sleeps deeply');
    expect(text(el)).toContain('Not reachable after 25 seconds. Network standby on?');
    expect(text(el)).not.toContain('The bard dozes');
    act(el, 'Try again')!.click();
    expect(h.callService).toHaveBeenLastCalledWith('cuest', 'bard_play', {
      player: SB,
      media_id: 'library://playlist/7',
      media_type: 'playlist',
      media_name: 'Bangers Only',
    });
    await flush();
    act(el, 'Play on Samsung TV')!.click();
    expect(h.callService).toHaveBeenLastCalledWith('cuest', 'bard_play', {
      player: TV,
      wake: [TV_WAKE],
      media_id: 'library://playlist/7',
      media_type: 'playlist',
      media_name: 'Bangers Only',
    });
    expect(el._speaker).toBe(1);
    expectClean(el);
  });

  it('Try again and Play on repeat the run\'s media type, and leave it out when the sensor has none', async () => {
    const h = house(asleep(), sensor('failed', { error: 'play_failed', media_type: 'album' }));
    const el = await mount(TAG, CFG, h);
    act(el, 'Try again')!.click();
    expect(h.callService).toHaveBeenLastCalledWith('cuest', 'bard_play', {
      player: SB,
      media_id: 'library://playlist/7',
      media_type: 'album',
      media_name: 'Bangers Only',
    });
    const h2 = house(asleep(), sensor('failed', { error: 'play_failed', media_type: undefined }));
    const bare = await mount(TAG, CFG, h2);
    act(bare, 'Play on Samsung TV')!.click();
    expect(h2.callService).toHaveBeenLastCalledWith('cuest', 'bard_play', {
      player: TV,
      wake: [TV_WAKE],
      media_id: 'library://playlist/7',
      media_name: 'Bangers Only',
    });
  });

  it('play_failed has its own words', async () => {
    const el = await mount(TAG, CFG, house(asleep(), sensor('failed', { error: 'play_failed' })));
    expect(text(el)).toContain('Soundbar would not start the music');
    expect(text(el)).not.toContain('seconds');
    expect(act(el, 'Try again')).not.toBeNull();
  });

  it('a failed run for another speaker is not shown', async () => {
    const el = await mount(TAG, CFG, house(asleep(), sensor('failed', { error: 'timeout', player: TV })));
    expect(card(el).classList.contains('failed')).toBe(false);
    expect(act(el, 'Try again')).toBeNull();
    expect(text(el)).toContain('The bard dozes');
  });

  it('one speaker: no Play on; the last speaker offers the first', async () => {
    const one = await mount(TAG, { speakers: [SPEAKERS[0]] }, house(asleep(), sensor('failed', { error: 'timeout' })));
    expect(act(one, 'Try again')).not.toBeNull();
    expect(root(one).querySelector('.act')!.textContent).not.toContain('Play on');
    const h = house(asleep(), sensor('failed', { error: 'timeout', player: TV }));
    const last = await mount<Card>(TAG, CFG, h);
    last._speaker = 1;
    last.requestUpdate();
    await done(last);
    expect(act(last, 'Play on Soundbar')).not.toBeNull();
  });

  it('a failed move (no media id) offers no replay', async () => {
    const el = await mount(TAG, CFG, house(asleep(), sensor('failed', { error: 'timeout', media_id: null })));
    expect(text(el)).toContain('Soundbar sleeps deeply');
    expect(act(el, 'Try again')).toBeNull();
    expect(act(el, 'Play on Samsung TV')).toBeNull();
  });

  it('music on the player wins and does not borrow the failed run\'s playlist name', async () => {
    const el = await mount(TAG, CFG, house(player({ media_playlist: undefined }), sensor('failed', { error: 'timeout' })));
    expect(card(el).classList.contains('failed')).toBe(false);
    expect(text(el)).not.toContain('from “Bangers Only”');
    const own = await mount(TAG, CFG, house(player(), sensor('failed', { error: 'timeout' })));
    expect(text(own)).toContain('from “Abend”');
  });
});

describe('fanfare banner', () => {
  const fanfare = (ago: number, over: Record<string, unknown> = {}) =>
    sensor('idle', { fanfare_at: new Date(NOW.getTime() - ago).toISOString(), fanfare_title: 'Wäsche', fanfare_xp: 15, ...over });

  it('within 8 s of the fanfare: banner, glowing card and the fanfare pose; gone after 8 s', async () => {
    const el = await mount(TAG, CFG, house(player(), fanfare(2000)));
    const banner = root(el).querySelector('.banner')!;
    expect(banner.textContent).toContain('Quest done · Wäsche');
    expect(banner.textContent).toContain('+15 XP');
    expect(card(el).classList.contains('glow')).toBe(true);
    expect(stage(el).classList.contains('p-fanfare')).toBe(true);
    expect(card(el).firstElementChild).toBe(banner);
    expectClean(el);
    vi.advanceTimersByTime(8000);
    await done(el);
    expect(root(el).querySelector('.banner')).toBeNull();
    expect(card(el).classList.contains('glow')).toBe(false);
    expect(stage(el).classList.contains('p-play')).toBe(true);
  });

  it('shows for any speaker\'s run, and a sleeping bard keeps sleeping', async () => {
    const el = await mount(TAG, CFG, house(asleep(), fanfare(0, { player: TV })));
    expect(text(el)).toContain('Quest done · Wäsche');
    expect(stage(el).classList.contains('p-sleep')).toBe(true);
  });

  it('an old fanfare shows nothing and sets no timer', async () => {
    const el = await mount(TAG, CFG, house(asleep(), fanfare(9000)));
    expect(root(el).querySelector('.banner')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    const none = await mount(TAG, CFG, house(asleep(), sensor('idle', { fanfare_at: 'garbage' })));
    expect(root(none).querySelector('.banner')).toBeNull();
  });

  it('without XP the banner has no XP badge', async () => {
    const el = await mount(TAG, CFG, house(asleep(), fanfare(0, { fanfare_xp: null })));
    expect(text(el)).toContain('Quest done · Wäsche');
    expect(text(el)).not.toContain('XP');
    expectClean(el);
  });

  it('a new fanfare re-arms the timer; leaving the page clears it', async () => {
    const h = house(asleep(), fanfare(6000));
    const el = await mount<Card>(TAG, CFG, h);
    vi.advanceTimersByTime(1000);
    h.states[BARD] = fanfare(0, { fanfare_title: 'Müll' });
    vi.setSystemTime(NOW);
    el.hass = { ...h };
    await done(el);
    expect(text(el)).toContain('Quest done · Müll');
    vi.advanceTimersByTime(7000);
    await done(el);
    expect(text(el)).toContain('Quest done · Müll');
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the glow stops under reduced motion', () => {
    expect(css()).toMatch(/\.bard\.glow\{[^}]*animation/);
    expect(css()).toMatch(/prefers-reduced-motion: reduce\)\{[^@]*\.bard\.glow\{animation:none/);
  });
});

describe('title, cover, volume and play guard', () => {
  it('tapping the title block opens more-info for the selected player', async () => {
    const el = await mount<Card>(TAG, CFG, house(player()));
    const seen: string[] = [];
    el.addEventListener('hass-more-info', (e) => seen.push((e as CustomEvent).detail.entityId));
    root(el).querySelector<HTMLButtonElement>('button.info')!.click();
    el._speaker = 1;
    el.requestUpdate();
    await done(el);
    root(el).querySelector<HTMLButtonElement>('button.info')!.click();
    expect(seen).toEqual([SB, TV]);
    expect(css()).toMatch(/\.info\{[^}]*min-height:44px/);
  });

  it('the painting shows the cover only while playing or paused', async () => {
    const idle = await mount(TAG, CFG, house(st('idle', { friendly_name: 'Soundbar MA', entity_picture: COVER })));
    expect(stage(idle).querySelector('image')).toBeNull();
    const paused = await mount(TAG, CFG, house(player({}, 'paused')));
    expect(stage(paused).querySelector('image')).not.toBeNull();
    const waking = await mount(TAG, CFG, house(player({}, 'idle'), sensor('waiting')));
    expect(stage(waking).querySelector('image')).toBeNull();
  });

  it('the volume button of the current level is pressed', async () => {
    const h = house(player());
    const el = await mount(TAG, CFG, h);
    expect(vols(el).map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false', 'false', 'false', 'true', 'false', 'false', 'false', 'false']);
    setVol(el, 8);
    await done(el);
    expect(vols(el).filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.getAttribute('aria-label'))).toEqual(['Volume 8 of 10']);
    const mute = await mount(TAG, CFG, house(player({ volume_level: 0 })));
    expect(vols(mute).every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true);
  });

  it('_callPlay ignores a second call with the same key while the first is in flight', async () => {
    const d = deferred();
    const h = house();
    h.callService.mockImplementationOnce(() => d.promise);
    const el = await mount<Card>(TAG, CFG, h);
    const first = el._callPlay({ player: SB }, { media_id: 'y' });
    void el._callPlay({ player: SB }, { media_id: 'y' });
    expect(h.callService).toHaveBeenCalledTimes(1);
    d.resolve();
    await first;
    await el._callPlay({ player: SB }, { media_id: 'y' });
    expect(h.callService).toHaveBeenCalledTimes(2);
  });
});

describe('bard copy', () => {
  it('has the exact English strings', () => {
    expect({
      bardShelf: C.bardShelf,
      bardNoPlaylists: C.bardNoPlaylists,
      bardSpeakers: C.bardSpeakers,
      bardAwake: C.bardAwake,
      bardAsleep: C.bardAsleep,
      bardAsleepTitle: C.bardAsleepTitle,
      bardAsleepBody: C.bardAsleepBody,
      bardPlayFailedTitle: C.bardPlayFailedTitle,
      bardRetry: C.bardRetry,
      bardOther: C.bardOther,
      bardQuestDone: C.bardQuestDone,
      bardXp: C.bardXp,
      bardStarting: C.bardStarting,
    }).toEqual({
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
      bardStarting: 'Starting {speaker}…',
    });
  });
});
