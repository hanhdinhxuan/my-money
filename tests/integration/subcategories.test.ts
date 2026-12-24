import 'fake-indexeddb/auto';
import { it, expect, afterEach } from 'vitest';
import { MoneyDB } from '../../src/infrastructure/db';
import { Commands } from '../../src/application/commands';
import { validate } from '../../src/domain/validate';
import { supplementCategoryCatalog } from '../../src/domain/category-catalog';
import { selectReportRows, reportRowTotals } from '../../src/domain/report-query';
import { exportJSON, parseBackup, exportCSV } from '../../src/infrastructure/backup';
import { fixture, tx, payload, clock, now } from '../fixture';
const databases: MoneyDB[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) {
    db.close();
    await db.delete();
  }
});
function categorized() {
  const s = fixture();
  s.categories[0].subcategories = [
    { id: 'lunch', name: 'Ăn trưa', sortOrder: 0 },
    { id: 'coffee', name: 'Cà phê', sortOrder: 1 },
  ];
  return s;
}
it('SUB-001 catalog supplementation is atomic in intent, additive, immutable and runs once', () => {
  const s = fixture();
  s.settings = s.settings.filter((x) => x.key !== 'categoryCatalogVersion');
  s.categories.push({ ...s.categories[0], id: 'hidden', name: 'Hóa đơn', archivedAt: now });
  s.transactions = [tx({ id: 'original' })];
  const original = s.categories[0],
    ledger = JSON.stringify(s.transactions);
  const added = supplementCategoryCatalog(s);
  expect(added.categories).toBe(13);
  expect(s.categories.find((c) => c.id === 'food')?.subcategories?.map((x) => x.name)).toEqual([
    'Ăn sáng',
    'Ăn trưa',
    'Ăn tối',
    'Cà phê',
    'Ăn vặt',
  ]);
  expect(original.subcategories).toBeUndefined();
  expect(JSON.stringify(s.transactions)).toBe(ledger);
  expect(s.categories.filter((c) => c.name === 'Hóa đơn')).toHaveLength(1);
  expect(s.categories.find((c) => c.id === 'hidden')?.subcategories).toBeUndefined();
  const after = JSON.stringify(s);
  expect(supplementCategoryCatalog(s)).toEqual({ categories: 0, subcategories: 0 });
  expect(JSON.stringify(s)).toBe(after);
});
it('SUB-002 wrong parents, duplicate names and mismatched refund children are rejected', () => {
  const s = categorized();
  s.transactions = [tx({ id: 'food-expense', subcategoryId: 'lunch' })];
  expect(validate(s, '2026-11-30').transactions).toHaveLength(1);
  s.transactions.push(tx({ id: 'bad', subcategoryId: 'missing' }));
  expect(() => validate(s, '2026-11-30')).toThrow('Mục con');
  s.transactions.pop();
  s.transactions.push(tx({ type: 'refund', refundOf: 'food-expense', subcategoryId: 'coffee' }));
  expect(() => validate(s, '2026-11-30')).toThrow('kế thừa');
  s.transactions.pop();
  s.categories[0].subcategories!.push({ id: 'duplicate', name: ' ĂN TRƯA ', sortOrder: 2 });
  expect(() => validate(s, '2026-11-30')).toThrow('Tên mục con trùng');
});
it('SUB-003 archived child cannot be selected new; existing edits/refunds remain valid and retries stay exact', async () => {
  const db = new MoneyDB('children-' + crypto.randomUUID());
  databases.push(db);
  const c = new Commands(db, clock),
    s = categorized();
  s.categories[0].subcategories![0].archivedAt = now;
  const expense = tx({ id: 'old', subcategoryId: 'lunch' });
  s.transactions = [expense];
  await c.replace(s);
  await expect(c.saveTransaction(payload(tx({ subcategoryId: 'lunch' })), 'new')).rejects.toThrow(
    'đang hoạt động',
  );
  const refund = payload(
    tx({ type: 'refund', refundOf: 'old', subcategoryId: 'lunch', amount: 10000 }),
  );
  const id = await c.saveTransaction(refund, 'refund');
  expect(await c.saveTransaction(refund, 'refund')).toBe(id);
  await expect(
    c.saveTransaction({ ...payload(expense), subcategoryId: 'coffee' }, 'edit', {
      id: 'old',
      revision: 1,
    }),
  ).rejects.toThrow('hoàn tiền');
  expect((await db.snapshot()).transactions).toHaveLength(2);
});
it('DRILL-001 independent 60k+40k−20k fixture yields exact parent and coffee contributing rows', () => {
  const s = categorized();
  s.transactions = [
    tx({ id: 'lunch', amount: 60000, subcategoryId: 'lunch' }),
    tx({ id: 'coffee', amount: 40000, subcategoryId: 'coffee' }),
    tx({
      id: 'refund',
      type: 'refund',
      refundOf: 'coffee',
      amount: 20000,
      subcategoryId: 'coffee',
    }),
    tx({ id: 'income', type: 'income', amount: 500000 }),
    tx({ id: 'transfer', type: 'transfer', toWalletId: 'b', amount: 1000000 }),
    tx({ id: 'adjustment', type: 'adjustment', adjustmentSign: 1, amount: 10000 }),
  ];
  const rows = selectReportRows(s, s.periods[0], { metric: 'netExpense', categoryId: 'food' });
  expect(rows.map((t) => t.id)).toEqual(['lunch', 'coffee', 'refund']);
  expect(reportRowTotals(rows)).toEqual({
    grossIncome: 0,
    grossExpense: 100000,
    refunds: 20000,
    netExpense: 80000,
  });
  const coffee = selectReportRows(s, s.periods[0], {
    metric: 'netExpense',
    categoryId: 'food',
    subcategoryId: 'coffee',
  });
  expect(coffee.map((t) => t.id)).toEqual(['coffee', 'refund']);
  expect(reportRowTotals(coffee).netExpense).toBe(20000);
  expect(selectReportRows(s, s.periods[0], { metric: 'expense' }).map((t) => t.id)).toEqual([
    'lunch',
    'coffee',
  ]);
});
it('DRILL-002 refund-only current period remains negative; previous expense is not pulled into the list', () => {
  const s = categorized();
  s.periods.unshift({
    id: 'oct',
    start: '2026-10-01',
    endExclusive: '2026-11-01',
    flexibleLimit: null,
  });
  s.transactions = [
    tx({ id: 'old', date: '2026-10-31', amount: 100000, subcategoryId: 'coffee' }),
    tx({ id: 'refund', type: 'refund', refundOf: 'old', amount: 30000, subcategoryId: 'coffee' }),
  ];
  validate(s, '2026-11-30');
  const rows = selectReportRows(s, s.periods[1], { metric: 'netExpense', categoryId: 'food' });
  expect(rows.map((t) => t.id)).toEqual(['refund']);
  expect(reportRowTotals(rows).netExpense).toBe(-30000);
});
it('SUB-004 v4 roundtrip retains children, archive state and CSV child column; legacy v3 remains readable', () => {
  const s = categorized();
  s.transactions = [tx({ subcategoryId: 'coffee', note: 'Không thay ghi chú' })];
  const raw = exportJSON(s, new Date(now));
  expect(JSON.parse(raw).version).toBe(4);
  expect(parseBackup(raw, '2026-11-30')).toEqual(s);
  const legacy = JSON.parse(raw);
  legacy.version = 3;
  expect(parseBackup(JSON.stringify(legacy), '2026-11-30')).toEqual(s);
  expect(exportCSV(s)).toContain('Danh mục con');
  expect(exportCSV(s)).toContain('"Cà phê"');
});
it('SUB-011 failed catalog write rolls every store back and retry supplements once', async () => {
  const s = fixture();
  s.settings = s.settings.filter((x) => x.key !== 'categoryCatalogVersion');
  const db = new MoneyDB('catalog-rollback-' + crypto.randomUUID());
  databases.push(db);
  const c = new Commands(db, clock);
  await c.replace(s);
  const before = await db.snapshot();
  const fail = () => {
    throw new Error('Synthetic catalog storage failure');
  };
  db.table('categories').hook('creating', fail);
  await expect(c.ensureCategoryCatalog()).rejects.toThrow('Synthetic');
  expect(await db.snapshot()).toEqual(before);
  db.table('categories').hook('creating').unsubscribe(fail);
  await c.ensureCategoryCatalog();
  const after = await db.snapshot();
  expect(after.transactions).toEqual(before.transactions);
  expect(after.categories).toHaveLength(16);
  await c.ensureCategoryCatalog();
  expect(await db.snapshot()).toEqual(after);
});
