import 'fake-indexeddb/auto';
import { it, expect, afterEach, vi } from 'vitest';
vi.mock('@capacitor-community/sqlite', () => import('../sqlite-driver'));
import { NativeMoneyDB } from '../../src/infrastructure/native-sqlite';
import { Commands } from '../../src/application/commands';
import {
  transactionExpectation,
  transactionBudgetWarnings,
} from '../../src/application/transaction-expectation';
import { MoneyDB } from '../../src/infrastructure/db';
import { fixture, tx, payload, clock } from '../fixture';
import { balances } from '../../src/domain/finance';
const databases: (MoneyDB | NativeMoneyDB)[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) {
    if (db instanceof MoneyDB) {
      db.close();
      await db.delete();
    } else await db.close();
  }
});
for (const backend of ['indexeddb', 'sqlite']) {
  const label = (name: string) => (backend === 'sqlite' ? 'REG-0104 ' + name + ' sqlite' : name);
  const makeDB = (name: string) => {
    const db = backend === 'sqlite' ? new NativeMoneyDB() : new MoneyDB(name + crypto.randomUUID());
    databases.push(db);
    return db;
  };
  it(
    label(
      'REG-0057 concurrent spend invalidates positive preview atomically; retry needs current expectation',
    ),
    async () => {
      const db = makeDB('financial-state-');
      const c = new Commands(db, clock);
      const s = fixture();
      s.wallets[0].openingBalance = 100000;
      s.obligations = [];
      s.reserves = [];
      s.periods[0].flexibleLimit = null;
      await c.replace(s);
      const candidate = tx({ amount: 80000 }),
        preview = transactionExpectation(await db.snapshot(), candidate);
      await c.saveTransaction(payload(tx({ amount: 50000 })), 'other-tab');
      const before = await db.snapshot();
      await expect(
        c.saveTransaction(payload(candidate), 'stale', undefined, preview),
      ).rejects.toMatchObject({ code: 'conflict' });
      expect(await db.snapshot()).toEqual(before);
      await c.saveTransaction(
        payload(candidate),
        'stale',
        undefined,
        transactionExpectation(before, candidate),
      );
      const after = await db.snapshot();
      expect(balances(after).get('a')).toBe(-30000);
      expect(after.transactions).toHaveLength(2);
      expect(await c.saveTransaction(payload(candidate), 'stale', undefined, preview)).toBe(
        after.receipts.find((r) => r.id === 'stale')!.resultId,
      );
      expect(await db.snapshot()).toEqual(after);
    },
  );
  it(label('REG-0057 changed cap rejects stale preview even without balance changes'), async () => {
    const db = makeDB('financial-cap-');
    const c = new Commands(db, clock);
    await c.replace(fixture());
    const candidate = tx({ amount: 50000 }),
      before = await db.snapshot(),
      expected = transactionExpectation(before, candidate);
    await c.saveEntity('periods', { ...before.periods[0], flexibleLimit: 0 });
    const latest = await db.snapshot();
    await expect(
      c.saveTransaction(payload(candidate), 'cap-race', undefined, expected),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(await db.snapshot()).toEqual(latest);
  });
  it(
    label(
      'REG-0057 safe independent writes both commit with exact totals; no unnecessary stale rejection',
    ),
    async () => {
      const db = makeDB('financial-independent-');
      const c = new Commands(db, clock);
      await c.replace(fixture());
      const snapshot = await db.snapshot(),
        first = tx({ amount: 50000 }),
        second = tx({ amount: 80000 });
      await Promise.all([
        c.saveTransaction(
          payload(first),
          'independent-a',
          undefined,
          transactionExpectation(snapshot, first),
        ),
        c.saveTransaction(
          payload(second),
          'independent-b',
          undefined,
          transactionExpectation(snapshot, second),
        ),
      ]);
      const after = await db.snapshot();
      expect(after.transactions).toHaveLength(2);
      expect(balances(after).get('a')).toBe(7870000);
    },
  );

  it(
    label(
      'REG-0062 moving a refund warns for the former period and atomically rejects its changed cap',
    ),
    async () => {
      const decemberClock = { now: () => new Date('2026-12-01T03:00:00.000Z') };
      const db = makeDB('refund-old-period-');
      const c = new Commands(db, decemberClock),
        s = fixture();
      s.obligations = [];
      s.reserves = [];
      s.periods[0].flexibleLimit = 100000;
      s.periods.push({
        id: '2026-12-01',
        start: '2026-12-01',
        endExclusive: '2027-01-01',
        flexibleLimit: null,
      });
      const expense = tx({ id: 'expense', amount: 150000 }),
        refund = tx({ id: 'refund', type: 'refund', refundOf: 'expense', amount: 100000 });
      s.transactions = [expense, refund];
      await c.replace(s);
      const candidate = { ...refund, date: '2026-12-01' };
      expect(transactionBudgetWarnings(s, candidate, refund)).toEqual([
        { id: '2026-11-01', start: '2026-11-01', next: 150000, limit: 100000 },
      ]);
      const preview = transactionExpectation(s, candidate, refund);
      await c.saveEntity('periods', { ...s.periods[0], flexibleLimit: 80000 });
      const before = await db.snapshot();
      await expect(
        c.saveTransaction(
          payload(candidate),
          'refund-move',
          { id: 'refund', revision: 1 },
          preview,
        ),
      ).rejects.toMatchObject({ code: 'conflict' });
      expect(await db.snapshot()).toEqual(before);
      await c.saveTransaction(
        payload(candidate),
        'refund-move',
        { id: 'refund', revision: 1 },
        transactionExpectation(before, candidate, refund),
      );
      const after = await db.snapshot();
      expect(after.transactions.find((t) => t.id === 'refund')).toMatchObject({
        date: '2026-12-01',
        amount: 100000,
        revision: 2,
      });
      expect(balances(after).get('a')).toBe(7950000);
    },
  );
}
