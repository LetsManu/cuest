import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb } from '../src/db/db.js';
import { migrate } from '../src/db/migrate.js';
import { PlayersRepo } from '../src/repos/players.js';
import { QuestsRepo } from '../src/repos/quests.js';
import { TemplatesRepo } from '../src/repos/templates.js';
import { LedgerRepo } from '../src/repos/ledger.js';
import { FakeClock } from '../src/clock.js';
import { Bus } from '../src/bus.js';
import { QuestService } from '../src/services/quests.js';
import { transaction } from '../src/db/db.js';
import { computeReward } from '../src/domain/rewards.js';
import { DEFAULT_NUDGE, type Player } from '../src/domain/types.js';

let clock: FakeClock;
let db: ReturnType<typeof openDb>;
let service: QuestService;
let quests: QuestsRepo;
let players: PlayersRepo;
let ledger: LedgerRepo;
let bus: Bus;
let A: Player;
let B: Player;
let input: { templateId: string; title: string; energy: 'low'; minutes: number; xp: number };
let mkTemplate: () => string;

const baseInput = { templateId: 't1', title: 'Dishes', energy: 'low' as const, minutes: 10, xp: 30 };

beforeEach(() => {
  db = openDb(':memory:');
  migrate(db);
  clock = new FakeClock(new Date('2026-11-24T10:00:00.000Z'));
  players = new PlayersRepo(db);
  quests = new QuestsRepo(db);
  ledger = new LedgerRepo(db);
  bus = new Bus();
  service = new QuestService({ quests, players, ledger, bus, clock, tx: (fn) => transaction(db, fn) });
  A = players.create({ name: 'A' }, clock.now());
  B = players.create({ name: 'B' }, clock.now());
  const templates = new TemplatesRepo(db);
  mkTemplate = () =>
    templates.create(
      { title: 'Dishes', energy: 'low', minutes: 10, xp: 30, gold: 10, source: 'manual', rule: null, schedule: null, nudge: DEFAULT_NUDGE, wheneverAfterHours: 12, enabled: true },
      clock.now(),
    ).id;
  input = { ...baseInput, templateId: mkTemplate() };
});

