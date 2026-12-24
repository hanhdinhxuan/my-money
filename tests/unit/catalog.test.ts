import { it, expect } from 'vitest';
import cases from '../fixtures/test-cases.json';
import { fixture, tx, now } from '../fixture';
import {
  balances,
  report,
  overview,
  obligationPaid,
  reserveFulfilled,
} from '../../src/domain/finance';
import { validate } from '../../src/domain/validate';
import {
  periodFor,
  validDate,
  sum,
  emptySnapshot,
  daysBetween,
  localDay,
  setSetting,
} from '../../src/domain/model';
import { materialize } from '../../src/application/commands';
import { exportJSON, parseBackup, exportCSV, csvText } from '../../src/infrastructure/backup';
function basic() {
  const s = fixture();
  s.wallets[0].openingBalance = 1000000;
  s.wallets[1].openingBalance = 0;
  s.wallets[1].protected = false;
  s.obligations = [];
  s.reserves = [];
  s.periods[0].flexibleLimit = null;
  return s;
}
function transfer(amount = 200000) {
  return tx({
    type: 'transfer',
    toWalletId: 'b',
    amount,
    categoryId: undefined,
    budgetClass: undefined,
    necessity: undefined,
  }) as Extract<ReturnType<typeof tx>, { type: 'transfer' }>;
}
function income(amount = 200000) {
  return tx({
    type: 'income',
    amount,
    categoryId: 'salary',
    budgetClass: undefined,
    necessity: undefined,
  });
}
for (const c of cases.filter((c) => c.id.startsWith('LED-')))
  it(c.id + ' ' + c.action, () => {
    const s = basic(),
      n = Number(c.id.slice(-3));
    const expected = [
      950000, 1200000, 800000, 920000, 1000000, 1000000, 700000, 1200000, 1000000, 1000000, 950000,
      -100000, -50000, 1000000, 1025000, 975000, 1000000, 999999, 0, 950000, 900000,
    ][n - 1];
    switch (n) {
      case 1:
        s.transactions = [tx({})];
        break;
      case 2:
        s.transactions = [income()];
        break;
      case 3:
        s.transactions = [transfer()];
        expect(balances(s).get('b')).toBe(200000);
        expect(report(s, s.periods[0])).toMatchObject({ grossExpense: 0, grossIncome: 0 });
        break;
      case 4:
        s.transactions = [tx({ amount: 80000 })];
        expect(report(s, s.periods[0]).grossExpense).toBe(80000);
        break;
      case 5:
      case 6:
      case 9:
      case 17:
        s.transactions = [];
        break;
      case 7:
        s.transactions = [transfer(300000)];
        expect(balances(s).get('b')).toBe(300000);
        break;
      case 8:
        s.transactions = [{ ...transfer(), walletId: 'b', toWalletId: 'a' }];
        expect(balances(s).get('b')).toBe(-200000);
        break;
      case 10:
        s.transactions = [tx({ walletId: 'b' })];
        expect(balances(s).get('b')).toBe(-50000);
        expect(report(s, s.periods[0]).grossExpense).toBe(50000);
        break;
      case 11:
        s.transactions = [tx({ date: '2026-10-01' })];
        materialize(s, '2026-11-30', '2026-10-01');
        expect(report(s, s.periods.at(-1)!).grossExpense).toBe(0);
        expect(report(s, s.periods[0]).grossExpense).toBe(50000);
        break;
      case 12:
        s.transactions = [tx({ amount: 1100000 })];
        break;
      case 13:
        s.wallets[0].openingBalance = -50000;
        break;
      case 14:
        expect(report(s, s.periods[0]).grossIncome).toBe(0);
        break;
      case 15:
      case 16:
        s.transactions = [
          tx({
            type: 'adjustment',
            categoryId: undefined,
            budgetClass: undefined,
            necessity: undefined,
            amount: 25000,
            adjustmentSign: n === 15 ? 1 : -1,
          }),
        ];
        expect(report(s, s.periods[0])).toMatchObject({ grossIncome: 0, grossExpense: 0 });
        break;
      case 18:
        s.transactions = [tx({ amount: 1 })];
        break;
      case 19:
        s.transactions = [tx({ amount: 1000000 })];
        break;
      case 20:
        s.transactions = [tx({ note: 'Đã sửa' })];
        expect(report(s, s.periods[0]).grossExpense).toBe(50000);
        break;
      case 21:
        s.transactions = [tx({}), tx({})];
        expect(s.transactions[0].operationId).not.toBe(s.transactions[1].operationId);
        break;
      default:
        throw new Error('Missing LED case');
    }
    expect(balances(s).get('a')).toBe(expected);
    if (n === 13) expect(report(s, s.periods[0]).grossIncome).toBe(0);
  });
