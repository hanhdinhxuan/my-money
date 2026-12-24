import 'fake-indexeddb/auto';
import { it, expect, vi } from 'vitest';
vi.mock('@capacitor-community/sqlite', () => import('../sqlite-driver'));
import fc from 'fast-check';
import { MoneyDB } from '../../src/infrastructure/db';
import { NativeMoneyDB } from '../../src/infrastructure/native-sqlite';
import { Commands } from '../../src/application/commands';
import { balances, report, overview } from '../../src/domain/finance';
import { exportJSON, parseBackup } from '../../src/infrastructure/backup';
import { fixture, tx, payload } from '../fixture';
type Row = {
  type: 'expense' | 'income' | 'transfer' | 'adjustment' | 'refund';
  amount: number;
  wallet: 'a' | 'b';
  to?: 'a' | 'b';
  date: string;
  revision: number;
  sign?: 1 | -1;
  refundOf?: string;
  operationId: string;
};
for (const backend of ['indexeddb', 'sqlite'])
  it(
    'REG-0099 independent BigInt multi-period command lifecycle model ' + backend,
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(
            fc.record({
              kind: fc.integer({ min: 0, max: 9 }),
              amount: fc.oneof(
                fc.constantFrom(1, 999999999999, 1000000000000),
                fc.integer({ min: 1, max: 1000000 }),
              ),
              reverse: fc.boolean(),
            }),
            { minLength: 30, maxLength: 30 },
          ),
          async (actions) => {
            const db =
              backend === 'sqlite'
                ? new NativeMoneyDB()
                : new MoneyDB('lifecycle-model-' + crypto.randomUUID());
            let day = '2026-11-30';
            const c = new Commands(db, { now: () => new Date(day + 'T03:00:00Z') }),
              model = new Map<string, Row>(),
              operations = new Map<string, string>();
            let sequence = 0;
            const s = fixture();
            s.obligations = [];
            s.reserves = [];
            s.wallets.push({ ...s.wallets[0], id: 'c', name: 'Ví rỗng', openingBalance: 0 });
            await c.replace(s);
            try {
              for (const action of actions) {
                const op = 'step-' + sequence++,
                  wallet = action.reverse ? 'b' : 'a';
                if (action.kind <= 3) {
                  const type = (['expense', 'income', 'transfer', 'adjustment'] as const)[
                      action.kind
                    ],
                    to = wallet === 'a' ? 'b' : 'a',
                    sign: 1 | -1 = action.reverse ? -1 : 1;
                  const input = payload(
                    tx({
                      type,
                      amount: action.amount,
                      walletId: wallet,
                      date: day,
                      ...(type === 'transfer' ? { toWalletId: to } : {}),
                      ...(type === 'adjustment' ? { adjustmentSign: sign } : {}),
                    }),
                  );
                  const id = await c.saveTransaction(input, op);
                  model.set(id, {
                    type,
                    amount: action.amount,
                    wallet,
                    date: day,
                    revision: 1,
                    operationId: op,
                    ...(type === 'transfer' ? { to } : {}),
                    ...(type === 'adjustment' ? { sign } : {}),
                  });
                  operations.set(op, id);
                  expect(await c.saveTransaction(input, op)).toBe(id);
                } else if (action.kind === 4) {
                  const original = [...model].find(
                    ([id, row]) =>
                      row.type === 'expense' && ![...model.values()].some((r) => r.refundOf === id),
                  );
                  if (original) {
                    const amount = Math.min(action.amount, original[1].amount);
                    const id = await c.saveTransaction(
                      payload(
                        tx({
                          type: 'refund',
                          refundOf: original[0],
                          amount,
                          walletId: wallet,
                          date: day,
                        }),
                      ),
                      op,
                    );
                    model.set(id, {
                      type: 'refund',
                      amount,
                      wallet,
                      date: day,
                      revision: 1,
                      refundOf: original[0],
                      operationId: op,
                    });
                    operations.set(op, id);
                  }
                } else if (action.kind === 5) {
                  const original = [...model].find(
                    ([id, row]) =>
                      row.type === 'expense' && ![...model.values()].some((r) => r.refundOf === id),
                  );
                  if (original) {
                    await c.saveTransaction(
                      payload(
                        tx({ type: 'expense', amount: action.amount, walletId: wallet, date: day }),
                      ),
                      op,
                      { id: original[0], revision: original[1].revision },
                    );
                    Object.assign(original[1], {
                      amount: action.amount,
                      wallet,
                      date: day,
                      revision: original[1].revision + 1,
                    });
                    operations.set(op, original[0]);
                  }
                } else if (action.kind === 6) {
                  const row = [...model].find(
                    ([id]) => ![...model.values()].some((r) => r.refundOf === id),
                  );
                  if (row) {
                    await c.deleteTransaction(row[0], row[1].revision, op);
                    await c.deleteTransaction(row[0], row[1].revision, op);
                    model.delete(row[0]);
                    operations.set(op, row[0]);
                  }
                } else if (action.kind === 7) {
                  const d = new Date(day + 'T12:00Z');
                  d.setUTCDate(d.getUTCDate() + 1);
                  day = d.toISOString().slice(0, 10);
                  await c.tick();
                } else if (action.kind === 8) {
                  const before = await db.snapshot();
                  await c.replace(parseBackup(exportJSON(before, new Date(day + 'T03:00Z')), day));
                  expect(await db.snapshot()).toEqual(before);
                  if (db instanceof MoneyDB) {
                    db.close();
                    await db.open();
                    expect(await db.snapshot()).toEqual(before);
                  }
                } else {
                  const before = await db.snapshot(),
                    empty = before.wallets.find((w) => w.id === 'c')!;
                  if (empty.archivedAt) {
                    const { archivedAt: _old, ...rest } = empty;
                    await c.saveEntity('wallets', rest);
                  } else
                    await c.saveEntity('wallets', { ...empty, archivedAt: day + 'T03:00:00Z' });
                }
                const actual = await db.snapshot(),
                  expected = new Map([
                    ['a', 8000000n],
                    ['b', 40000000n],
                    ['c', 0n],
                  ]);
                for (const row of model.values()) {
                  const amount = BigInt(row.amount);
                  expected.set(
                    row.wallet,
                    expected.get(row.wallet)! +
                      (row.type === 'income' || row.type === 'refund'
                        ? amount
                        : row.type === 'adjustment'
                          ? amount * BigInt(row.sign!)
                          : -amount),
                  );
                  if (row.type === 'transfer')
                    expected.set(row.to!, expected.get(row.to!)! + amount);
                }
                expect(Object.fromEntries(balances(actual))).toEqual(
                  Object.fromEntries([...expected].map(([id, n]) => [id, Number(n)])),
                );
                expect(actual.transactions).toHaveLength(model.size);
                expect(actual.receipts).toHaveLength(operations.size);
                for (const [id, row] of model)
                  expect(actual.transactions.find((t) => t.id === id)).toMatchObject({
                    type: row.type,
                    amount: row.amount,
                    walletId: row.wallet,
                    date: row.date,
                    revision: row.revision,
                    operationId: row.operationId,
                  });
                for (const [id, resultId] of operations)
                  expect(actual.receipts.find((r) => r.id === id)).toMatchObject({ resultId });
                for (const period of actual.periods) {
                  let income = 0n,
                    expense = 0n,
                    refund = 0n;
                  for (const row of model.values())
                    if (row.date >= period.start && row.date < period.endExclusive) {
                      if (row.type === 'income') income += BigInt(row.amount);
                      if (row.type === 'expense') expense += BigInt(row.amount);
                      if (row.type === 'refund') refund += BigInt(row.amount);
                    }
                  expect(report(actual, period)).toMatchObject({
                    grossIncome: Number(income),
                    grossExpense: Number(expense),
                    refunds: Number(refund),
                    netExpense: Number(expense - refund),
                  });
                  if (period.start <= day && day < period.endExclusive) {
                    const cash = expected.get('a')!,
                      budget =
                        period.flexibleLimit === null
                          ? cash
                          : BigInt(period.flexibleLimit) - (expense - refund),
                      limit = budget < cash ? budget : cash;
                    expect(overview(actual, period, day).available).toBe(
                      Number(limit > 0n ? limit : 0n),
                    );
                  }
                }
              }
            } finally {
              if (db instanceof MoneyDB) {
                db.close();
                await db.delete();
              } else await db.close();
            }
          },
        ),
        { numRuns: 100, seed: 20261204 },
      );
    },
    60000,
  );
