import { isoWeek, localDate } from '../clock.js';
import type { LedgerEntry } from '../domain/types.js';

export interface HouseStats {
  /** Local day "YYYY-MM-DD" in the house time zone. */
  day: string;
  doneToday: number;
  /** ISO week "YYYY-Www" of `day`. */
  week: string;
  doneWeek: number;
  xpWeek: number;
}

/**
 * House-wide tallies in the local calendar of `tz`, all players together. `done*` count `quest_done`
 * rows only; `xpWeek` also includes `sprint` XP. The caller passes entries since `now - 8 days`,
 * which always covers the current ISO week.
 */
export function houseStats(entries: LedgerEntry[], now: Date, tz: string): HouseStats {
  const day = localDate(now, tz);
  const week = isoWeek(day);
  const stats: HouseStats = { day, doneToday: 0, week, doneWeek: 0, xpWeek: 0 };
  for (const e of entries) {
    if (e.kind !== 'quest_done' && e.kind !== 'sprint') continue;
    const d = localDate(new Date(e.at), tz);
    if (isoWeek(d) !== week) continue;
    stats.xpWeek += e.xp;
    if (e.kind !== 'quest_done') continue;
    stats.doneWeek += 1;
    if (d === day) stats.doneToday += 1;
  }
  return stats;
}