for (const c of cases.filter((c) => c.id.startsWith('REF-')))
  it(c.id + ' ' + c.action, () => {
    const s = basic(),
      n = Number(c.id.slice(-3));
    s.transactions = [tx({ id: 'original', amount: 100000, date: '2026-11-10' })];
    const refund = (amount = 30000) => tx({ type: 'refund', refundOf: 'original', amount });
    let invalid = false;
    switch (n) {
      case 1:
        s.transactions.push(refund());
        expect(report(s, s.periods[0])).toMatchObject({
          grossExpense: 100000,
          refunds: 30000,
          netExpense: 70000,
        });
        expect(balances(s).get('a')).toBe(930000);
        break;
      case 2:
        s.transactions.push(refund(100000));
        expect(balances(s).get('a')).toBe(1000000);
        break;
      case 3:
        s.transactions.push(refund(), refund(70000));
        expect(balances(s).get('a')).toBe(1000000);
        break;
      case 4:
        s.transactions.push(refund(), refund(71000));
        invalid = true;
        break;
      case 5:
        s.transactions.push(refund(101000));
        invalid = true;
        break;
      case 6:
        s.transactions.push({ ...refund(), date: '2026-11-09' });
        invalid = true;
        break;
      case 7:
        s.transactions.push({ ...refund(), walletId: 'b' });
        expect([...balances(s).values()]).toEqual([900000, 30000]);
        break;
      case 8:
        s.wallets[1].protected = true;
        s.transactions.push({ ...refund(), walletId: 'b' });
        expect(overview(s, s.periods[0], '2026-11-30').liquid).toBe(900000);
        break;
      case 9:
        s.periods.push({
          id: 'dec',
          start: '2026-12-01',
          endExclusive: '2027-01-01',
          flexibleLimit: null,
        });
        s.transactions.push({ ...refund(), date: '2026-12-01' });
        expect(report(s, s.periods[0]).netExpense).toBe(100000);
        expect(report(s, s.periods[1])).toMatchObject({ refunds: 30000, netExpense: -30000 });
        break;
      case 10:
        s.transactions.push(refund());
        s.transactions = s.transactions.filter((t) => t.id !== 'original');
        invalid = true;
        break;
      case 11:
        s.transactions[0].amount = 20000;
        s.transactions.push(refund());
        invalid = true;
        break;
      case 12:
        s.transactions.push(refund());
        if (s.transactions[0].type === 'expense') s.transactions[0].budgetClass = 'fixed';
        invalid = true;
        break;
      case 13:
        s.transactions[0].date = '2026-11-30';
        s.transactions.push({ ...refund(), date: '2026-11-20' });
        invalid = true;
        break;
      case 14:
        s.transactions.push(refund(40000));
        expect(balances(s).get('a')).toBe(940000);
        expect(report(s, s.periods[0]).netExpense).toBe(60000);
        break;
      case 15:
        expect(balances(s).get('a')).toBe(900000);
        break;
      case 16:
        s.transactions[0] = income();
        s.transactions.push(refund());
        invalid = true;
        break;
      default:
        throw new Error('Missing REF case');
    }
    if (invalid) expect(() => validate(s, '2026-12-02')).toThrow();
    else expect(validate(s, '2026-12-02')).toBeDefined();
  });
