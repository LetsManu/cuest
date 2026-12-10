import { afterEach, describe, expect, it } from 'vitest';
import { STRINGS, STRINGS_EN, setStringsLanguage } from '../src/strings';
import { STRINGS_DE } from '../src/strings-de';
import { leaves, placeholders } from './copy-helpers';

/** Entries that read the same in both languages. */
const SAME_IN_BOTH = new Set([
  'cardName', // "Cuest": card picker, stays English
  'cardDescription', // card picker, stays English
  'brand', // "Cuest"
  'questsHeading', // "Quests"
  'rewardXp', // "XP"
  'stageNames', // the hero titles the server sends (Apprentice, Hearthkeeper, Hearth Warden); kept so the path matches the title
  'stageLevels', // numbers
]);

afterEach(() => setStringsLanguage('en'));

describe('German STRINGS', () => {
  const en = new Map(leaves(STRINGS_EN));
  const de = new Map(leaves(STRINGS_DE));

  it('has exactly the English keys, deep', () => {
    expect([...de.keys()].sort()).toEqual([...en.keys()].sort());
  });

  it('every entry has the English type and the same placeholders', () => {
    for (const [k, v] of en) {
      expect(typeof de.get(k), k).toBe(typeof v);
      expect(Array.isArray(de.get(k)), k).toBe(Array.isArray(v));
      if (Array.isArray(v)) expect((de.get(k) as unknown[]).length, k).toBe(v.length);
      if (typeof v === 'string') expect(placeholders(de.get(k) as string), k).toEqual(placeholders(v));
    }
  });

  it('every entry is German, except the explicit same-in-both list', () => {
    const same = [...en].filter(([k, v]) => JSON.stringify(de.get(k)) === JSON.stringify(v) && typeof v !== 'function').map(([k]) => k).sort();
    expect(same).toEqual([...SAME_IN_BOTH].sort());
  });

  it('the counting helpers speak German, singular and plural', () => {
    expect(STRINGS_DE.streakLine(1)).toBe('Serie: 1 Tag');
    expect(STRINGS_DE.streakLine(4)).toBe('Serie: 4 Tage');
    expect(STRINGS_DE.streakBadge(5, 1)).toBe('Serie: 5 Tage · 1 Ruhetag-Joker');
    expect(STRINGS_DE.collectionCount(3, 11)).toBe('3 von 11 gefunden');
  });

  it('no emoji', () => {
    for (const [k, v] of de) if (typeof v === 'string') expect(/\p{Extended_Pictographic}/u.test(v), k).toBe(false);
  });
});

describe('setStringsLanguage', () => {
  it('switches the live table to German and back to English exactly', () => {
    setStringsLanguage('de-AT');
    expect(STRINGS.houseNeedsYou).toBe('Das Haus braucht dich');
    expect(STRINGS.streakLine(2)).toBe('Serie: 2 Tage');
    expect(STRINGS.shopTabs.treat).toBe(STRINGS_DE.shopTabs.treat);
    setStringsLanguage('en');
    expect(leaves(STRINGS)).toEqual(leaves(STRINGS_EN));
    expect(STRINGS.streakLine(2)).toBe('Streak: 2 days');
    setStringsLanguage('de');
    setStringsLanguage(undefined);
    expect(STRINGS.houseNeedsYou).toBe('The house needs you');
  });
});
