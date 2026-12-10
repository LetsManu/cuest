import { afterEach, describe, expect, it } from 'vitest';
import { ARCANE_COPY, ARCANE_COPY_EN, languageOf, setArcaneLanguage } from '../../src/arcane/copy';
import { ARCANE_COPY_DE } from '../../src/arcane/copy-de';
import { leaves, placeholders } from '../copy-helpers';

/** Entries that read the same in both languages: numbers, units and loanwords German keeps as they are. */
const SAME_IN_BOTH = new Set([
  'xp', // "+{n} XP"
  'bardXp', // "+{xp} XP"
  'staminaPct', // "{n} %"
  'bardShelf', // "Playlists"
  'orb.online.label', // "Mana"
  'orb.online.unit', // "online"
  'orbAria.lights', // "{name}: {n} {unit}"
  'orbAria.lightsOne', // "{name}: {unit}"
]);

afterEach(() => setArcaneLanguage('en'));

describe('languageOf', () => {
  it.each([
    [{ locale: { language: 'de' } }, 'de'],
    [{ locale: { language: 'de-AT' } }, 'de'],
    [{ locale: { language: 'DE-ch' } }, 'de'],
    [{ language: 'de-AT' }, 'de'],
    [{ locale: { language: 'en' } }, 'en'],
    [{ locale: { language: 'fr' } }, 'en'],
    [{ locale: { language: 'en' }, language: 'de' }, 'en'],
    [{}, 'en'],
    [undefined, 'en'],
  ])('%j -> %s', (h, want) => {
    expect(languageOf(h as Parameters<typeof languageOf>[0])).toBe(want);
  });
});

describe('German Arcane copy', () => {
  const en = new Map(leaves(ARCANE_COPY_EN));
  const de = new Map(leaves(ARCANE_COPY_DE));

  it('has exactly the English keys, deep', () => {
    expect([...de.keys()].sort()).toEqual([...en.keys()].sort());
  });

  it('every entry is text with the same placeholders as its English twin', () => {
    for (const [k, v] of en) {
      expect(typeof de.get(k), k).toBe('string');
      expect(placeholders(de.get(k) as string), k).toEqual(placeholders(v as string));
    }
  });

  it('every entry is German, except the explicit same-in-both list', () => {
    const same = [...en].filter(([k, v]) => de.get(k) === v).map(([k]) => k).sort();
    expect(same).toEqual([...SAME_IN_BOTH].sort());
  });

  it('keeps the Bard wording from the approved mockup', () => {
    expect(ARCANE_COPY_DE).toMatchObject({
      bardDozing: 'Der Barde döst',
      bardPick: 'Wähle eine Schriftrolle.',
      bardFrom: 'aus „{playlist}“',
      bardStepOn: 'eingeschaltet',
      bardStepWait: 'wartet auf Music Assistant',
      bardStepStart: 'startet {name}',
      bardAsleepTitle: '{speaker} schläft tief',
      bardAsleepBody: 'Nach {seconds} Sekunden nicht erreichbar. Netzwerk-Standby an?',
      bardRetry: 'Nochmal',
      bardOther: 'Auf {speaker} spielen',
      bardQuestDone: 'Quest erledigt · {title}',
      bardNoPlaylists: 'Markiere Playlists in Music Assistant als Favorit',
    });
  });

  it('no emoji', () => {
    for (const [k, v] of de) expect(/\p{Extended_Pictographic}/u.test(v as string), k).toBe(false);
  });
});

describe('setArcaneLanguage', () => {
  it('fills the live table in place, nested objects included', () => {
    const runeNames = ARCANE_COPY.runeNames;
    setArcaneLanguage('de-AT');
    expect(ARCANE_COPY.bardDozing).toBe('Der Barde döst');
    expect(ARCANE_COPY.runeNames).toBe(runeNames);
    expect(runeNames.fire).toBe(ARCANE_COPY_DE.runeNames.fire);
    expect(ARCANE_COPY).toEqual(ARCANE_COPY_DE);
  });

  it('then English restores the English table exactly', () => {
    setArcaneLanguage('de');
    setArcaneLanguage('en');
    expect(ARCANE_COPY).toEqual(ARCANE_COPY_EN);
    setArcaneLanguage('de');
    setArcaneLanguage(undefined);
    expect(ARCANE_COPY).toEqual(ARCANE_COPY_EN);
  });

  it('the tables themselves are never changed', () => {
    const before = JSON.stringify(ARCANE_COPY_EN);
    setArcaneLanguage('de');
    expect(JSON.stringify(ARCANE_COPY_EN)).toBe(before);
    expect(ARCANE_COPY_EN.bardDozing).toBe('The bard dozes');
  });
});
