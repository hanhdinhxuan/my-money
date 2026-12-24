import 'fake-indexeddb/auto';
import { beforeEach, afterEach, it, expect } from 'vitest';
import cases from '../fixtures/test-cases.json';
import { fixture, tx, payload, clock, now } from '../fixture';
import { MoneyDB } from '../../src/infrastructure/db';
import { Commands } from '../../src/application/commands';
import { balances, report } from '../../src/domain/finance';
import { emptySnapshot, setting } from '../../src/domain/model';
import { exportJSON, parseBackup } from '../../src/infrastructure/backup';
let db: MoneyDB, c: Commands;
beforeEach(async () => {
  db = new MoneyDB('test-' + crypto.randomUUID());
  c = new Commands(db, clock);
  await c.replace(fixture());
});
afterEach(async () => {
  db.close();
  await db.delete();
});
for (const row of cases.filter((r) => r.id.startsWith('VAL-')))
  it(row.id + ' create and edit ' + row.action, async () => {
    const base = payload(tx({})),
      n = Number(row.id.slice(-3));
    const mutations: Record<number, Record<string, unknown>> = {
      1: { amount: 0 },
      2: { amount: -1 },
      3: { amount: 1.5 },
      4: { amount: NaN },
      5: { amount: Infinity },
      6: { amount: 1000000000001 },
      7: { amount: 1000000000000 },
      9: { date: '2026-02-30' },
      10: { date: '2026-11-31' },
      11: { date: '2026-12-01' },
      12: { date: '2025-12-31' },
      13: {},
      14: { type: 'transfer', toWalletId: 'a' },
      15: { walletId: 'missing' },
      16: { categoryId: 'missing' },
      17: { categoryId: 'salary' },
      18: {},
      19: {},
      20: { type: 'adjustment', amount: 0, adjustmentSign: 1 },
      21: { type: 'transfer', toWalletId: 'b' },
      22: { type: 'refund' },
      23: { reserveId: 'reserve' },
      24: {},
    };
    if (n === 8) {
      const loaded = fixture();
      loaded.obligations = [];
      loaded.reserves = [];
      loaded.transactions = Array.from({ length: 9007 }, (_, i) =>
        tx({ id: 'overflow-' + i, amount: 1e12 }),
      );
      await c.replace(loaded);
      const before = await db.snapshot();
      await expect(
        c.saveTransaction({ ...base, amount: 1e12 }, crypto.randomUUID()),
      ).rejects.toThrow();
      expect(await db.snapshot()).toEqual(before);
      const small = await c.saveTransaction({ ...base, amount: 1 }, 'small');
      const editBefore = await db.snapshot();
      await expect(
        c.saveTransaction({ ...base, amount: 1e12 }, 'overflow-edit', { id: small, revision: 1 }),
      ).rejects.toThrow();
      expect(await db.snapshot()).toEqual(editBefore);
      return;
    }
    if (n === 18) await db.table('categories').update('food', { archivedAt: now });
    if (n === 19) {
      await db.table('wallets').update('a', { openingBalance: 0, archivedAt: now });
    }
    if (n === 13) await db.table('wallets').update('b', { openedOn: '2026-11-20' });
    const invalid =
      n === 13
        ? payload(tx({ type: 'transfer', toWalletId: 'b', date: '2026-11-10' }))
        : { ...base, ...mutations[n] };
    if (n === 7) {
      const id = await c.saveTransaction(invalid, crypto.randomUUID());
      expect(balances(await db.snapshot()).get('a')).toBe(8000000 - 1000000000000);
      await c.saveTransaction({ ...invalid, amount: 1 }, crypto.randomUUID(), { id, revision: 1 });
      expect((await db.snapshot()).transactions.find((t) => t.id === id)!.amount).toBe(1);
      return;
    }
    const before = await db.snapshot();
    if (n === 24) {
      const id = await c.saveTransaction(base, crypto.randomUUID());
      const snap = await db.snapshot();
      await expect(
        c.saveTransaction({ ...base, amount: 1 }, crypto.randomUUID(), { id, revision: 0 }),
      ).rejects.toMatchObject({ code: 'conflict' });
      expect(await db.snapshot()).toEqual(snap);
      return;
    }
    await expect(c.saveTransaction(invalid, crypto.randomUUID())).rejects.toThrow();
    expect(await db.snapshot()).toEqual(before);
    // Edit starts from a separate valid, active fixture; archived-new selection cases remain separate.
    if (n === 18 || n === 19) {
      const s = await db.snapshot();
      await c.saveEntity('categories', { ...fixture().categories[0], id: 'active-category' });
      const valid = {
        ...base,
        categoryId: n === 18 ? 'active-category' : 'food',
        walletId: n === 19 ? 'b' : 'a',
      };
      const id = await c.saveTransaction(valid, crypto.randomUUID());
      const snap = await db.snapshot();
      await expect(
        c.saveTransaction(invalid, crypto.randomUUID(), { id, revision: 1 }),
      ).rejects.toThrow();
      expect(await db.snapshot()).toEqual(snap);
      expect(s.transactions).toHaveLength(0);
    } else {
      const id = await c.saveTransaction(base, crypto.randomUUID());
      const snapshot = await db.snapshot();
      await expect(
        c.saveTransaction(invalid, crypto.randomUUID(), { id, revision: 1 }),
      ).rejects.toThrow();
      expect(await db.snapshot()).toEqual(snapshot);
    }
  });
