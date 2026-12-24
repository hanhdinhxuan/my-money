import 'fake-indexeddb/auto';
import { it, expect, vi } from 'vitest';
import catalog from '../fixtures/test-cases.json';
import { fixture, tx, payload, now } from '../fixture';
import { Commands } from '../../src/application/commands';
import { MoneyDB } from '../../src/infrastructure/db';
import { NativeMoneyDB } from '../../src/infrastructure/native-sqlite';
import {
  overview,
  report,
  balances,
  obligationPaid,
  reserveFulfilled,
} from '../../src/domain/finance';
import type { Snapshot } from '../../src/domain/model';
vi.mock('@capacitor-community/sqlite', () => import('../sqlite-driver'));

async function context(backend: string, s = fixture()) {
  const db =
    backend === 'sqlite' ? new NativeMoneyDB() : new MoneyDB('oracle-' + crypto.randomUUID());
  let time = now;
  const c = new Commands(db, { now: () => new Date(time) });
  await c.replace(s);
  const save = (input: Record<string, unknown>) =>
    c.saveTransaction(payload(tx(input)), crypto.randomUUID());
  const expense = (amount: number, extra: Record<string, unknown> = {}) =>
    save({ amount, ...extra });
  const transfer = (amount: number, extra: Record<string, unknown> = {}) =>
    save({ type: 'transfer', amount, toWalletId: 'b', ...extra });
  const refund = async (id: string, amount: number, extra: Record<string, unknown> = {}) => {
    const original = (await db.snapshot()).transactions.find((t) => t.id === id)!;
    if (original.type !== 'expense') throw new Error('Fixture needs expense');
    return save({
      type: 'refund',
      refundOf: id,
      amount,
      categoryId: original.categoryId,
      budgetClass: original.budgetClass,
      necessity: original.necessity,
      ...extra,
    });
  };
  const remove = async (id: string) => {
    const row = (await db.snapshot()).transactions.find((t) => t.id === id)!;
    await c.deleteTransaction(id, row.revision);
  };
  const edit = async (id: string, changes: Record<string, unknown>) => {
    const row = (await db.snapshot()).transactions.find((t) => t.id === id)!;
    return c.saveTransaction(
      Object.fromEntries(
        Object.entries({ ...payload(row), ...changes }).filter(([, value]) => value !== undefined),
      ),
      crypto.randomUUID(),
      { id, revision: row.revision },
    );
  };
  const view = async (period = '2026-11-01') => {
    const data = await db.snapshot();
    return overview(
      data,
      data.periods.find((p) => p.id === period)!,
      time.slice(0, 10),
    );
  };
  return {
    db,
    c,
    save,
    expense,
    transfer,
    refund,
    remove,
    edit,
    view,
    at: (iso: string) => {
      time = iso;
    },
    close: async () => {
      await db.close();
      if (db instanceof MoneyDB) await db.delete();
    },
  };
}
const basic = (): Snapshot => {
  const s = fixture();
  s.wallets[0].openingBalance = 1000000;
  s.wallets[1].openingBalance = 0;
  s.wallets[1].protected = false;
  s.obligations = [];
  s.reserves = [];
  s.periods[0].flexibleLimit = null;
  return s;
};
for (const backend of ['indexeddb', 'sqlite'])
  for (const row of catalog.filter((r) => r.id.startsWith('BUD-')))
    it(row.id + ' complete persisted budget oracle ' + backend, async () => {
      const x = await context(backend);
      const n = Number(row.id.slice(-3));
      const pay = (amount: number) =>
        x.expense(amount, { budgetClass: 'fixed', obligationId: 'rent' });
      const linked = (amount: number) => x.transfer(amount, { reserveId: 'reserve' });
      const before = await x.db.snapshot();
      try {
        switch (n) {
          case 1:
            expect(await x.view()).toMatchObject({
              available: 4000000,
              assets: 48000000,
              flexibleRemaining: 4500000,
            });
            break;
          case 2:
            await pay(3000000);
            expect(await x.view()).toMatchObject({
              liquid: 5000000,
              obligations: 0,
              available: 4000000,
            });
            break;
          case 3:
            await pay(1000000);
            expect(await x.view()).toMatchObject({
              liquid: 7000000,
              obligations: 2000000,
              available: 4000000,
            });
            break;
          case 4:
            await pay(3200000);
            expect(await x.view()).toMatchObject({
              liquid: 4800000,
              obligations: 0,
              available: 3800000,
            });
            expect(obligationPaid(await x.db.snapshot(), 'rent') - 3000000).toBe(200000);
            break;
          case 5: {
            const id = await pay(3000000);
            await x.refund(id, 500000);
            expect(await x.view()).toMatchObject({
              liquid: 5500000,
              obligations: 500000,
              available: 4000000,
            });
            break;
          }
          case 6: {
            const id = await pay(3000000);
            x.at('2026-12-02T03:00:00.000Z');
            await x.refund(id, 500000, { date: '2026-12-01' });
            const s = await x.db.snapshot();
            expect(obligationPaid(s, 'rent')).toBe(3000000);
            expect(overview(s, s.periods[0], '2026-11-30').obligations).toBe(0);
            expect(
              report(
                s,
                s.periods.find((p) => p.start === '2026-12-01')!,
              ).refunds,
            ).toBe(500000);
            break;
          }
          case 7: {
            const id = await pay(3000000);
            expect((await x.view()).liquid).toBe(5000000);
            await x.remove(id);
            expect(await x.view()).toMatchObject({
              liquid: 8000000,
              obligations: 3000000,
              available: 4000000,
            });
            break;
          }
          case 8:
            await pay(1000000);
            {
              const s = await x.db.snapshot();
              await expect(x.c.deleteEntity('obligations', 'rent')).rejects.toThrow();
              expect(await x.db.snapshot()).toEqual(s);
            }
            break;
          case 9: {
            const id = await pay(1000000);
            await x.edit(id, { obligationId: undefined });
            const s = await x.db.snapshot();
            expect(s.transactions[0]).toMatchObject({ type: 'expense', budgetClass: 'fixed' });
            expect(s.transactions[0]).not.toHaveProperty('obligationId');
            expect(await x.view()).toMatchObject({ obligations: 3000000, available: 3000000 });
            break;
          }
          case 10:
            await x.c.saveEntity('obligations', {
              ...before.obligations[0],
              waivedAt: now,
              waiverReason: 'Đã được miễn',
            });
            expect(await x.view()).toMatchObject({
              obligations: 0,
              available: 4500000,
              grossIncome: 0,
            });
            expect((await x.db.snapshot()).transactions).toHaveLength(0);
            break;
          case 11:
            await x.c.saveEntity('periods', {
              id: '2026-12-01',
              start: '2026-12-01',
              endExclusive: '2027-01-01',
              flexibleLimit: null,
            });
            await x.c.saveEntity('obligations', {
              id: 'future',
              periodId: '2026-12-01',
              name: 'Tương lai',
              plannedAmount: 2000000,
              dueDate: '2026-12-05',
            });
            expect((await x.view()).available).toBe(4000000);
            break;
          case 12:
            await linked(1000000);
            expect(await x.view()).toMatchObject({
              liquid: 7000000,
              protectedBalance: 41000000,
              reserves: 0,
              available: 4000000,
            });
            break;
          case 13:
            await linked(400000);
            expect(await x.view()).toMatchObject({ reserves: 600000, available: 4000000 });
            break;
          case 14:
            await linked(1200000);
            expect(reserveFulfilled(await x.db.snapshot(), 'reserve')).toBe(1200000);
            expect(await x.view()).toMatchObject({ reserves: 0, available: 3800000 });
            break;
          case 15:
            await x.transfer(1000000);
            expect(await x.view()).toMatchObject({
              liquid: 7000000,
              reserves: 1000000,
              available: 3000000,
            });
            break;
          case 16: {
            const id = await linked(1000000);
            expect(reserveFulfilled(await x.db.snapshot(), 'reserve')).toBe(1000000);
            await x.remove(id);
            expect(await x.view()).toMatchObject({
              liquid: 8000000,
              protectedBalance: 40000000,
              reserves: 1000000,
            });
            break;
          }
          case 17: {
            const id = await linked(1000000);
            await x.edit(id, { amount: 500000 });
            expect(await x.view()).toMatchObject({
              liquid: 7500000,
              reserves: 500000,
              available: 4000000,
            });
            break;
          }
          case 18:
          case 19: {
            const id = await linked(1000000);
            const s = await x.db.snapshot();
            await expect(
              x.edit(id, n === 18 ? { walletId: 'b', toWalletId: 'a' } : { date: '2026-10-31' }),
            ).rejects.toThrow();
            expect(await x.db.snapshot()).toEqual(s);
            break;
          }
          case 20: {
            const s = fixture();
            s.wallets[1].openingBalance = 0;
            await x.c.replace(s);
            await linked(1000000);
            await x.transfer(500000, { walletId: 'b', toWalletId: 'a' });
            expect(reserveFulfilled(await x.db.snapshot(), 'reserve')).toBe(1000000);
            expect(balances(await x.db.snapshot()).get('b')).toBe(500000);
            break;
          }
          case 21:
            await pay(3000000);
            await linked(1000000);
            await x.expense(50000);
            expect(await x.view()).toMatchObject({
              liquid: 3950000,
              assets: 44950000,
              flexibleRemaining: 4450000,
              available: 3950000,
            });
            break;
          case 22:
            await x.c.saveEntity('periods', { ...before.periods[0], flexibleLimit: 100000 });
            await x.expense(150000);
            expect(await x.view()).toMatchObject({ flexibleRemaining: -50000, available: 0 });
            break;
          case 23:
          case 24:
          case 25:
            await x.c.saveEntity('periods', {
              ...before.periods[0],
              flexibleLimit: n === 23 ? null : n === 24 ? 0 : 2000000,
            });
            expect((await x.view()).available).toBe(n === 23 ? 4000000 : n === 24 ? 0 : 2000000);
            if (n === 23) expect((await x.view()).dailySuggestion).toBeNull();
            break;
          case 26:
            await x.c.saveEntity('categoryCaps', {
              id: 'food-cap',
              periodId: before.periods[0].id,
              categoryId: 'food',
              limit: 100000,
            });
            expect((await x.view()).available).toBe(4000000);
            break;
          case 27:
            await x.expense(100000, { budgetClass: 'fixed' });
            expect(await x.view()).toMatchObject({
              liquid: 7900000,
              flexibleRemaining: 4500000,
              available: 3900000,
            });
            break;
          case 28: {
            const id = await x.expense(100000);
            await x.refund(id, 50000);
            expect(await x.view()).toMatchObject({
              liquid: 7950000,
              flexibleSpend: 50000,
              available: 3950000,
            });
            break;
          }
          case 29:
            await x.c.saveEntity('wallets', { ...before.wallets[0], openingBalance: 2000000 });
            expect(await x.view()).toMatchObject({ available: 0, cashAfterCommitments: -2000000 });
            break;
          case 30:
          case 31:
            x.at(n === 30 ? now : '2026-11-28T03:00:00.000Z');
            expect((await x.view()).dailySuggestion).toBe(n === 30 ? 4000000 : 1333333);
            break;
          case 32:
            x.at('2026-12-02T03:00:00.000Z');
            await x.c.tick();
            expect(await x.view()).toMatchObject({ available: null, dailySuggestion: null });
            break;
          case 33:
            await expect(
              x.save({
                type: 'income',
                categoryId: 'salary',
                amount: 15000000,
                date: '2026-12-05',
              }),
            ).rejects.toThrow();
            expect(await x.db.snapshot()).toEqual(before);
            expect(await x.view()).toMatchObject({ liquid: 8000000, available: 4000000 });
            break;
          case 34:
            x.at('2026-12-02T03:00:00.000Z');
            await x.c.tick();
            expect(await x.view('2026-12-01')).toMatchObject({ reserves: 0, obligations: 3000000 });
            break;
          case 35: {
            const s = fixture();
            s.wallets[0].openingBalance = 1000000;
            s.reserves = [];
            s.obligations[0].plannedAmount = 500000;
            s.periods[0].flexibleLimit = null;
            await x.c.replace(s);
            x.at('2026-12-02T03:00:00.000Z');
            await x.c.tick();
            expect((await x.view('2026-12-01')).available).toBe(500000);
            await x.expense(500000, {
              date: '2026-12-02',
              budgetClass: 'fixed',
              obligationId: 'rent',
            });
            expect(await x.view('2026-12-01')).toMatchObject({
              liquid: 500000,
              obligations: 0,
              available: 500000,
            });
            break;
          }
          default:
            throw new Error('Missing explicit budget oracle');
        }
      } finally {
        await x.close();
      }
    });
