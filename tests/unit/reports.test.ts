import { it, expect } from 'vitest';
import { fixture, tx, now } from '../fixture';
import { report } from '../../src/domain/finance';
it('REPORT-001 REPORT-002 REPORT-003 REPORT-004 exact independent gross/refund/category/necessity oracle', () => {
  const s = fixture();
  s.categories.push(
    { ...s.categories[0], id: 'play', name: 'Chơi' },
    { ...s.categories[0], id: 'other', name: 'Khác' },
  );
  s.transactions = [
    tx({ type: 'income', amount: 200000 }),
    tx({ id: 'eat', amount: 100000, necessity: 'essential' }),
    tx({ amount: 50000, categoryId: 'play', necessity: 'discretionary' }),
    tx({ amount: 20000, categoryId: 'other', necessity: 'unknown' }),
    tx({ type: 'refund', refundOf: 'eat', amount: 30000 }),
    tx({ type: 'transfer', toWalletId: 'b', amount: 40000 }),
    tx({ type: 'adjustment', amount: 10000, adjustmentSign: 1 }),
  ];
  expect(report(s, s.periods[0])).toMatchObject({
    grossIncome: 200000,
    grossExpense: 170000,
    refunds: 30000,
    netExpense: 140000,
    categories: { food: 70000, play: 50000, other: 20000 },
    necessities: { essential: 70000, discretionary: 50000, unknown: 20000 },
  });
});
it('REPORT-010 REPORT-011 REPORT-012 REPORT-013 change grouping, archived history, deletion and zeros', () => {
  const s = fixture();
  s.categories.push({ ...s.categories[0], id: 'other', name: 'Khác' });
  s.transactions = [tx({ amount: 50000 })];
  expect(report(s, s.periods[0]).categories.food).toBe(50000);
  if (s.transactions[0].type === 'expense') s.transactions[0].categoryId = 'other';
  expect(report(s, s.periods[0])).toMatchObject({
    grossExpense: 50000,
    categories: { other: 50000 },
  });
  s.categories[1].archivedAt = now;
  expect(report(s, s.periods[0]).grossExpense).toBe(50000);
  s.transactions = [];
  expect(report(s, s.periods[0])).toMatchObject({
    grossIncome: 0,
    grossExpense: 0,
    refunds: 0,
    netExpense: 0,
    categories: {},
  });
});
