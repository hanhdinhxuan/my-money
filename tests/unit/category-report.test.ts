import { it, expect } from 'vitest';
import { fixture, tx, now } from '../fixture';
import {
  supplementCategoryCatalog,
  categoryNameKey,
  categoryPath,
} from '../../src/domain/category-catalog';
import { selectReportRows, reportRowTotals } from '../../src/domain/report-query';
import { report } from '../../src/domain/finance';
import { validate } from '../../src/domain/validate';
import { emptySnapshot } from '../../src/domain/model';
it('SUB-012 empty catalog has 15 parents and ready child choices with a one-time marker', () => {
  const s = emptySnapshot();
  let n = 0;
  expect(supplementCategoryCatalog(s, () => String(++n)).categories).toBe(15);
  expect(s.categories.find((c) => c.name === 'Ăn uống')?.subcategories?.map((c) => c.name)).toEqual(
    ['Ăn sáng', 'Ăn trưa', 'Ăn tối', 'Cà phê', 'Ăn vặt'],
  );
  expect(s.categories.find((c) => c.name === 'Thu nhập')?.subcategories).toHaveLength(7);
  expect(supplementCategoryCatalog(s).categories).toBe(0);
  expect(categoryNameKey(' ĂN UỐNG ')).toBe('ăn uống');
});
it('SUB-013 supplementation preserves archived matches, custom children, ambiguous parent matches and existing order', () => {
  const s = fixture();
  s.settings = [];
  s.categories[0].subcategories = [
    { id: 'custom', name: 'Tự chọn', sortOrder: 70 },
    { id: 'hidden', name: 'CÀ PHÊ', sortOrder: 80, archivedAt: now },
  ];
  s.categories.push({ ...s.categories[0], id: 'duplicate' });
  s.categories[1].name = 'Hóa đơn';
  s.categories[1].type = 'expense';
  s.categories[1].archivedAt = now;
  const food = s.categories[0],
    copy = JSON.stringify(food);
  supplementCategoryCatalog(s);
  expect(JSON.stringify(food)).toBe(copy);
  expect(s.categories.filter((c) => c.name === 'Ăn uống')).toHaveLength(2);
  expect(s.categories[0]).toBe(food);
  expect(s.categories.filter((c) => c.name === 'Hóa đơn')).toHaveLength(1);
  expect(s.categories[1].archivedAt).toBe(now);
  const one = fixture();
  one.settings = [];
  one.categories[0].subcategories = [
    { id: 'custom', name: 'Tự chọn', sortOrder: 70 },
    { id: 'hidden', name: 'CÀ PHÊ', sortOrder: 80, archivedAt: now },
  ];
  supplementCategoryCatalog(one);
  const children = one.categories.find((c) => c.id === 'food')!.subcategories!;
  expect(children.filter((c) => categoryNameKey(c.name) === 'cà phê')).toHaveLength(1);
  expect(children.find((c) => c.id === 'hidden')?.archivedAt).toBe(now);
  expect(children.find((c) => c.name === 'Ăn sáng')?.sortOrder).toBe(81);
  expect(categoryPath(one, 'food', 'hidden')).toBe('Ăn uống › CÀ PHÊ');
  expect(categoryPath(one, 'missing')).toBe('');
  expect(categoryPath(one, 'food', 'missing')).toBe('Ăn uống');
});
it('SUB-014 already-complete unmarked catalog is only marked once and keeps parent identity', () => {
  const s = emptySnapshot();
  supplementCategoryCatalog(s);
  const records = [...s.categories];
  s.settings = [];
  expect(supplementCategoryCatalog(s)).toEqual({ categories: 0, subcategories: 0 });
  expect(s.categories.every((c, i) => c === records[i])).toBe(true);
});
it('DRILL-006 all metric, parent, child, necessity and period predicates partition independent amounts', () => {
  const s = fixture();
  s.transactions = [
    tx({ id: 'expense', amount: 100000 }),
    tx({ id: 'refund', type: 'refund', refundOf: 'expense', amount: 100000 }),
    tx({ id: 'income', type: 'income', amount: 500000 }),
    tx({ id: 'transfer', type: 'transfer', toWalletId: 'b', amount: 10000 }),
    tx({ id: 'adjust', type: 'adjustment', adjustmentSign: 1, amount: 10000 }),
  ];
  const p = s.periods[0];
  expect(reportRowTotals(selectReportRows(s, p, { metric: 'netExpense' }))).toEqual({
    grossIncome: 0,
    grossExpense: 100000,
    refunds: 100000,
    netExpense: 0,
  });
  expect(selectReportRows(s, p, { metric: 'income' }).map((t) => t.id)).toEqual(['income']);
  expect(selectReportRows(s, p, { metric: 'expense' }).map((t) => t.id)).toEqual(['expense']);
  expect(selectReportRows(s, p, { metric: 'refund' }).map((t) => t.id)).toEqual(['refund']);
  expect(selectReportRows(s, p, { metric: 'netExpense', categoryId: 'salary' })).toEqual([]);
  expect(selectReportRows(s, p, { metric: 'netExpense', subcategoryId: '' })).toHaveLength(2);
  expect(selectReportRows(s, p, { metric: 'netExpense', necessity: 'unknown' })).toEqual([]);
  expect(selectReportRows(s, p, { metric: 'netExpense', necessity: 'essential' })).toHaveLength(2);
  expect(
    selectReportRows(
      s,
      { ...p, start: '2026-12-01', endExclusive: '2027-01-01' },
      { metric: 'netExpense' },
    ),
  ).toEqual([]);
  expect(report(s, p)).toMatchObject({
    grossIncome: 500000,
    grossExpense: 100000,
    refunds: 100000,
    netExpense: 0,
    categories: { food: 0 },
  });
});
it('SUB-015 validation rejects catalog versions, duplicate child IDs and cross-parent child references', () => {
  const s = fixture();
  s.settings.find((x) => x.key === 'categoryCatalogVersion')!.value = 2;
  expect(() => validate(s, '2026-11-30')).toThrow('Phiên bản danh mục');
  s.settings[0].value = 1;
  s.categories[0].subcategories = [
    { id: 'a', name: 'Một', sortOrder: 0 },
    { id: 'a', name: 'Hai', sortOrder: 1 },
  ];
  expect(() => validate(s, '2026-11-30')).toThrow('ID mục con trùng');
  s.categories[0].subcategories = [{ id: 'a', name: 'Một', sortOrder: 0 }];
  s.transactions = [tx({ type: 'income', subcategoryId: 'a' })];
  expect(() => validate(s, '2026-11-30')).toThrow('Mục con không thuộc');
});
it('SUB-016 legacy parent without child fields is enriched and categorized refunds preserve their child', () => {
  const s = fixture();
  s.settings = [];
  const original = s.categories[0];
  supplementCategoryCatalog(s);
  const parent = s.categories.find((c) => c.id === 'food')!,
    child = parent.subcategories![0];
  expect(original.subcategories).toBeUndefined();
  expect(parent.id).toBe('food');
  s.transactions = [
    tx({ id: 'expense', subcategoryId: child.id, amount: 50000 }),
    tx({
      id: 'refund',
      type: 'refund',
      refundOf: 'expense',
      subcategoryId: child.id,
      amount: 20000,
    }),
  ];
  validate(s, '2026-11-30');
  expect(
    reportRowTotals(
      selectReportRows(s, s.periods[0], { metric: 'netExpense', subcategoryId: child.id }),
    ).netExpense,
  ).toBe(30000);
  expect(
    selectReportRows(s, s.periods[0], { metric: 'netExpense', subcategoryId: 'missing' }),
  ).toEqual([]);
  s.transactions[1] = {
    ...s.transactions[1],
    subcategoryId: parent.subcategories![1].id,
  } as (typeof s.transactions)[number];
  expect(() => validate(s, '2026-11-30')).toThrow('kế thừa');
});