for (const backend of ['indexeddb', 'sqlite'])
  for (const row of catalog.filter((r) => r.id.startsWith('LED-')))
    it(row.id + ' complete persisted ledger oracle ' + backend, async () => {
      const x = await context(backend, basic());
      const n = Number(row.id.slice(-3));
      const expectedA = [
        950000, 1200000, 800000, 920000, 1000000, 1000000, 700000, 1200000, 1000000, 1000000,
        950000, -100000, -50000, 1000000, 1025000, 975000, 1000000, 999999, 0, 950000, 900000,
      ][n - 1];
      try {
        switch (n) {
          case 1:
            await x.expense(50000);
            expect((await x.view()).grossExpense).toBe(50000);
            break;
          case 2:
            await x.save({ type: 'income', amount: 200000 });
            expect((await x.view()).grossIncome).toBe(200000);
            break;
          case 3:
            await x.transfer(200000);
            expect(balances(await x.db.snapshot()).get('b')).toBe(200000);
            expect(await x.view()).toMatchObject({
              assets: 1000000,
              grossIncome: 0,
              grossExpense: 0,
            });
            break;
          case 4: {
            const id = await x.expense(50000);
            await x.edit(id, { amount: 80000 });
            expect((await x.view()).grossExpense).toBe(80000);
            break;
          }
          case 5: {
            const id = await x.expense(50000);
            await x.remove(id);
            expect((await x.view()).grossExpense).toBe(0);
            break;
          }
          case 6: {
            const id = await x.save({ type: 'income', amount: 200000 });
            await x.remove(id);
            expect((await x.view()).grossIncome).toBe(0);
            break;
          }
          case 7: {
            const id = await x.transfer(200000);
            await x.edit(id, { amount: 300000 });
            expect(balances(await x.db.snapshot()).get('b')).toBe(300000);
            break;
          }
          case 8: {
            const id = await x.transfer(200000);
            await x.edit(id, { walletId: 'b', toWalletId: 'a' });
            expect(balances(await x.db.snapshot()).get('b')).toBe(-200000);
            expect((await x.view()).assets).toBe(1000000);
            break;
          }
          case 9: {
            const id = await x.transfer(200000);
            await x.remove(id);
            expect(balances(await x.db.snapshot()).get('b')).toBe(0);
            break;
          }
          case 10: {
            const id = await x.expense(50000);
            await x.edit(id, { walletId: 'b' });
            expect(balances(await x.db.snapshot()).get('b')).toBe(-50000);
            expect((await x.view()).grossExpense).toBe(50000);
            break;
          }
          case 11: {
            const id = await x.expense(50000);
            await x.edit(id, { date: '2026-10-01' });
            const s = await x.db.snapshot();
            expect(
              report(
                s,
                s.periods.find((p) => p.start === '2026-11-01')!,
              ).grossExpense,
            ).toBe(0);
            expect(
              report(
                s,
                s.periods.find((p) => p.start === '2026-10-01')!,
              ).grossExpense,
            ).toBe(50000);
            break;
          }
          case 12:
            await x.expense(1100000);
            break;
          case 13: {
            const s = basic();
            s.wallets[0].openingBalance = -50000;
            await x.c.replace(s);
            expect((await x.view()).grossIncome).toBe(0);
            break;
          }
          case 14:
            expect(await x.view()).toMatchObject({ grossIncome: 0, assets: 1000000 });
            break;
          case 15:
          case 16:
            await x.save({ type: 'adjustment', amount: 25000, adjustmentSign: n === 15 ? 1 : -1 });
            expect(await x.view()).toMatchObject({ grossIncome: 0, grossExpense: 0 });
            break;
          case 17: {
            const id = await x.save({ type: 'adjustment', amount: 25000, adjustmentSign: -1 });
            await x.remove(id);
            expect((await x.db.snapshot()).transactions).toHaveLength(0);
            break;
          }
          case 18:
            await x.expense(1);
            expect((await x.db.snapshot()).transactions[0].amount).toBe(1);
            break;
          case 19:
            await x.expense(1000000);
            break;
          case 20: {
            const id = await x.expense(50000, { note: 'Cũ' });
            const before = await x.db.snapshot(),
              r = report(before, before.periods[0]);
            await x.edit(id, { note: 'Ghi chú mới' });
            const after = await x.db.snapshot();
            expect(after.transactions[0]).toMatchObject({
              id,
              date: '2026-11-30',
              note: 'Ghi chú mới',
              amount: 50000,
            });
            expect(report(after, after.periods[0])).toEqual(r);
            expect([...balances(after)]).toEqual([...balances(before)]);
            break;
          }
          case 21:
            await x.expense(50000);
            await x.expense(50000);
            {
              const s = await x.db.snapshot();
              expect(s.transactions).toHaveLength(2);
              expect(s.transactions[0].operationId).not.toBe(s.transactions[1].operationId);
            }
            break;
          default:
            throw new Error('Missing ledger oracle');
        }
        expect(balances(await x.db.snapshot()).get('a')).toBe(expectedA);
      } finally {
        await x.close();
      }
    });
