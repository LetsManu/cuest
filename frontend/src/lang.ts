/** The two languages Cuest's own text comes in. */
export type Lang = 'de' | 'en';

/** German for `de`, `de-AT`, `de-CH`, … in any letter case; English for everything else. */
export function langOf(language: string | undefined): Lang {
  return (language ?? 'en').toLowerCase().startsWith('de') ? 'de' : 'en';
}

/** The locale code (`de`, `de-AT`, `en-GB`, …) of a Home Assistant user's profile, for number and date formatting. */
export function localeOf(h: { locale?: { language?: string }; language?: string } | undefined): string {
  return h?.locale?.language ?? h?.language ?? 'en';
}

/** The language of a Home Assistant user's profile: German when it is German, English otherwise. */
export function languageOf(h: { locale?: { language?: string }; language?: string } | undefined): Lang {
  return langOf(h?.locale?.language ?? h?.language);
}

const isPlain = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x);

/**
 * Copies `src` into `target` in place. Nested plain objects are filled in place too, so code that keeps a reference
 * to one (`const C = ARCANE_COPY`, `C.runeNames`) sees the new language; arrays and functions are replaced.
 */
export function fillInPlace(target: Record<string, unknown>, src: Record<string, unknown>): void {
  for (const [k, v] of Object.entries(src)) {
    const cur = target[k];
    if (isPlain(v)) {
      if (isPlain(cur)) fillInPlace(cur, v);
      else target[k] = deepCopy(v);
    } else {
      target[k] = Array.isArray(v) ? [...v] : v;
    }
  }
}

/** A deep copy of a copy table: plain objects and arrays are new, text and functions shared. */
export function deepCopy<T>(src: T): T {
  if (Array.isArray(src)) return [...src] as T;
  if (!isPlain(src)) return src;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) out[k] = deepCopy(v);
  return out as T;
}
