import { describe, it, expect } from 'vitest';
import { fixture, tx } from '../fixture';
import { overview, balances, report, obligationPaid } from '../../src/domain/finance';
import { validate } from '../../src/domain/validate';
import { periodFor, nextAnchor } from '../../src/domain/model';
describe('Independent golden oracles', () => {
  it('BUD-001 BUD-002 BUD-012 BUD-021 FLOW-001 Golden A', () => {
    const s = fixture(),
      p = s.periods[0];
    expect(overview(s, p, '2026-11-30')).toMatchObject({
      available: 4000000,
      assets: 48000000,
      flexibleRemaining: 4500000,
    });
    s.transactions.push(tx({ amount: 3000000, budgetClass: 'fixed', obligationId: 'rent' }));
    expect(overview(s, p, '2026-11-30')).toMatchObject({
      liquid: 5000000,
      obligations: 0,
      available: 4000000,
    });
    s.transactions.push(
      tx({
        type: 'transfer',
        categoryId: undefined,
        budgetClass: undefined,
        necessity: undefined,
        toWalletId: 'b',
        reserveId: 'reserve',
        amount: 1000000,
      }),
    );
    expect(overview(s, p, '2026-11-30')).toMatchObject({
      liquid: 4000000,
      protectedBalance: 41000000,
      reserves: 0,
      available: 4000000,
    });
    s.transactions.push(tx({ amount: 50000 }));
    expect(overview(s, p, '2026-11-30')).toMatchObject({
      liquid: 3950000,
      assets: 44950000,
      flexibleRemaining: 4450000,
      available: 3950000,
      grossExpense: 3050000,
    });
  });
  it('Golden B edit and refund exact amounts', () => {
    const s = fixture();
    s.wallets[0].openingBalance = 1000000;
    const e = tx({ id: 'e', amount: 80000 });
    s.transactions = [e, tx({ type: 'refund', refundOf: 'e', amount: 30000 })];
    expect(balances(s).get('a')).toBe(950000);
    expect(report(s, s.periods[0])).toMatchObject({ grossExpense: 80000, netExpense: 50000 });
    s.transactions[1].amount = 40000;
    expect(balances(s).get('a')).toBe(960000);
    s.transactions = [];
    expect(balances(s).get('a')).toBe(1000000);
  });
  it('BUD-022 Golden C', () => {
    const s = fixture();
    s.periods[0].flexibleLimit = 100000;
    s.transactions = [tx({ amount: 150000 })];
    expect(overview(s, s.periods[0], '2026-11-30')).toMatchObject({
      available: 0,
      flexibleRemaining: -50000,
    });
  });
  it('LED-003 Golden D', () => {
    const s = fixture();
    s.wallets[0].openingBalance = 1000000;
    s.wallets[1].openingBalance = 0;
    s.transactions = [tx({ type: 'transfer', toWalletId: 'b', amount: 200000 })];
    expect([...balances(s).values()]).toEqual([800000, 200000]);
    expect(report(s, s.periods[0])).toMatchObject({ grossIncome: 0, grossExpense: 0 });
  });
  it('TIME-002 TIME-003 Golden E', () => {
    expect(nextAnchor('2026-01-31', 31)).toBe('2026-02-28');
    expect(nextAnchor('2026-02-28', 31)).toBe('2026-03-31');
    expect(nextAnchor('2028-01-31', 31)).toBe('2028-02-29');
  });
  it('BUD-035 Golden F', () => {
    const s = fixture();
    s.wallets[0].openingBalance = 1000000;
    s.wallets[1].openingBalance = 0;
    s.reserves = [];
    s.obligations[0].plannedAmount = 500000;
    s.periods.push({
      id: 'dec',
      start: '2026-12-01',
      endExclusive: '2027-01-01',
      flexibleLimit: null,
    });
    const p = s.periods[1];
    expect(overview(s, p, '2026-12-02').available).toBe(500000);
    s.transactions = [
      tx({ amount: 500000, date: '2026-12-02', budgetClass: 'fixed', obligationId: 'rent' }),
    ];
    expect(overview(s, p, '2026-12-02')).toMatchObject({
      liquid: 500000,
      obligations: 0,
      available: 500000,
    });
  });
  it('BUD-005 BUD-006 REF-009 payment-period refund only', () => {
    const s = fixture();
    s.periods.push({
      id: 'dec',
      start: '2026-12-01',
      endExclusive: '2027-01-01',
      flexibleLimit: null,
    });
    s.transactions = [
      tx({ id: 'pay', amount: 3000000, budgetClass: 'fixed', obligationId: 'rent' }),
      tx({ type: 'refund', amount: 500000, refundOf: 'pay', budgetClass: 'fixed' }),
    ];
    expect(obligationPaid(s, 'rent')).toBe(2500000);
    s.transactions[1].date = '2026-12-01';
    expect(obligationPaid(s, 'rent')).toBe(3000000);
    expect(report(s, s.periods[1]).netExpense).toBe(-500000);
  });
  it('TIME-001 TIME-004 TIME-005 boundaries', () => {
    expect(periodFor('2026-02-28', 30)).toMatchObject({
      start: '2026-02-28',
      endExclusive: '2026-03-30',
    });
    expect(periodFor('2026-02-27', 29)).toMatchObject({
      start: '2026-01-29',
      endExclusive: '2026-02-28',
    });
  });
  it('initial fixture semantically valid', () =>
    expect(validate(fixture(), '2026-11-30')).toEqual(fixture()));
});