for (const backend of ['indexeddb', 'sqlite'])
  for (const row of catalog.filter((r) => r.id.startsWith('REF-')))
    it(row.id + ' complete persisted refund oracle ' + backend, async () => {
      const s = basic(),
        n = Number(row.id.slice(-3));
      if (n === 8) s.wallets[1].protected = true;
      if (n === 12) s.categories.push({ ...s.categories[0], id: 'other' });
      const x = await context(backend, s);
      try {
        const e = await x.expense(100000, { date: '2026-11-10' });
        const b = () => x.db.snapshot();
        const rejectUnchanged = async (action: () => Promise<unknown>, balance: number) => {
          const before = await b();
          await expect(action()).rejects.toThrow();
          expect(await b()).toEqual(before);
          expect(balances(await b()).get('a')).toBe(balance);
        };
        switch (n) {
          case 1:
            await x.refund(e, 30000);
            expect(balances(await b()).get('a')).toBe(930000);
            expect(await x.view()).toMatchObject({
              grossExpense: 100000,
              refunds: 30000,
              netExpense: 70000,
            });
            break;
          case 2:
            await x.refund(e, 100000);
            expect(balances(await b()).get('a')).toBe(1000000);
            expect((await x.view()).netExpense).toBe(0);
            break;
          case 3:
            await x.refund(e, 30000);
            await x.refund(e, 70000);
            expect(balances(await b()).get('a')).toBe(1000000);
            expect((await x.view()).refunds).toBe(100000);
            break;
          case 4:
            await x.refund(e, 30000);
            await rejectUnchanged(() => x.refund(e, 71000), 930000);
            expect((await x.view()).refunds).toBe(30000);
            break;
          case 5:
            await rejectUnchanged(() => x.refund(e, 101000), 900000);
            break;
          case 6:
            await rejectUnchanged(() => x.refund(e, 30000, { date: '2026-11-09' }), 900000);
            break;
          case 7:
            await x.refund(e, 30000, { walletId: 'b' });
            expect([...balances(await b())]).toEqual([
              ['a', 900000],
              ['b', 30000],
            ]);
            expect((await x.view()).netExpense).toBe(70000);
            break;
          case 8:
            expect((await x.view()).assets).toBe(900000);
            await x.refund(e, 30000, { walletId: 'b' });
            expect(await x.view()).toMatchObject({
              liquid: 900000,
              assets: 930000,
              protectedBalance: 30000,
            });
            break;
          case 9:
            x.at('2026-12-02T03:00:00.000Z');
            await x.refund(e, 30000, { date: '2026-12-01' });
            {
              const data = await b();
              expect(
                report(
                  data,
                  data.periods.find((p) => p.start === '2026-11-01')!,
                ),
              ).toMatchObject({ grossExpense: 100000, netExpense: 100000 });
              expect(
                report(
                  data,
                  data.periods.find((p) => p.start === '2026-12-01')!,
                ),
              ).toMatchObject({ refunds: 30000, netExpense: -30000 });
            }
            break;
          case 10:
            await x.refund(e, 30000);
            {
              const before = await b();
              await expect(x.remove(e)).rejects.toThrow(/hoàn/);
              expect(await b()).toEqual(before);
            }
            break;
          case 11:
            await x.refund(e, 30000);
            await rejectUnchanged(() => x.edit(e, { amount: 20000 }), 930000);
            break;
          case 12:
            await x.refund(e, 30000);
            for (const change of [
              { categoryId: 'other' },
              { budgetClass: 'fixed' },
              { necessity: 'unknown' },
            ])
              await rejectUnchanged(() => x.edit(e, change), 930000);
            break;
          case 13:
            await x.refund(e, 30000, { date: '2026-11-15' });
            await rejectUnchanged(() => x.edit(e, { date: '2026-11-16' }), 930000);
            break;
          case 14: {
            const r = await x.refund(e, 30000);
            await x.edit(r, { amount: 40000 });
            expect(balances(await b()).get('a')).toBe(940000);
            expect((await x.view()).netExpense).toBe(60000);
            break;
          }
          case 15: {
            const r = await x.refund(e, 30000);
            expect(balances(await b()).get('a')).toBe(930000);
            await x.remove(r);
            expect(balances(await b()).get('a')).toBe(900000);
            expect((await x.view()).netExpense).toBe(100000);
            break;
          }
          case 16: {
            const id = await x.save({ type: 'income', amount: 200000 });
            const before = await b();
            await expect(x.save({ type: 'refund', refundOf: id, amount: 30000 })).rejects.toThrow();
            expect(await b()).toEqual(before);
            break;
          }
          default:
            throw new Error('Missing refund oracle');
        }
      } finally {
        await x.close();
      }
    });
