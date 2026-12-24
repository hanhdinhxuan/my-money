import { it, expect } from 'vitest';
import fc from 'fast-check';
import { fixture, tx } from '../fixture';
import { balances, overview, report } from '../../src/domain/finance';
import { periodFor, nextAnchor } from '../../src/domain/model';
import { validate } from '../../src/domain/validate';
import { exportJSON, parseBackup } from '../../src/infrastructure/backup';
const opts = { numRuns: 1000, seed: 20261130 };
const amount = fc.oneof(
  fc.constantFrom(1, 2, 999999999999, 1000000000000),
  fc.integer({ min: 1, max: 1000000000000 }),
);
it('PROP-001 transfer conservation across boundary-biased amounts', () =>
  fc.assert(
    fc.property(amount, fc.boolean(), (n, reverse) => {
      const s = fixture();
      const before = 48000000;
      s.transactions = [
        tx({
          type: 'transfer',
          walletId: reverse ? 'b' : 'a',
          toWalletId: reverse ? 'a' : 'b',
          amount: n,
        }),
      ];
      expect([...balances(s).values()].reduce((a, b) => a + b, 0)).toBe(before);
    }),
    opts,
  ));
it('PROP-002 PROP-003 add-delete inverse and edit equivalence', () =>
  fc.assert(
    fc.property(amount, amount, (a, b) => {
      const s = fixture();
      const original = [...balances(s)];
      s.transactions = [tx({ amount: a })];
      s.transactions[0].amount = b;
      expect(balances(s).get('a')).toBe(8000000 - b);
      s.transactions = [];
      expect([...balances(s)]).toEqual(original);
      expect(report(s, s.periods[0]).grossExpense).toBe(0);
    }),
    opts,
  ));
it('PROP-004 bounded refunds reject invalid snapshots', () =>
  fc.assert(
    fc.property(amount, amount, (a, b) => {
      const s = fixture();
      s.transactions = [
        tx({ id: 'e', amount: a }),
        tx({ type: 'refund', refundOf: 'e', amount: b }),
      ];
      if (b > a) expect(() => validate(s, '2026-11-30')).toThrow();
      else {
        expect(validate(s, '2026-11-30')).toBeDefined();
        expect(report(s, s.periods[0]).netExpense).toBe(a - b);
      }
    }),
    opts,
  ));
it('PROP-008 exact available clamps', () =>
  fc.assert(
    fc.property(
      fc.integer({ min: -1000000000, max: 1000000000 }),
      fc.option(fc.integer({ min: 0, max: 1000000000 }), { nil: null }),
      amount,
      amount,
      amount,
      (liquid, cap, spent, obligation, reserve) => {
        const s = fixture();
        s.wallets[0].openingBalance = liquid;
        s.periods[0].flexibleLimit = cap;
        s.obligations[0].plannedAmount = obligation;
        s.reserves[0].plannedAmount = reserve;
        s.transactions = [tx({ amount: spent })];
        const cash = liquid - spent - obligation - reserve;
        const expected = Math.max(0, cap === null ? cash : Math.min(cap - spent, cash));
        expect(overview(s, s.periods[0], '2026-11-30').available).toBe(expected);
      },
    ),
    opts,
  ));
it('PROP-009 periods contiguous across years and cycle anchors', () =>
  fc.assert(
    fc.property(
      fc.integer({ min: 2000, max: 2100 }),
      fc.integer({ min: 1, max: 12 }),
      fc.integer({ min: 1, max: 31 }),
      (year, month, day) => {
        const date = `${year}-${String(month).padStart(2, '0')}-15`;
        const p = periodFor(date, day);
        expect(p.start <= date && date < p.endExclusive).toBe(true);
        const next = periodFor(p.endExclusive, day);
        expect(next.start).toBe(p.endExclusive);
        expect(next.endExclusive).toBe(nextAnchor(next.start, day));
      },
    ),
    opts,
  ));
it('PROP-011 PROP-012 roundtrip and invalid backup mutation', () =>
  fc.assert(
    fc.property(amount, (n) => {
      const s = fixture();
      s.transactions = [tx({ amount: n })];
      expect(parseBackup(exportJSON(s, new Date('2026-11-30T00:00Z')), '2026-11-30')).toEqual(s);
      s.transactions[0].amount = 0;
      expect(() =>
        parseBackup(exportJSON(s, new Date('2026-11-30T00:00Z')), '2026-11-30'),
      ).toThrow();
    }),
    opts,
  ));
it('PROP-005 independent state model: 100 sequences × 30 commands, compare after every step', () =>
  fc.assert(
    fc.property(
      fc.array(
        fc.record({
          kind: fc.constantFrom('income', 'expense', 'transfer', 'adjustment', 'refund'),
          amount: fc.integer({ min: 1, max: 100000 }),
          reverse: fc.boolean(),
        }),
        { minLength: 30, maxLength: 30 },
      ),
      (actions) => {
        const s = fixture();
        let a = 8000000,
          b = 40000000,
          gross = 0,
          income = 0,
          refunds = 0;
        const expenses: { id: string; left: number }[] = [];
        for (const action of actions) {
          const n = action.amount,
            id = 'step-' + s.transactions.length;
          switch (action.kind) {
            case 'income':
              s.transactions.push(tx({ id, type: 'income', categoryId: 'salary', amount: n }));
              a += n;
              income += n;
              break;
            case 'expense':
              s.transactions.push(tx({ id, amount: n }));
              expenses.push({ id, left: n });
              a -= n;
              gross += n;
              break;
            case 'transfer':
              s.transactions.push(
                tx({
                  id,
                  type: 'transfer',
                  amount: n,
                  walletId: action.reverse ? 'b' : 'a',
                  toWalletId: action.reverse ? 'a' : 'b',
                }),
              );
              a += action.reverse ? n : -n;
              b += action.reverse ? -n : n;
              break;
            case 'adjustment':
              s.transactions.push(
                tx({ id, type: 'adjustment', amount: n, adjustmentSign: action.reverse ? -1 : 1 }),
              );
              a += action.reverse ? -n : n;
              break;
            case 'refund': {
              const e = expenses.find((e) => e.left > 0);
              if (!e) continue;
              const value = Math.min(n, e.left);
              e.left -= value;
              s.transactions.push(tx({ id, type: 'refund', refundOf: e.id, amount: value }));
              a += value;
              refunds += value;
              break;
            }
          }
          expect([...balances(s).values()]).toEqual([a, b]);
          expect(report(s, s.periods[0])).toMatchObject({
            grossIncome: income,
            grossExpense: gross,
            refunds,
            netExpense: gross - refunds,
          });
        }
      },
    ),
    { numRuns: 100, seed: 20261130 },
  ));
it('PROP-006 PROP-007 independent exact contribution/payment arithmetic', () =>
  fc.assert(
    fc.property(amount, amount, (planned, paid) => {
      const s = fixture();
      s.obligations[0].plannedAmount = planned;
      s.reserves[0].plannedAmount = planned;
      s.transactions = [
        tx({ amount: paid, budgetClass: 'fixed', obligationId: 'rent' }),
        tx({ type: 'transfer', toWalletId: 'b', amount: paid, reserveId: 'reserve' }),
      ];
      const result = overview(s, s.periods[0], '2026-11-30');
      expect(result.obligations).toBe(Math.max(0, planned - paid));
      expect(result.reserves).toBe(Math.max(0, planned - paid));
      expect(result.assets).toBe(48000000 - paid);
    }),
    opts,
  ));
