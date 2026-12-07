import { describe, expect, it } from 'vitest';
import type { LedgerEntry } from '../src/domain/types.js';
import { houseStats } from '../src/services/stats.js';

const TZ = 'Europe/Vienna';
let n = 0;
const row = (kind: LedgerEntry['kind'], at: string, xp = 10): LedgerEntry => ({
  id: `l${n++}`, playerId: 'p', questId: kind === 'quest_done' ? 'q' : null, kind, xp, gold: 0, at, meta: {},
});
const now = new Date('2026-12-07T10:00:00Z');

describe('houseStats', () => {
  it('splits local Sunday 23:59 and Monday 00:01 around the week boundary', () => {
    const s = houseStats([row('quest_done', '2026-12-06T22:59:00Z', 10), row('quest_done', '2026-12-06T23:01:00Z', 20)], now, TZ);
    expect(s).toEqual({ day: '2026-12-07', doneToday: 1, week: '2026-W50', doneWeek: 1, xpWeek: 20 });
  });

  it('counts the whole local week for a Sunday now', () => {
    const sunday = new Date('2026-12-13T20:00:00Z');
    const s = houseStats([row('quest_done', '2026-12-07T08:00:00Z', 10), row('quest_done', '2026-12-13T08:00:00Z', 5)], sunday, TZ);
    expect(s).toMatchObject({ day: '2026-12-13', doneToday: 1, week: '2026-W50', doneWeek: 2, xpWeek: 15 });
  });

  it('sprint rows add xp but not done counts; purchases are ignored', () => {
    const s = houseStats([row('quest_done', '2026-12-07T08:00:00Z', 10), row('sprint', '2026-12-07T09:00:00Z', 7), row('purchase', '2026-12-07T09:30:00Z', 0)], now, TZ);
    expect(s).toEqual({ day: '2026-12-07', doneToday: 1, week: '2026-W50', doneWeek: 1, xpWeek: 17 });
  });

  it('no rows gives zeros', () => {
    expect(houseStats([], now, TZ)).toEqual({ day: '2026-12-07', doneToday: 0, week: '2026-W50', doneWeek: 0, xpWeek: 0 });
  });
});