for (const c of cases.filter((c) => c.id.startsWith('BUD-')))
  it(c.id + ' ' + c.action, () => {
    const s = fixture(),
      p = s.periods[0],
      n = Number(c.id.slice(-3));
    const pay = (amount = 3000000) =>
      tx({ id: 'payment', amount, budgetClass: 'fixed', obligationId: 'rent' });
    const reserve = (amount = 1000000) => ({ ...transfer(amount), reserveId: 'reserve' });
    let invalid = false;
    let expected: Record<string, unknown> = {};
    switch (n) {
      case 1:
        expected = { available: 4000000, assets: 48000000, flexibleRemaining: 4500000 };
        break;
      case 2:
        s.transactions = [pay()];
        expected = { liquid: 5000000, obligations: 0, available: 4000000 };
        break;
      case 3:
        s.transactions = [pay(1000000)];
        expected = { liquid: 7000000, obligations: 2000000, available: 4000000 };
        break;
      case 4:
        s.transactions = [pay(3200000)];
        expect(obligationPaid(s, 'rent') - 3000000).toBe(200000);
        expected = { available: 3800000, obligations: 0 };
        break;
      case 5:
      case 6:
        s.transactions = [
          pay(),
          tx({
            type: 'refund',
            refundOf: 'payment',
            amount: 500000,
            budgetClass: 'fixed',
            date: n === 5 ? '2026-11-30' : '2026-12-01',
          }),
        ];
        if (n === 6) {
          s.periods.push({
            id: 'dec',
            start: '2026-12-01',
            endExclusive: '2027-01-01',
            flexibleLimit: null,
          });
          expect(obligationPaid(s, 'rent')).toBe(3000000);
          expect(report(s, s.periods[1]).refunds).toBe(500000);
        } else expected = { liquid: 5500000, obligations: 500000, available: 4000000 };
        break;
      case 7:
        expected = { liquid: 8000000, obligations: 3000000, available: 4000000 };
        break;
      case 8:
        s.transactions = [pay()];
        s.obligations = [];
        invalid = true;
        break;
      case 9:
        s.transactions = [tx({ amount: 1000000, budgetClass: 'fixed' })];
        expected = { obligations: 3000000, available: 3000000 };
        break;
      case 10:
        s.obligations[0].waivedAt = now;
        s.obligations[0].waiverReason = 'Được miễn';
        expected = { obligations: 0, available: 4500000, grossIncome: 0 };
        break;
      case 11:
        s.periods.push({
          id: 'dec',
          start: '2026-12-01',
          endExclusive: '2027-01-01',
          flexibleLimit: null,
        });
        s.obligations.push({
          id: 'future',
          periodId: 'dec',
          name: 'Tương lai',
          plannedAmount: 2000000,
          dueDate: '2026-12-05',
        });
        expected = { available: 4000000 };
        break;
      case 12:
        s.transactions = [reserve()];
        expected = { liquid: 7000000, protectedBalance: 41000000, reserves: 0, available: 4000000 };
        break;
      case 13:
        s.transactions = [reserve(400000)];
        expected = { reserves: 600000, available: 4000000 };
        break;
      case 14:
        s.transactions = [reserve(1200000)];
        expect(reserveFulfilled(s, 'reserve')).toBe(1200000);
        expected = { reserves: 0, available: 3800000 };
        break;
      case 15:
        s.transactions = [transfer(1000000)];
        expected = { reserves: 1000000, available: 3000000 };
        break;
      case 16:
        expected = { liquid: 8000000, protectedBalance: 40000000, reserves: 1000000 };
        break;
      case 17:
        s.transactions = [reserve(500000)];
        expected = { liquid: 7500000, reserves: 500000, available: 4000000 };
        break;
      case 18:
        s.transactions = [{ ...reserve(), walletId: 'b', toWalletId: 'a' }];
        invalid = true;
        break;
      case 19:
        s.transactions = [{ ...reserve(), date: '2026-12-01' }];
        invalid = true;
        break;
      case 20:
        s.transactions = [reserve(), { ...transfer(500000), walletId: 'b', toWalletId: 'a' }];
        expect(reserveFulfilled(s, 'reserve')).toBe(1000000);
        expected = { reserves: 0 };
        break;
      case 21:
        s.transactions = [pay(), reserve(), tx({})];
        expected = {
          liquid: 3950000,
          assets: 44950000,
          flexibleRemaining: 4450000,
          available: 3950000,
        };
        break;
      case 22:
        p.flexibleLimit = 100000;
        s.transactions = [tx({ amount: 150000 })];
        expected = { flexibleRemaining: -50000, available: 0 };
        break;
      case 23:
        p.flexibleLimit = null;
        expected = { available: 4000000, dailySuggestion: null };
        break;
      case 24:
        p.flexibleLimit = 0;
        expected = { available: 0 };
        break;
      case 25:
        p.flexibleLimit = 2000000;
        expected = { available: 2000000 };
        break;
      case 26:
        s.categoryCaps = [{ id: 'cap', periodId: p.id, categoryId: 'food', limit: 100000 }];
        expected = { available: 4000000 };
        break;
      case 27:
        s.transactions = [tx({ amount: 100000, budgetClass: 'fixed' })];
        expected = { liquid: 7900000, flexibleRemaining: 4500000, available: 3900000 };
        break;
      case 28:
        s.transactions = [
          tx({ id: 'exp', amount: 100000 }),
          tx({ type: 'refund', refundOf: 'exp', amount: 50000 }),
        ];
        expected = { liquid: 7950000, flexibleSpend: 50000, available: 3950000 };
        break;
      case 29:
        s.wallets[0].openingBalance = 2000000;
        expected = { available: 0, cashAfterCommitments: -2000000 };
        break;
      case 30:
        expected = { dailySuggestion: 4000000 };
        break;
      case 31:
        expect(overview(s, p, '2026-11-28').dailySuggestion).toBe(1333333);
        break;
      case 32:
        expect(overview(s, p, '2026-12-02')).toMatchObject({
          available: null,
          dailySuggestion: null,
        });
        break;
      case 33:
        expected = { liquid: 8000000, available: 4000000 };
        expect(() => validate({ ...s, transactions: [income(15000000)] }, '2026-11-29')).toThrow();
        break;
      case 34:
        s.periods.push({
          id: 'dec',
          start: '2026-12-01',
          endExclusive: '2027-01-01',
          flexibleLimit: null,
        });
        expect(overview(s, s.periods[1], '2026-12-02')).toMatchObject({
          reserves: 0,
          obligations: 3000000,
        });
        break;
      case 35:
        s.wallets[0].openingBalance = 1000000;
        s.obligations[0].plannedAmount = 500000;
        s.reserves = [];
        s.periods.push({
          id: 'dec',
          start: '2026-12-01',
          endExclusive: '2027-01-01',
          flexibleLimit: null,
        });
        expect(overview(s, s.periods[1], '2026-12-02').available).toBe(500000);
        s.transactions = [{ ...pay(500000), date: '2026-12-02' }];
        expect(overview(s, s.periods[1], '2026-12-02')).toMatchObject({
          liquid: 500000,
          obligations: 0,
          available: 500000,
        });
        break;
      default:
        throw new Error('Missing BUD case');
    }
    if (invalid) expect(() => validate(s, '2026-12-02')).toThrow();
    else {
      expect(overview(s, p, '2026-11-30')).toMatchObject(expected);
      expect(validate(s, '2026-12-02')).toBeDefined();
    }
  });
