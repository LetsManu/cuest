import { afterEach, describe, expect, it } from 'vitest';
import { fakeHass, mount, st, text } from './fake-hass';
import { setArcaneLanguage } from '../../src/arcane/copy';
import '../../src/arcane/index';

/**
 * Text that used to be read from the copy table once (at module load or in setConfig) and so stayed English: config
 * default titles, the orb colour names, the rune names. Each now follows the user's Home Assistant language.
 */
const root = (el: HTMLElement) => el.shadowRoot!;
const de = (o: Parameters<typeof fakeHass>[0] = {}) => fakeHass({ ...o, language: 'de-AT' });
const done = (el: HTMLElement) => (el as unknown as { updateComplete: Promise<boolean> }).updateComplete;

afterEach(() => {
  document.body.innerHTML = '';
  setArcaneLanguage('en');
});

describe('German defaults read at render, not at setup', () => {
  it('header: default title and mood', async () => {
    const el = await mount('cuest-arcane-header', {}, de());
    expect(root(el).querySelector('h1')!.textContent).toBe('Cuest Zuhause');
    expect(text(el)).toContain('dem Haus geht’s gut');
  });

  it('a card set up in English shows German once a German hass arrives', async () => {
    const el = await mount('cuest-arcane-header', {}, fakeHass());
    expect(root(el).querySelector('h1')!.textContent).toBe('Cuest Home');
    (el as unknown as { hass: unknown }).hass = de();
    await done(el);
    expect(root(el).querySelector('h1')!.textContent).toBe('Cuest Zuhause');
  });

  it('rooms, stamina and warmth trail: default headings', async () => {
    const rooms = await mount('cuest-rooms-card', {}, de({ areas: { a: { area_id: 'a', name: 'Küche' } } }));
    expect(root(rooms).querySelector('h2')!.textContent).toBe('Räume');
    const stamina = await mount('cuest-stamina-card', {}, de());
    expect(root(stamina).querySelector('h2')!.textContent).toBe('Ausdauer');
    const trail = await mount('cuest-trail-card', { entity: 'sensor.t' }, de({ states: { 'sensor.t': st('21', { unit_of_measurement: '°C' }) } }));
    expect(root(trail).querySelector('h2')!.textContent).toBe('Wärmespur');
    expect(text(trail)).toContain('24 Std.');
  });

  it('orbs: the default orb names', async () => {
    const el = await mount('cuest-orb-card', { orbs: [{ preset: 'percent', entity: 'sensor.p' }, { preset: 'percent', entity: 'sensor.p', color: 'health' }, { preset: 'percent', entity: 'sensor.p', color: 'glow' }] }, de({ states: { 'sensor.p': st('50') } }));
    const t = text(el);
    expect(t).toContain('Mana');
    expect(t).toContain('Leben');
    expect(t).toContain('Leuchten');
    expect(root(el).querySelector('svg.orb')!.getAttribute('aria-label')).toBe('Mana: 50 Prozent');
  });

  it('rune: rune name and the thermostat action in German', async () => {
    const heater = st('heat', { temperature: 23, current_temperature: 21.5, min_temp: 7, max_temp: 30, target_temp_step: 0.5, hvac_action: 'heating' });
    const el = await mount('cuest-rune-gauge', { entity: 'climate.living' }, de({ states: { 'climate.living': heater } }));
    expect(text(el)).toContain('Feuerrune · heizt');
    expect(text(el)).toContain('jetzt 21,5°');
    expect(root(el).querySelector('svg')!.getAttribute('aria-label')).toMatch(/^Feuerrune: /);
    expect(root(el).querySelector('button[aria-label="Kühler"]')).not.toBeNull();
  });
});