describe('QuestService', () => {
  it('open creates once per template', () => {
    const first = service.open(input);
    const second = service.open(input);
    expect(first.created).toBe(true);
    expect(first.quest).toMatchObject({ status: 'open', gold: 10, wheneverAfterHours: 12, nudgeCount: 0, claimedBy: null });
    expect(second.created).toBe(false);
    expect(second.quest.id).toBe(first.quest.id);
    expect(quests.listByStatus(['open', 'active', 'whenever'])).toHaveLength(1);
  });

  it('whenever quest is revived by a new trigger', () => {
    const opened: string[] = [];
    bus.on('quest:opened', (q) => opened.push(q.id));
    const { quest } = service.open(input);
    clock.advance(13 * 60);
    service.sweep(clock.now());
    expect(quests.get(quest.id)?.status).toBe('whenever');
    expect(quests.get(quest.id)?.wheneverAt).not.toBeNull();
    const again = service.open(input);
    expect(again.created).toBe(false);
    expect(again.quest).toMatchObject({ id: quest.id, status: 'open', nudgeCount: 0, wheneverAt: null });
    expect(opened).toEqual([quest.id, quest.id]);
  });

  it('revived quest restarts its whenever clock', () => {
    const { quest } = service.open(input);
    clock.advance(13 * 60);
    service.sweep(clock.now());
    expect(quests.get(quest.id)?.status).toBe('whenever');
    service.open(input);
    service.sweep(clock.now());
    expect(quests.get(quest.id)?.status).toBe('open');
    clock.advance(13 * 60);
    service.sweep(clock.now());
    expect(quests.get(quest.id)?.status).toBe('whenever');
  });

  it('second player cannot steal an active quest', () => {
    const { quest } = service.open(input);
    const started = service.start(quest.id, A.id);
    expect(started).toMatchObject({ status: 'active', claimedBy: A.id });
    expect(service.start(quest.id, A.id)).toEqual(started);
    expect(() => service.start(quest.id, B.id)).toThrow(expect.objectContaining({ code: 'already_claimed' }));
    expect(() => service.done(quest.id, B.id)).toThrow(expect.objectContaining({ code: 'already_claimed' }));
  });

  it('done awards xp and gold and never twice', () => {
    const { quest } = service.open(input);
    const res = service.done(quest.id, A.id);
    expect(res.quest).toMatchObject({ status: 'done', doneBy: A.id });
    expect(res.reward).toMatchObject({ xp: 30, gold: 10 });
    expect(players.get(A.id)).toMatchObject({ xp: 30, gold: 10 });
    expect(ledger.listForPlayer(A.id)).toHaveLength(1);
    expect(() => service.done(quest.id, A.id)).toThrow(expect.objectContaining({ code: 'already_done' }));
    expect(() => service.start(quest.id, A.id)).toThrow(expect.objectContaining({ code: 'already_done' }));
    expect(players.get(A.id)).toMatchObject({ xp: 30, gold: 10 });
    expect(ledger.listForPlayer(A.id)).toHaveLength(1);
  });

  it('done straight from whenever pool works', () => {
    const { quest } = service.open(input);
    clock.advance(13 * 60);
    service.sweep(clock.now());
    const res = service.done(quest.id, B.id);
    expect(res.quest.status).toBe('done');
    expect(players.get(B.id)?.xp).toBe(30);
  });

  it('sweep moves a stuck active quest to whenever, releases the claim, and a trigger revives it', () => {
    const wheneverEvents: string[] = [];
    bus.on('quest:whenever', (q) => wheneverEvents.push(q.id));
    const { quest } = service.open(input);
    service.start(quest.id, A.id);
    clock.advance(11 * 60);
    service.sweep(clock.now());
    expect(quests.get(quest.id)?.status).toBe('active');
    clock.advance(2 * 60);
    service.sweep(clock.now());
    expect(quests.get(quest.id)).toMatchObject({ status: 'whenever', claimedBy: null, startedAt: null });
    expect(wheneverEvents).toEqual([quest.id]);
    const again = service.open(input);
    expect(again.quest).toMatchObject({ id: quest.id, status: 'open' });
    expect(service.start(quest.id, B.id).claimedBy).toBe(B.id);
  });

  it('done is atomic: a failing ledger write rolls everything back and a retry succeeds', () => {
    const { quest } = service.open(input);
    const done: string[] = [];
    bus.on('quest:done', (r) => done.push(r.quest.id));
    const add = ledger.add.bind(ledger);
    const spy = vi.spyOn(ledger, 'add').mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    expect(() => service.done(quest.id, A.id)).toThrow('disk full');
    expect(quests.get(quest.id)?.status).toBe('open');
    expect(players.get(A.id)).toMatchObject({ xp: 0, gold: 0 });
    expect(ledger.listForPlayer(A.id)).toHaveLength(0);
    expect(done).toEqual([]);
    spy.mockImplementation(add);
    const res = service.done(quest.id, A.id);
    expect(res.quest.status).toBe('done');
    expect(players.get(A.id)?.xp).toBe(30);
    expect(ledger.listForPlayer(A.id)).toHaveLength(1);
    expect(done).toEqual([quest.id]);
  });

  it('unknown player', () => {
    const { quest } = service.open(input);
    expect(() => service.start(quest.id, 'nope')).toThrow(expect.objectContaining({ code: 'unknown_player' }));
    expect(() => service.done(quest.id, 'nope')).toThrow(expect.objectContaining({ code: 'unknown_player' }));
  });

  it('not_found for unknown quest; later sets snoozedUntil', () => {
    expect(() => service.start('nope', A.id)).toThrow(expect.objectContaining({ code: 'not_found' }));
    const { quest } = service.open(input);
    const snoozed = service.later(quest.id);
    expect(snoozed.status).toBe('open');
    expect(snoozed.snoozedUntil).toBe('2026-11-24T11:00:00.000Z');
  });

  it('listVisible groups by status', () => {
    const a = service.open({ ...input, templateId: mkTemplate() }).quest;
    const b = service.open({ ...input, templateId: mkTemplate() }).quest;
    service.start(b.id, A.id);
    const v = service.listVisible();
    expect(v.open.map((q) => q.id)).toEqual([a.id]);
    expect(v.active.map((q) => q.id)).toEqual([b.id]);
    expect(v.whenever).toEqual([]);
  });
});

