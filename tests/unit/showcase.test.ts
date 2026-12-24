import { describe, expect, it } from 'vitest';
import { showcaseReport, wholePercents, showcaseCategories } from '../../src/domain/showcase';
import { fixture, tx } from '../fixture';

const today = '2026-11-30';
function ledger() {
  const s = fixture();
  const category = (id: string, name: string) => ({ ...s.categories[0], id, name, sortOrder: 9 });
  s.categories.push(
    category('move', 'Di chuyển'),
    category('health', 'Sức khỏe'),
    category('debt', 'Trả nợ bạn A'),
  );
  s.transactions = [
    tx({ id: 'a1', amount: 500_000, date: '2026-11-02', note: 'Bí mật' }),
    tx({ id: 'a2', amount: 300_000, date: '2026-11-10', categoryId: 'move' }),
    tx({ id: 'a3', amount: 100_000, date: '2026-11-10', categoryId: 'health' }),
    tx({ id: 'a4', amount: 100_000, date: '2026-11-30', categoryId: 'debt' }),
    tx({ id: 'a5', amount: 77_000_000, type: 'income' }),
    tx({ id: 'a6', amount: 9_000_000, date: '2026-10-31' }),
  ];
  return s;
}
describe('showcase projection', () => {
  it('keeps the real net total and only proportions of public categories', () => {
    const s = ledger(),
      r = showcaseReport(s, s.periods[0], today);
    expect(r.total).toBe(1_000_000);
    expect(r.shares).toEqual([
      { name: 'Ăn uống', percent: 50, other: false },
      { name: 'Di chuyển', percent: 30, other: false },
      { name: 'Khác', percent: 20, other: true },
    ]);
    expect(r).toMatchObject({
      elapsedDays: 30,
      totalDays: 30,
      isCurrent: true,
      dailyAverage: 33_333,
      hasRefunds: false,
    });
  });
  it('carries no private name, note, wallet, income or per-item amount', () => {
    const s = ledger(),
      text = JSON.stringify(showcaseReport(s, s.periods[0], today));
    for (const secret of [
      'bạn A',
      'Sức khỏe',
      'Bí mật',
      'Ngân hàng',
      'Tiết kiệm',
      'Tiền nhà',
      'Dự phòng',
      '77000000',
      '500000',
      '300000',
      '100000',
      '4500000',
      '8000000',
      '40000000',
    ])
      expect(text).not.toMatch(new RegExp('(?<!\\d)' + secret + '(?!\\d)'));
  });
  it('groups spending by weekday and by week, and marks weeks still ahead', () => {
    const s = ledger(),
      r = showcaseReport(s, s.periods[0], '2026-11-12');
    expect(r.weekdays.map((b) => b.height)).toEqual([100, 67, 0, 0, 0, 0, 0]); // Mondays 2 and 30, Tuesday 10
    expect(r.weeks.map((b) => [b.label, b.percent, b.future])).toEqual([
      ['1–7', 50, false],
      ['8–14', 40, false],
      ['15–21', 0, true],
      ['22–28', 0, true],
      ['29–30', 10, true],
    ]);
  });
  it('nets refunds and withholds the split when a category is net negative', () => {
    const s = ledger();
    s.transactions.push(
      tx({ id: 'r1', type: 'refund', refundOf: 'a6', amount: 600_000, date: '2026-11-20' }),
    );
    const r = showcaseReport(s, s.periods[0], today);
    expect(r.total).toBe(400_000);
    expect(r.hasRefunds).toBe(true);
    expect(r.shares).toEqual([]);
  });
  it('handles an empty period without NaN', () => {
    const s = fixture(),
      r = showcaseReport(s, s.periods[0], '2026-10-01');
    expect(r).toMatchObject({ total: 0, dailyAverage: 0, elapsedDays: 0, shares: [] });
    expect(r.weekdays.every((b) => b.height === 0)).toBe(true);
  });
  it('does not alter the ledger', () => {
    const s = ledger(),
      before = structuredClone(s);
    showcaseReport(s, s.periods[0], today);
    expect(s).toEqual(before);
  });
  it('rounds to whole percentages adding to 100', () => {
    expect(wholePercents([1, 1, 1])).toEqual([34, 33, 33]);
    expect(wholePercents([0, 0])).toEqual([0, 0]);
  });
  it('folds categories below one percent and beyond six into Khác', () => {
    const s = fixture();
    const names = showcaseCategories.map((c) => c.name).slice(0, 8);
    s.categories = names.map((name, i) => ({ ...s.categories[0], id: 'c' + i, name }));
    s.transactions = names.map((_, i) =>
      tx({ id: 't' + i, categoryId: 'c' + i, amount: i === 7 ? 1 : 1000 }),
    );
    const r = showcaseReport(s, s.periods[0], today);
    expect(r.shares).toHaveLength(7);
    expect(r.shares.at(-1)).toMatchObject({ name: 'Khác', other: true });
    expect(r.shares.reduce((n, x) => n + x.percent, 0)).toBe(100);
  });
});