for (const backend of ['indexeddb', 'sqlite'])
  for (const row of catalog.filter((r) => r.id.startsWith('WAL-') && r.id !== 'WAL-002'))
    it(row.id + ' complete persisted wallet oracle ' + backend, async () => {
      const x = await context(backend, basic()),
        n = Number(row.id.slice(-3));
      try {
        const initial = await x.db.snapshot();
        const archive = async (id: string) => {
          const w = (await x.db.snapshot()).wallets.find((w) => w.id === id)!;
          await x.c.saveEntity('wallets', { ...w, archivedAt: now });
        };
        const zeroHistory = async () => {
          await x.save({ type: 'income', walletId: 'b', amount: 50000 });
          return x.expense(50000, { walletId: 'b' });
        };
        switch (n) {
          case 1:
            await x.c.replace({
              ...initial,
              wallets: [],
              categories: [],
              periods: [],
              settings: [],
            });
            await x.c.onboard('A', 1000000, null, 'onboard');
            {
              const s = await x.db.snapshot();
              expect(s.wallets).toHaveLength(1);
              expect(overview(s, s.periods[0], '2026-11-30')).toMatchObject({
                liquid: 1000000,
                grossIncome: 0,
                available: 1000000,
                dailySuggestion: null,
              });
            }
            break;
          case 3: {
            const id = await x.expense(50000);
            await x.c.saveEntity('wallets', { ...initial.wallets[0], name: 'Tên mới' });
            const s = await x.db.snapshot();
            expect(s.transactions[0]).toMatchObject({ id, walletId: 'a', amount: 50000 });
            expect(s.wallets.find((w) => w.id === 'a')!.name).toBe('Tên mới');
            expect(balances(s).get('a')).toBe(950000);
            break;
          }
          case 4:
            await expect(archive('a')).rejects.toThrow();
            expect(await x.db.snapshot()).toEqual(initial);
            break;
          case 5:
            await archive('b');
            expect(
              (await x.db.snapshot()).wallets.filter((w) => !w.archivedAt).map((w) => w.id),
            ).toEqual(['a']);
            break;
          case 6: {
            await zeroHistory();
            const before = await x.db.snapshot();
            await archive('b');
            const after = await x.db.snapshot();
            expect(after.transactions).toEqual(before.transactions);
            expect(report(after, after.periods[0])).toEqual(report(before, before.periods[0]));
            expect(balances(after).get('b')).toBe(0);
            expect(after.wallets.find((w) => w.id === 'b')!.archivedAt).toBe(now);
            break;
          }
          case 7: {
            const id = await zeroHistory();
            await archive('b');
            const before = await x.db.snapshot();
            await expect(x.edit(id, { amount: 49000 })).rejects.toThrow();
            expect(await x.db.snapshot()).toEqual(before);
            break;
          }
          case 8:
            await x.c.saveEntity('wallets', { ...initial.wallets[0], openingBalance: 1200000 });
            expect(await x.view()).toMatchObject({ liquid: 1200000, grossIncome: 0 });
            expect((await x.db.snapshot()).transactions).toHaveLength(0);
            break;
          case 9:
            await x.expense(50000);
            {
              const before = await x.db.snapshot();
              await expect(
                x.c.saveEntity('wallets', { ...initial.wallets[0], openingBalance: 1200000 }),
              ).rejects.toThrow();
              expect(await x.db.snapshot()).toEqual(before);
            }
            break;
          case 10:
          case 11: {
            await x.c.reconcile('a', n === 10 ? 950000 : 1100000, 1000000, 'reconcile');
            const s = await x.db.snapshot();
            expect(s.transactions).toHaveLength(1);
            expect(s.transactions[0]).toMatchObject({
              type: 'adjustment',
              amount: n === 10 ? 50000 : 100000,
              adjustmentSign: n === 10 ? -1 : 1,
              date: '2026-11-30',
            });
            expect(balances(s).get('a')).toBe(n === 10 ? 950000 : 1100000);
            expect(s.wallets[0].openingBalance).toBe(1000000);
            expect(report(s, s.periods[0])).toMatchObject({ grossExpense: 0, grossIncome: 0 });
            break;
          }
          case 12:
            await x.c.reconcile('a', 1000000, 1000000, 'noop');
            expect(await x.db.snapshot()).toEqual(initial);
            break;
          case 13:
            await x.expense(20000);
            {
              const before = await x.db.snapshot();
              await expect(x.c.reconcile('a', 950000, 1000000, 'stale')).rejects.toMatchObject({
                code: 'conflict',
              });
              expect(await x.db.snapshot()).toEqual(before);
              expect(balances(before).get('a')).toBe(980000);
              await x.c.reconcile('a', 950000, 980000, 'reconfirm');
              const after = await x.db.snapshot();
              expect(after.transactions.find((t) => t.type === 'adjustment')).toMatchObject({
                amount: 30000,
                adjustmentSign: -1,
              });
              expect(balances(after).get('a')).toBe(950000);
              expect(report(after, after.periods[0])).toMatchObject({
                grossExpense: 20000,
                grossIncome: 0,
              });
            }
            break;
          case 14:
            await x.expense(50000);
            await x.c.saveEntity('categories', { ...initial.categories[0], archivedAt: now });
            {
              const s = await x.db.snapshot();
              expect(s.transactions[0]).toMatchObject({ categoryId: 'food', amount: 50000 });
              expect(s.categories.find((c) => c.id === 'food')!.name).toBe('Ăn uống');
              expect((await x.view()).grossExpense).toBe(50000);
            }
            break;
          case 15:
            await x.c.saveEntity('settings', { key: 'defaultWallet', value: 'b' });
            await archive('b');
            expect(
              (await x.db.snapshot()).settings.find((r) => r.key === 'defaultWallet')!.value,
            ).toBe('a');
            break;
          case 16:
            await x.c.saveEntity('wallets', { ...initial.wallets[0], protected: true });
            expect(await x.view()).toMatchObject({
              assets: 1000000,
              liquid: 0,
              protectedBalance: 1000000,
              grossExpense: 0,
            });
            expect((await x.db.snapshot()).transactions).toHaveLength(0);
            break;
          default:
            throw new Error('Missing wallet oracle');
        }
      } finally {
        await x.close();
      }
    });