describe('Bus', () => {
  it('a throwing listener is logged and others still run', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const seen: string[] = [];
    bus.on('quest:opened', () => {
      throw new Error('boom');
    });
    bus.on('quest:opened', (q) => seen.push(q.id));
    const { quest } = service.open(input);
    expect(seen).toEqual([quest.id]);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('computeReward', () => {
  it('returns base line only', () => {
    const { quest } = service.open(input);
    expect(computeReward({ quest, startedAt: null, doneAt: clock.now() })).toEqual({
      xp: 30,
      gold: 10,
      lines: [{ label: 'Quest', xp: 30, gold: 10 }],
    });
  });
});

describe('QuestService.done reward engine v2', () => {
  const mk = (title: string, xp = 30) => service.open({ title, energy: 'low', minutes: 5, xp });

  it('combo carries across dones within 10 minutes and persists on the player', () => {
    const q1 = mk('a').quest;
    const q2 = mk('b').quest;
    const q3 = mk('c').quest;
    const r1 = service.done(q1.id, A.id);
    expect(r1.reward.lines.map((l) => l.label)).toEqual(['Quest']);
    expect(players.get(A.id)).toMatchObject({ comboCount: 1, lastDoneAt: clock.now().toISOString() });
    clock.advance(5);
    const r2 = service.done(q2.id, A.id);
    expect(r2.reward.lines.map((l) => l.label)).toEqual(['Quest', 'Combo ×2']);
    expect(players.get(A.id)?.comboCount).toBe(2);
    clock.advance(11);
    const r3 = service.done(q3.id, A.id);
    expect(r3.reward.lines).toHaveLength(1);
    expect(players.get(A.id)?.comboCount).toBe(1);
  });

  it('fresh and keep-going use startedAt and the quest createdAt', () => {
    const q = mk('a').quest;
    clock.advance(5);
    service.start(q.id, A.id);
    clock.advance(7);
    const r = service.done(q.id, A.id);
    expect(r.reward.lines.map((l) => l.label)).toEqual(['Quest', 'Kept going', 'Fresh quest']);
  });

  it('quest of the day comes from the injected predicate', () => {
    const svc = new QuestService({
      quests, players, ledger, bus, clock, tx: (fn) => transaction(db, fn),
      isQuestOfDay: (id) => id === q.id,
    });
    const q = mk('a').quest;
    const r = svc.done(q.id, A.id);
    expect(r.reward.lines.map((l) => l.label)).toEqual(['Quest', 'Quest of the day']);
  });
});

describe('dedupe keys, title join and expiry', () => {
  const keyed = (over: Record<string, unknown> = {}) => ({ title: 'Carry out paper', energy: 'low' as const, minutes: 5, xp: 15, dedupeKey: 'waste:cal:2026-12-09', ...over });

  it('the same key twice returns the same quest, also after done', () => {
    const first = service.open(keyed());
    const second = service.open(keyed());
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.quest.id).toBe(first.quest.id);
    expect(first.quest.dedupeKey).toBe('waste:cal:2026-12-09');
    expect(db.prepare('SELECT COUNT(*) AS n FROM quests').get()).toEqual({ n: 1 });
    service.done(first.quest.id, A.id);
    const third = service.open(keyed());
    expect(third.created).toBe(false);
    expect(third.quest.id).toBe(first.quest.id);
    expect(third.quest.status).toBe('done');
    expect(db.prepare('SELECT COUNT(*) AS n FROM quests').get()).toEqual({ n: 1 });
  });

  it('a keyed open joins a live manual quest with the same title and sets its key', () => {
    const manual = service.open({ title: 'Hang up the laundry', energy: 'low', minutes: 5, xp: 30 }).quest;
    const opened = vi.fn();
    bus.on('quest:opened', opened);
    const joined = service.open(keyed({ title: 'hang up the LAUNDRY ', dedupeKey: 'laundry:x:1' }));
    expect(joined.created).toBe(false);
    expect(joined.quest.id).toBe(manual.id);
    expect(joined.quest.dedupeKey).toBe('laundry:x:1');
    expect(opened).not.toHaveBeenCalled();
  });

  it('a done quest with the same title does not join', () => {
    const manual = service.open({ title: 'Hang up the laundry', energy: 'low', minutes: 5, xp: 30 }).quest;
    service.done(manual.id, A.id);
    const r = service.open(keyed({ title: 'Hang up the laundry', dedupeKey: 'laundry:x:2' }));
    expect(r.created).toBe(true);
    expect(r.quest.id).not.toBe(manual.id);
  });

  it('an existing key wins over a title match', () => {
    const a = service.open(keyed({ title: 'One', dedupeKey: 'k:1' })).quest;
    service.open({ title: 'Two', energy: 'low', minutes: 5, xp: 10 });
    const again = service.open(keyed({ title: 'Two', dedupeKey: 'k:1' }));
    expect(again.quest.id).toBe(a.id);
  });

  it('umlaut titles join case-insensitively', () => {
    const a = service.open({ title: 'Küche lüften', energy: 'low', minutes: 5, xp: 10 }).quest;
    const r = service.open(keyed({ title: 'KÜCHE LÜFTEN', dedupeKey: 'airing:k:1' }));
    expect(r.created).toBe(false);
    expect(r.quest.id).toBe(a.id);
  });

  it('rule 3: template open then keyed open gives one quest', () => {
    const t = service.open({ ...input, title: 'Hang up the laundry' });
    const r = service.open(keyed({ title: 'Hang up the laundry', dedupeKey: 'laundry:x:3' }));
    expect(r.created).toBe(false);
    expect(r.quest.id).toBe(t.quest.id);
    expect(r.quest.dedupeKey).toBe('laundry:x:3');
    expect(r.quest.templateId).toBe(input.templateId);
  });

  it('rule 3: keyed open then template open gives one quest carrying the template, without a second quest:opened', () => {
    const opened = vi.fn();
    bus.on('quest:opened', opened);
    const k = service.open(keyed({ title: 'Hang up the laundry', dedupeKey: 'laundry:x:4' }));
    const t = service.open({ ...input, title: 'hang up the laundry' });
    expect(t.created).toBe(false);
    expect(t.quest.id).toBe(k.quest.id);
    expect(t.quest.templateId).toBe(input.templateId);
    expect(t.quest.dedupeKey).toBe('laundry:x:4');
    expect(opened).toHaveBeenCalledTimes(1);
    expect(db.prepare('SELECT COUNT(*) AS n FROM quests').get()).toEqual({ n: 1 });
  });

  it('a template open does not take over a keyed quest with another title', () => {
    service.open(keyed({ title: 'Something else' }));
    const t = service.open(input);
    expect(t.created).toBe(true);
  });

  it('sweep expires quests past expiresAt once, quietly, and keeps them out of listVisible', () => {
    const expired = vi.fn();
    bus.on('quest:expired', expired);
    const q = service.open(keyed({ expiresAt: new Date(clock.now().getTime() + 60_000).toISOString() })).quest;
    const w = service.open({ title: 'Pool one', energy: 'low', minutes: 5, xp: 10, expiresAt: new Date(clock.now().getTime() + 60_000).toISOString() }).quest;
    quests.update(w.id, { status: 'whenever', wheneverAt: clock.now().toISOString() });
    const plain = service.open({ title: 'No expiry', energy: 'low', minutes: 5, xp: 10 }).quest;
    const later = new Date(clock.now().getTime() + 2 * 60_000);
    service.sweep(later);
    service.sweep(later);
    expect(quests.get(q.id)?.status).toBe('expired');
    expect(quests.get(w.id)?.status).toBe('expired');
    expect(quests.get(plain.id)?.status).toBe('open');
    expect(expired).toHaveBeenCalledTimes(2);
    const v = service.listVisible();
    expect([...v.active, ...v.open, ...v.whenever].map((x) => x.id)).toEqual([plain.id]);
  });

  it('sweep never expires an active quest', () => {
    const q = service.open(keyed({ expiresAt: new Date(clock.now().getTime() + 60_000).toISOString() })).quest;
    service.start(q.id, A.id);
    service.sweep(new Date(clock.now().getTime() + 5 * 60_000));
    expect(quests.get(q.id)?.status).toBe('active');
  });

  it('an expired keyed quest stays known: same key does not recreate it', () => {
    const q = service.open(keyed({ expiresAt: new Date(clock.now().getTime() + 60_000).toISOString() })).quest;
    service.sweep(new Date(clock.now().getTime() + 2 * 60_000));
    const again = service.open(keyed());
    expect(again.created).toBe(false);
    expect(again.quest.id).toBe(q.id);
  });

  it('start and later on an expired quest give a friendly error; done is still allowed', () => {
    const q = service.open(keyed({ expiresAt: new Date(clock.now().getTime() + 60_000).toISOString() })).quest;
    service.sweep(new Date(clock.now().getTime() + 2 * 60_000));
    expect(() => service.start(q.id, A.id)).toThrowError(expect.objectContaining({ code: 'expired' }));
    expect(() => service.later(q.id)).toThrowError(expect.objectContaining({ code: 'expired' }));
    expect(service.done(q.id, A.id).quest.status).toBe('done');
  });

  it('losing a race on the unique key returns the existing quest', () => {
    const existing = service.open(keyed({ title: 'Other title' })).quest;
    vi.spyOn(quests, 'findByDedupeKey').mockReturnValueOnce(null);
    const r = service.open(keyed({ title: 'Brand new title' }));
    expect(r.created).toBe(false);
    expect(r.quest.id).toBe(existing.id);
    expect(db.prepare('SELECT COUNT(*) AS n FROM quests').get()).toEqual({ n: 1 });
  });

  it('rule 3: a keyed quest already adopted by a template is not taken by a second template', () => {
    const k = service.open(keyed({ title: 'Hang up the laundry', dedupeKey: 'laundry:x:5' }));
    const first = service.open({ ...input, title: 'Hang up the laundry' });
    expect(first.quest.id).toBe(k.quest.id);
    const second = service.open({ ...input, templateId: mkTemplate(), title: 'Hang up the laundry' });
    expect(second.created).toBe(true);
    expect(second.quest.id).not.toBe(k.quest.id);
    expect(quests.get(k.quest.id)?.templateId).toBe(input.templateId);
  });

  it('rule 3: a template open does not adopt an unkeyed manual quest with the same title', () => {
    const manual = service.open({ title: 'Hang up the laundry', energy: 'low', minutes: 5, xp: 10 }).quest;
    const t = service.open({ ...input, title: 'Hang up the laundry' });
    expect(t.created).toBe(true);
    expect(t.quest.id).not.toBe(manual.id);
    expect(quests.get(manual.id)?.templateId).toBeNull();
  });
});
