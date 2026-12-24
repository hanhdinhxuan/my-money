import 'fake-indexeddb/auto';
import { it, expect, afterEach } from 'vitest';
import { fixture, tx, payload, clock } from '../fixture';
import { balances, overview } from '../../src/domain/finance';
import { validate } from '../../src/domain/validate';
import { inPeriod } from '../../src/domain/model';
import { Commands } from '../../src/application/commands';
import { MoneyDB } from '../../src/infrastructure/db';
const databases: MoneyDB[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) {
    db.close();
    await db.delete();
  }
});
it('MUT-transfer-sign exact transfer conservation', () => {
  const s = fixture();
  s.wallets[0].openingBalance = 1000000;
  s.wallets[1].openingBalance = 0;
  s.transactions = [tx({ type: 'transfer', toWalletId: 'b', amount: 200000 })];
  expect([...balances(s).values()]).toEqual([800000, 200000]);
});
it('MUT-refund-bound full refund is valid', () => {
  const s = fixture();
  s.transactions = [
    tx({ id: 'expense', amount: 100000 }),
    tx({ type: 'refund', refundOf: 'expense', amount: 100000 }),
  ];
  expect(validate(s, '2026-11-30')).toEqual(s);
});
it('MUT-double-reservation paid obligation no longer reserves cash', () => {
  const s = fixture();
  s.transactions = [tx({ amount: 3000000, budgetClass: 'fixed', obligationId: 'rent' })];
  expect(overview(s, s.periods[0], '2026-11-30')).toMatchObject({
    liquid: 5000000,
    obligations: 0,
    reserves: 1000000,
    available: 4000000,
  });
});
it('MUT-available-clamp overspending clamps available to zero', () => {
  const s = fixture();
  s.periods[0].flexibleLimit = 100000;
  s.transactions = [tx({ amount: 150000 })];
  expect(overview(s, s.periods[0], '2026-11-30')).toMatchObject({
    flexibleRemaining: -50000,
    available: 0,
  });
});
it('MUT-period-end-inclusive end boundary belongs to next period', () =>
  expect(inPeriod('2026-12-01', fixture().periods[0])).toBe(false));
it('MUT-daily-rounding suggestion rounds down', () => {
  const s = fixture();
  expect(overview(s, s.periods[0], '2026-11-28').dailySuggestion).toBe(1333333);
});
it('MUT-duplicate-operation transaction retry creates one row', async () => {
  const db = new MoneyDB('mut-retry-' + crypto.randomUUID());
  databases.push(db);
  const c = new Commands(db, clock);
  await c.replace(fixture());
  const input = payload(tx({}));
  const id = await c.saveTransaction(input, 'same-operation');
  expect(await c.saveTransaction(input, 'same-operation')).toBe(id);
  const s = await db.snapshot();
  expect(s.transactions).toHaveLength(1);
  expect(s.receipts).toHaveLength(1);
  expect(balances(s).get('a')).toBe(7950000);
});
it('MUT-rollback failure after earlier store write preserves every store', async () => {
  const db = new MoneyDB('mut-rollback-' + crypto.randomUUID());
  databases.push(db);
  const c = new Commands(db, clock);
  await c.replace(fixture());
  const before = await db.snapshot();
  const fault = () => {
    throw new DOMException('Synthetic mid-write failure', 'QuotaExceededError');
  };
  db.table('receipts').hook('creating', fault);
  try {
    await expect(c.saveTransaction(payload(tx({})), 'faulted')).rejects.toThrow();
    expect(await db.snapshot()).toEqual(before);
  } finally {
    db.table('receipts').hook('creating').unsubscribe(fault);
  }
});
