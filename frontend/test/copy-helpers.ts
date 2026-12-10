/** Every leaf of a copy table as [dotted path, value]; arrays and functions are leaves. */
export function leaves(o: unknown, prefix = ''): [string, unknown][] {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return [[prefix, o]];
  return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
}

/** The sorted, distinct `{placeholder}` names of a template. */
export const placeholders = (s: string): string[] => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