it('DATA-003 DATA-004 DATA-005 DATA-006 operation retries, independent writes and stale edits', async () => {
  const p = payload(tx({})),
    op = crypto.randomUUID();
  const [a, b] = await Promise.all([c.saveTransaction(p, op), c.saveTransaction(p, op)]);
  expect(a).toBe(b);
  expect((await db.snapshot()).transactions).toHaveLength(1);
  await expect(c.saveTransaction({ ...p, amount: 1 }, op)).rejects.toThrow();
  const next = await c.saveTransaction(p, crypto.randomUUID());
  expect(next).not.toBe(a);
  expect((await db.snapshot()).transactions).toHaveLength(2);
  const results = await Promise.allSettled([
    c.saveTransaction({ ...p, amount: 60000 }, crypto.randomUUID(), { id: a, revision: 1 }),
    c.saveTransaction({ ...p, amount: 70000 }, crypto.randomUUID(), { id: a, revision: 1 }),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
});
it('DATA-007 concurrent refunds cannot exceed original', async () => {
  const id = await c.saveTransaction(payload(tx({ amount: 100000 })), crypto.randomUUID());
  const r = payload(tx({ type: 'refund', refundOf: id, amount: 60000 }));
  const result = await Promise.allSettled([
    c.saveTransaction(r, crypto.randomUUID()),
    c.saveTransaction(r, crypto.randomUUID()),
  ]);
  expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(report(await db.snapshot(), fixture().periods[0]).refunds).toBe(60000);
});
it('WISH-007 WISH-008 WISH-010 WISH-011 DATA-008 atomic conversion and delete resets status', async () => {
  await c.saveEntity('wishlist', {
    id: 'w',
    name: 'Tai nghe',
    estimatedAmount: 500000,
    createdAt: now,
    reviewAfter: '2026-12-02T03:00:00.000Z',
    status: 'pending',
  });
  const p = payload(tx({ wishlistId: 'w', amount: 450000 }));
  const rs = await Promise.allSettled([
    c.saveTransaction(p, 'wish-1'),
    c.saveTransaction(p, 'wish-2'),
  ]);
  expect(rs.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  const s = await db.snapshot();
  expect(s.transactions).toHaveLength(1);
  expect(s.wishlist[0]).toMatchObject({ status: 'purchased', transactionId: s.transactions[0].id });
  expect(s.transactions[0].amount).toBe(450000);
  await c.deleteTransaction(s.transactions[0].id, 1);
  expect((await db.snapshot()).wishlist[0]).toMatchObject({ status: 'pending' });
  expect((await db.snapshot()).wishlist[0].transactionId).toBeUndefined();
});
it('DATA-009 DATA-010 DATA-011 WISH-009 failure after earlier store write rolls back', async () => {
  const before = await db.snapshot();
  const hook = () => {
    throw new DOMException('Synthetic quota', 'QuotaExceededError');
  };
  db.table('receipts').hook('creating', hook);
  await expect(c.saveTransaction(payload(tx({})), crypto.randomUUID())).rejects.toThrow();
  expect(await db.snapshot()).toEqual(before);
  db.table('receipts').hook('creating').unsubscribe(hook);
  await c.saveTransaction(payload(tx({})), crypto.randomUUID());
  expect((await db.snapshot()).transactions).toHaveLength(1);
});
it('REF-010 REF-011 REF-012 REF-013 dependencies enforce edit and deletion restrictions', async () => {
  const id = await c.saveTransaction(
    payload(tx({ amount: 100000, date: '2026-11-10' })),
    crypto.randomUUID(),
  );
  const rid = await c.saveTransaction(
    payload(tx({ type: 'refund', refundOf: id, amount: 30000, date: '2026-11-20' })),
    crypto.randomUUID(),
  );
  const before = await db.snapshot();
  await expect(c.deleteTransaction(id, 1)).rejects.toThrow();
  for (const change of [
    { amount: 20000 },
    { budgetClass: 'fixed' },
    { date: '2026-11-21' },
    { necessity: 'unknown' },
  ])
    await expect(
      c.saveTransaction({ ...payload(before.transactions[0]), ...change }, crypto.randomUUID(), {
        id,
        revision: 1,
      }),
    ).rejects.toThrow();
  expect(await db.snapshot()).toEqual(before);
  await c.deleteTransaction(rid, 1);
  await c.deleteTransaction(id, 1);
  expect((await db.snapshot()).transactions).toHaveLength(0);
});
it('WAL-003 WAL-004 WAL-005 WAL-006 WAL-007 WAL-008 WAL-009 WAL-014 WAL-015 WAL-016 wallet lifecycle', async () => {
  let s = await db.snapshot();
  await c.saveEntity('wallets', { ...s.wallets[0], name: 'Tên mới' });
  expect((await db.snapshot()).wallets[0].name).toBe('Tên mới');
  await expect(c.saveEntity('wallets', { ...s.wallets[0], archivedAt: now })).rejects.toThrow();
  await c.saveEntity('wallets', { ...s.wallets[0], openingBalance: 50000 });
  const id = await c.saveTransaction(payload(tx({ amount: 50000 })), crypto.randomUUID());
  s = await db.snapshot();
  await expect(c.saveEntity('wallets', { ...s.wallets[0], openingBalance: 1 })).rejects.toThrow();
  await c.saveEntity('wallets', { ...s.wallets[0], archivedAt: now });
  expect((await db.snapshot()).wallets[0].archivedAt).toBe(now);
  await expect(
    c.saveTransaction({ ...payload(tx({})), amount: 40000 }, crypto.randomUUID(), {
      id,
      revision: 1,
    }),
  ).rejects.toThrow();
  await c.saveEntity('categories', { ...s.categories[0], archivedAt: now });
  expect(report(await db.snapshot(), s.periods[0]).grossExpense).toBe(50000);
  const snap = await db.snapshot();
  expect(setting(snap, 'defaultWallet')).toBe('b');
  const w = snap.wallets[1];
  await c.saveEntity('wallets', { ...w, protected: false });
  expect(balances(await db.snapshot()).get('b')).toBe(40000000);
});
it('WAL-010 WAL-011 WAL-012 WAL-013 reconciliation revalidates preview and excludes income', async () => {
  await c.reconcile('a', 7950000, 8000000, 'rec-1');
  expect(balances(await db.snapshot()).get('a')).toBe(7950000);
  await c.reconcile('a', 8100000, 7950000, 'rec-2');
  expect(balances(await db.snapshot()).get('a')).toBe(8100000);
  const n = (await db.snapshot()).transactions.length;
  await c.reconcile('a', 8100000, 8100000, 'no-op');
  expect((await db.snapshot()).transactions).toHaveLength(n);
  await c.saveTransaction(payload(tx({ amount: 20000 })), 'exp');
  await expect(c.reconcile('a', 8000000, 8100000, 'rec-stale')).rejects.toMatchObject({
    code: 'conflict',
  });
  expect(report(await db.snapshot(), fixture().periods[0])).toMatchObject({
    grossIncome: 0,
    grossExpense: 20000,
  });
});
it('WAL-001 onboard empty without budget and retry once', async () => {
  await c.replace(emptySnapshot());
  const id = await c.onboard('A', 1000000, null, 'setup');
  expect(await c.onboard('A', 1000000, null, 'setup')).toBe(id);
  const s = await db.snapshot();
  expect(s.wallets).toHaveLength(1);
  expect(s.periods[0].flexibleLimit).toBeNull();
  expect(report(s, s.periods[0]).grossIncome).toBe(0);
});
it('TIME-016 concurrent new period and template generation remains unique', async () => {
  await c.saveEntity('templates', {
    id: 'recurring',
    name: 'Thuê nhà',
    defaultAmount: 100000,
    dayOfMonth: 1,
    active: true,
  });
  const future = { now: () => new Date('2026-12-02T03:00:00.000Z') };
  const other = new MoneyDB(db.name);
  try {
    await Promise.all([new Commands(db, future).tick(), new Commands(other, future).tick()]);
    const s = await db.snapshot();
    expect(s.periods.filter((p) => p.start === '2026-12-01')).toHaveLength(1);
    expect(
      s.obligations.filter((o) => o.templateId === 'recurring' && o.periodId === '2026-12-01'),
    ).toHaveLength(1);
    expect(s.transactions).toHaveLength(0);
  } finally {
    other.close();
  }
});

it('EXT-0002 REG-0002 prototype-shaped category ID is safe in sums', async () => {
  const s = fixture();
  s.categories[0].id = 'constructor';
  s.transactions = [tx({ categoryId: 'constructor' })];
  await c.replace(s);
  expect(report(await db.snapshot(), s.periods[0]).categories.constructor).toBe(50000);
});
it('EXT-0003 REG-0003 aggregate overdue overflow rejects restore atomically', async () => {
  const s = fixture();
  s.periods.unshift({
    id: 'oct',
    start: '2026-10-01',
    endExclusive: '2026-11-01',
    flexibleLimit: null,
  });
  s.obligations = Array.from({ length: 10000 }, (_, i) => ({
    id: 'o' + i,
    name: 'Nghĩa vụ',
    plannedAmount: 1e12,
    periodId: i < 5000 ? 'oct' : '2026-11-01',
    dueDate: i < 5000 ? '2026-10-01' : '2026-11-01',
  }));
  const before = await db.snapshot();
  await expect(c.replace(s)).rejects.toThrow();
  expect(await db.snapshot()).toEqual(before);
});
for (const row of cases.filter((r) => /^DATA-0(1[4-9]|2\d|3[0-5])$/.test(r.id)))
  it((row.id === 'DATA-033' ? 'EXT-0011' : row.id) + ' ' + row.action, async () => {
    const s = fixture(),
      n = Number(row.id.slice(-3)),
      before = await db.snapshot();
    if (n === 14 || n === 18 || n === 35) {
      const raw =
        n === 18
          ? JSON.stringify({ format: 'money-local', version: 1, exportedAt: now, data: s })
          : exportJSON(s, new Date(now));
      await c.replace(parseBackup(raw, '2026-11-30'));
      expect(await db.snapshot()).toEqual(s);
      expect(parseBackup(exportJSON(await db.snapshot(), new Date(now)), '2026-11-30')).toEqual(s);
      return;
    }
    if (n === 33) {
      const candidate = fixture();
      candidate.wallets[0].name = 'Preview only';
      const preview = parseBackup(exportJSON(candidate, new Date(now)), '2026-11-30');
      expect(preview.wallets[0].name).toBe('Preview only');
      expect(await db.snapshot()).toEqual(before);
      return;
    }
    if (n === 34) {
      const hook = () => {
        throw new Error('Injected restore failure');
      };
      db.table('categories').hook('creating', hook);
      await expect(c.replace(s)).rejects.toThrow();
      db.table('categories').hook('creating').unsubscribe(hook);
      expect(await db.snapshot()).toEqual(before);
      return;
    }
    let raw: string | undefined;
    switch (n) {
      case 15:
        raw = '{';
        break;
      case 16:
        raw = exportJSON(s, new Date(now)).replace('money-local', 'wrong');
        break;
      case 17:
        raw = exportJSON(s, new Date(now)).replace('"version": 4', '"version": 999');
        break;
      case 19:
        s.wallets.push(s.wallets[0]);
        break;
      case 20:
        s.transactions = [tx({ operationId: 'duplicate' }), tx({ operationId: 'duplicate' })];
        break;
      case 21:
        s.transactions = [tx({ walletId: 'missing' })];
        break;
      case 22:
        s.transactions = [
          tx({ id: 'e', amount: 1 }),
          tx({ type: 'refund', refundOf: 'e', amount: 2 }),
        ];
        break;
      case 23:
        s.transactions = [tx({ type: 'transfer', toWalletId: 'a' })];
        break;
      case 24:
        s.periods.push({ ...s.periods[0], id: 'duplicate' });
        break;
      case 25:
        s.periods.push({
          id: 'jan',
          start: '2027-01-01',
          endExclusive: '2027-02-01',
          flexibleLimit: null,
        });
        break;
      case 26:
        s.wallets[0].archivedAt = now;
        break;
      case 27:
        s.wishlist = [
          {
            id: 'w',
            name: 'Món',
            estimatedAmount: 1,
            createdAt: now,
            reviewAfter: now,
            status: 'purchased',
            transactionId: 'missing',
          },
        ];
        break;
      case 28:
        s.templates = [{ id: 't', name: 'Mẫu', defaultAmount: 1, dayOfMonth: 1, active: true }];
        s.obligations = [
          ...s.obligations.map((o) => ({ ...o, templateId: 't' })),
          { ...s.obligations[0], id: 'another', templateId: 't' },
        ];
        break;
      case 29:
        s.categoryCaps = [
          { id: 'x', periodId: s.periods[0].id, categoryId: 'food', limit: 1 },
          { id: 'y', periodId: s.periods[0].id, categoryId: 'food', limit: 1 },
        ];
        break;
      case 30:
        s.wallets[0].openingBalance = Number.MAX_SAFE_INTEGER;
        break;
      case 31:
        s.transactions = [tx({ date: '2026-12-01' })];
        break;
      case 32:
        s.transactions = [{ ...tx({}), unexpected: 'field' } as never];
        break;
      default:
        throw new Error('Unmapped DATA case');
    }
    await expect(async () => {
      await c.replace(parseBackup(raw ?? exportJSON(s, new Date(now)), '2026-11-30'));
    }).rejects.toThrow();
    expect(await db.snapshot()).toEqual(before);
  });
it('EXT-0007 idempotence detects changed onboarding/reconciliation payload and delete retry', async () => {
  await c.replace(emptySnapshot());
  const w = await c.onboard('A', 1000000, null, 'onboard');
  await expect(c.onboard('A', 1, null, 'onboard')).rejects.toThrow();
  await c.reconcile(w, 950000, 1000000, 'rec');
  await expect(c.reconcile(w, 900000, 1000000, 'rec')).rejects.toThrow();
  const s = await db.snapshot();
  await c.deleteTransaction(s.transactions[0].id, 1, 'del');
  await c.deleteTransaction(s.transactions[0].id, 1, 'del');
  expect((await db.snapshot()).transactions).toHaveLength(0);
  await expect(c.deleteTransaction('other', 1, 'del')).rejects.toThrow();
});
it('EXT-0008 historical archived category edit does not poison defaults', async () => {
  await c.saveEntity('categories', { ...fixture().categories[0], id: 'new', name: 'Mới' });
  const id = await c.saveTransaction(payload(tx({})), 'expense');
  await c.saveEntity('categories', { ...fixture().categories[0], archivedAt: now });
  await c.saveTransaction({ ...payload(tx({})), note: 'Sửa ghi chú' }, 'edit', { id, revision: 1 });
  expect(setting(await db.snapshot(), 'defaultCategory')).not.toBe('food');
});
it('DATA-013 snapshot export concurrent write contains complete atomic operation', async () => {
  const p = payload(tx({ type: 'transfer', toWalletId: 'b', amount: 100000 }));
  const [s] = await Promise.all([db.snapshot(), c.saveTransaction(p, 'concurrent')]);
  const records = s.transactions;
  expect(records.length === 0 || records.length === 1).toBe(true);
  expect([...balances(s).values()].reduce((a, b) => a + b, 0)).toBe(48000000);
  expect((await db.snapshot()).transactions).toHaveLength(1);
});
it('EXT-0009 REG-0009 in-place changes to immutable rows fail explicitly rather than silently drop writes', async () => {
  const before = await db.snapshot();
  await expect(
    c.mutate((s) => {
      s.wallets[0].name = 'Silent rename';
    }),
  ).rejects.toThrow();
  expect(await db.snapshot()).toEqual(before);
  await c.saveEntity('wallets', { ...before.wallets[0], name: 'Explicit rename' });
  expect((await db.snapshot()).wallets[0].name).toBe('Explicit rename');
});
it('EXT-0010 REG-0010 template created in November never generates retroactive October obligations', async () => {
  await c.saveEntity('templates', {
    id: 'new-template',
    name: 'Tiền thuê mới',
    defaultAmount: 100000,
    dayOfMonth: 1,
    active: true,
  });
  await c.saveTransaction(payload(tx({ date: '2026-10-15' })), 'backdated');
  const s = await db.snapshot();
  expect(s.templates[0].startsOn).toBe('2026-12-01');
  expect(
    s.obligations.some((o) => o.templateId === 'new-template' && o.periodId === '2026-10-01'),
  ).toBe(false);
  expect(s.transactions[0].date).toBe('2026-10-15');
});
for (const row of cases.filter((r) => r.id.startsWith('LED-')))
  it(row.id + ' persisted command path ' + row.action, async () => {
    const s = fixture();
    s.wallets[0].openingBalance = 1000000;
    s.wallets[1].openingBalance = 0;
    s.wallets[1].protected = false;
    s.obligations = [];
    s.reserves = [];
    await c.replace(s);
    const n = Number(row.id.slice(-3)),
      expense = payload(tx({})),
      income = payload(tx({ type: 'income', amount: 200000 })),
      transfer = payload(tx({ type: 'transfer', toWalletId: 'b', amount: 200000 }));
    const create = (p: Record<string, unknown>) => c.saveTransaction(p, crypto.randomUUID());
    const edit = (id: string, p: Record<string, unknown>) =>
      c.saveTransaction(p, crypto.randomUUID(), { id, revision: 1 });
    const expected = [
      950000, 1200000, 800000, 920000, 1000000, 1000000, 700000, 1200000, 1000000, 1000000, 950000,
      -100000, -50000, 1000000, 1025000, 975000, 1000000, 999999, 0, 950000, 900000,
    ];
    switch (n) {
      case 1:
        await create(expense);
        break;
      case 2:
        await create(income);
        break;
      case 3:
        await create(transfer);
        break;
      case 4:
        await edit(await create(expense), { ...expense, amount: 80000 });
        break;
      case 5:
      case 6:
      case 9:
      case 17: {
        const input =
          n === 5
            ? expense
            : n === 6
              ? income
              : n === 9
                ? transfer
                : payload(tx({ type: 'adjustment', amount: 25000, adjustmentSign: -1 }));
        const id = await create(input);
        await c.deleteTransaction(id, 1);
        break;
      }
      case 7:
        await edit(await create(transfer), { ...transfer, amount: 300000 });
        break;
      case 8:
        await edit(await create(transfer), { ...transfer, walletId: 'b', toWalletId: 'a' });
        break;
      case 10:
        await edit(await create(expense), { ...expense, walletId: 'b' });
        break;
      case 11:
        await edit(await create(expense), { ...expense, date: '2026-10-01' });
        break;
      case 12:
        await create({ ...expense, amount: 1100000 });
        break;
      case 13:
        await c.saveEntity('wallets', { ...s.wallets[0], openingBalance: -50000 });
        break;
      case 14:
        await c.saveEntity('wallets', { ...s.wallets[0], openingBalance: 1000000 });
        break;
      case 15:
      case 16:
        await create(
          payload(tx({ type: 'adjustment', amount: 25000, adjustmentSign: n === 15 ? 1 : -1 })),
        );
        break;
      case 18:
        await create({ ...expense, amount: 1 });
        break;
      case 19:
        await create({ ...expense, amount: 1000000 });
        break;
      case 20:
        await edit(await create(expense), { ...expense, note: 'Ghi chú đã sửa' });
        break;
      case 21:
        await create(expense);
        await create(expense);
        break;
      default:
        throw new Error('Missing command scenario');
    }
    const actual = await db.snapshot();
    expect(balances(actual).get('a')).toBe(expected[n - 1]);
    if (n === 3) expect(balances(actual).get('b')).toBe(200000);
    if (n === 8) expect(balances(actual).get('b')).toBe(-200000);
    if (n === 10) expect(balances(actual).get('b')).toBe(-50000);
    if ([3, 8, 13, 14, 15, 16, 17].includes(n))
      expect(report(actual, s.periods[0])).toMatchObject({ grossIncome: 0, grossExpense: 0 });
    if (n === 11) {
      expect(report(actual, actual.periods[0]).grossExpense).toBe(50000);
      expect(report(actual, actual.periods.at(-1)!).grossExpense).toBe(0);
    }
    if (n === 21) expect(actual.transactions).toHaveLength(2);
  });
it('WAL-016 changing liquid A to protected preserves assets and changes liquid by exact1m', async () => {
  const s = fixture();
  s.wallets[0].openingBalance = 1000000;
  s.wallets[1].openingBalance = 0;
  s.obligations = [];
  s.reserves = [];
  await c.replace(s);
  const { overview } = await import('../../src/domain/finance');
  const before = overview(await db.snapshot(), s.periods[0], '2026-11-30');
  await c.saveEntity('wallets', { ...s.wallets[0], protected: true });
  const after = overview(await db.snapshot(), s.periods[0], '2026-11-30');
  expect(before).toMatchObject({ assets: 1000000, liquid: 1000000, protectedBalance: 0 });
  expect(after).toMatchObject({
    assets: 1000000,
    liquid: 0,
    protectedBalance: 1000000,
    grossExpense: 0,
  });
  expect((await db.snapshot()).transactions).toHaveLength(0);
});
it('EXT-0016 periods are queried chronologically independently of arbitrary IDs', async () => {
  const s = fixture();
  s.periods.unshift({
    id: 'z-oct',
    start: '2026-10-01',
    endExclusive: '2026-11-01',
    flexibleLimit: null,
  });
  await c.replace(s);
  expect((await db.snapshot()).periods.map((p) => p.start)).toEqual(['2026-10-01', '2026-11-01']);
});