it('EXT-0001 REG-0001 Backdating across ten missing months remains contiguous', () => {
  const s = basic();
  materialize(s, '2026-11-30', '2026-01-01');
  expect(s.periods).toHaveLength(11);
  expect(s.periods.map((p) => p.start)).toEqual(
    Array.from({ length: 11 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}-01`),
  );
  expect(validate(s, '2026-11-30')).toBeDefined();
});
it('TIME-006 TIME-007 local calendar and rollover', () => {
  expect(periodFor('2026-12-31').endExclusive).toBe('2027-01-01');
  expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
  expect(localDay(new Date(2026, 10, 30, 23, 59))).toBe('2026-11-30');
  expect(localDay(new Date(2026, 11, 1, 0, 0))).toBe('2026-12-01');
});
it('TIME-008 TIME-009 TIME-010 TIME-011 contiguous transition/skipped periods', () => {
  const s = basic();
  setSetting(s, 'pendingCycle', { day: 15, effectiveOn: '2026-12-01' });
  materialize(s, '2027-03-20');
  expect(s.periods.slice(0, 3).map((p) => [p.start, p.endExclusive])).toEqual([
    ['2026-11-01', '2026-12-01'],
    ['2026-12-01', '2026-12-15'],
    ['2026-12-15', '2027-01-15'],
  ]);
  const n = s.periods.length;
  materialize(s, '2027-03-20');
  expect(s.periods).toHaveLength(n);
  const q = basic();
  q.periods = [periodFor('2026-11-20', 15)];
  setSetting(q, 'cycleDay', 15);
  setSetting(q, 'pendingCycle', { day: 1, effectiveOn: '2026-12-15' });
  materialize(q, '2027-01-01');
  expect(q.periods[1]).toMatchObject({ start: '2026-12-15', endExclusive: '2027-01-01' });
});
it('TIME-012 TIME-013 TIME-014 TIME-015 recurring clamp, uniqueness and future edits', () => {
  const s = basic();
  s.templates = [{ id: 't', name: 'Rent', defaultAmount: 100000, dayOfMonth: 31, active: true }];
  materialize(s, '2027-02-28');
  const feb = s.obligations.find((o) => o.periodId === '2027-02-01')!;
  expect(feb.dueDate).toBe('2027-02-28');
  expect(s.transactions).toHaveLength(0);
  const n = s.obligations.length;
  materialize(s, '2027-02-28');
  expect(s.obligations).toHaveLength(n);
  s.templates[0].defaultAmount = 200000;
  materialize(s, '2027-03-01');
  expect(feb.plannedAmount).toBe(100000);
  expect(s.obligations.find((o) => o.periodId === '2027-03-01')?.plannedAmount).toBe(200000);
  s.templates[0].active = false;
  materialize(s, '2027-04-01');
  expect(s.obligations.some((o) => o.periodId === '2027-04-01')).toBe(false);
});
it('strict dates and safe arithmetic boundaries', () => {
  for (const d of [
    '2026-02-30',
    '2026-11-31',
    '2026-13-01',
    '2026-00-01',
    '2026-01-00',
    '26-01-01',
    '1899-01-01',
  ])
    expect(validDate(d)).toBe(false);
  expect(validDate('2028-02-29')).toBe(true);
  expect(() => sum([Number.MAX_SAFE_INTEGER, 1])).toThrow();
  expect(() => sum([NaN])).toThrow();
  expect(emptySnapshot().transactions).toEqual([]);
});
it('DATA-043 DATA-044 SEC-001 SEC-002 SEC-003 SEC-008 safe local exports', () => {
  const s = basic();
  s.transactions = [tx({ note: 'Cà phê, "ngon"\nxuống dòng' })];
  const csv = exportCSV(s);
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  expect(csv).toContain('"Cà phê, ""ngon""\nxuống dòng"');
  for (const text of ['=1', '+2', '-3', '@SUM(1)', ' \t=1', '\r+1'])
    expect(csvText(text)).toContain("'");
  expect(csv).toContain(',50000,');
  const restored = parseBackup(exportJSON(s, new Date(now)), '2026-11-30');
  expect(restored).toEqual(s);
  expect(() => parseBackup('{"__proto__":{}}', '2026-11-30')).toThrow();
  expect({}.toString).toBe(Object.prototype.toString);
});