for (const backend of ['indexeddb', 'sqlite'])
  it('TIME-010 complete every skipped interval and no real transactions ' + backend, async () => {
    const x = await context(backend);
    try {
      await x.c.saveEntity('templates', {
        id: 'monthly',
        name: 'Ngày31',
        defaultAmount: 100000,
        dayOfMonth: 31,
        active: true,
      });
      x.at('2027-02-02T03:00:00.000Z');
      await x.c.tick();
      const s = await x.db.snapshot();
      expect(s.periods.map((p) => [p.start, p.endExclusive])).toEqual([
        ['2026-11-01', '2026-12-01'],
        ['2026-12-01', '2027-01-01'],
        ['2027-01-01', '2027-02-01'],
        ['2027-02-01', '2027-03-01'],
      ]);
      expect(
        s.obligations
          .filter((o) => o.templateId === 'monthly')
          .map((o) => o.dueDate)
          .sort(),
      ).toEqual(['2026-12-31', '2027-01-31', '2027-02-28']);
      expect(s.transactions).toHaveLength(0);
      await x.c.tick();
      expect(await x.db.snapshot()).toEqual(s);
    } finally {
      await x.close();
    }
  });
for (const backend of ['indexeddb', 'sqlite'])
  for (const amount of [500000, 450000])
    it(
      'WISH-007 WISH-008 WISH-010 WISH-011 complete exact conversion and reversal amount=' +
        amount +
        ' ' +
        backend,
      async () => {
        const x = await context(backend, basic());
        try {
          await x.c.saveEntity('wishlist', {
            id: 'wish',
            name: 'Tai nghe',
            estimatedAmount: 500000,
            createdAt: now,
            reviewAfter: '2026-12-02T03:00:00.000Z',
            status: 'pending',
          });
          const results = await Promise.allSettled([
            x.expense(amount, { wishlistId: 'wish' }),
            x.expense(amount, { wishlistId: 'wish' }),
          ]);
          expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
          expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
          let s = await x.db.snapshot();
          expect(s.transactions).toHaveLength(1);
          expect(s.transactions[0]).toMatchObject({ amount, wishlistId: 'wish' });
          expect(s.wishlist[0]).toMatchObject({
            status: 'purchased',
            transactionId: s.transactions[0].id,
            estimatedAmount: 500000,
          });
          expect(balances(s).get('a')).toBe(amount === 500000 ? 500000 : 550000);
          await x.remove(s.transactions[0].id);
          s = await x.db.snapshot();
          expect(s.transactions).toHaveLength(0);
          expect(s.wishlist[0]).toMatchObject({
            status: 'pending',
            reviewAfter: '2026-12-02T03:00:00.000Z',
          });
          expect(s.wishlist[0].transactionId).toBeUndefined();
          expect(balances(s).get('a')).toBe(1000000);
        } finally {
          await x.close();
        }
      },
    );
