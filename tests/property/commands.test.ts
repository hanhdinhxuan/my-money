import 'fake-indexeddb/auto';
import { it, expect, vi } from 'vitest';
vi.mock('@capacitor-community/sqlite', () => import('../sqlite-driver'));
import { NativeMoneyDB } from '../../src/infrastructure/native-sqlite';
import fc from 'fast-check';
import { randomInt } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fixture, tx, payload, clock } from '../fixture';
import { MoneyDB } from '../../src/infrastructure/db';
import { Commands } from '../../src/application/commands';
import { balances, report, overview } from '../../src/domain/finance';
type RecordModel = {
  type: 'income' | 'expense' | 'transfer' | 'adjustment' | 'refund';
  amount: number;
  reverse?: boolean;
  original?: string;
  revision: number;
};
const seeds = [20261130, randomInt(1, 2147483647)];
mkdirSync('artifacts/test-reports/property', { recursive: true });
writeFileSync(
  'artifacts/test-reports/property/seeds.json',
  JSON.stringify({ seeds, pureRuns: 1000, modelRunsPerSeed: 100, commands: 30 }),
);
for (const backend of ['indexeddb', 'sqlite'])
  for (const [index, seed] of seeds.entries())
    it(`PROP-005 PROP-010 command model 100×30 backend=${backend} seedKind=${index === 0 ? 'fixed' : 'random'}`, async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(
            fc.record({
              kind: fc.integer({ min: 0, max: 8 }),
              amount: fc.integer({ min: 1, max: 100000 }),
              reverse: fc.boolean(),
            }),
            { minLength: 30, maxLength: 30 },
          ),
          async (actions) => {
            const db =
              backend === 'sqlite'
                ? new NativeMoneyDB()
                : new MoneyDB('model-' + crypto.randomUUID());
            const c = new Commands(db, clock);
            const model = new Map<string, RecordModel>();
            let last: { input: Record<string, unknown>; op: string; id: string } | undefined;
            try {
              await c.replace(fixture());
              for (const action of actions) {
                let input: Record<string, unknown> | undefined;
                const n = action.amount;
                switch (action.kind) {
                  case 0:
                    input = payload(tx({ type: 'income', amount: n }));
                    break;
                  case 1:
                    input = payload(tx({ amount: n }));
                    break;
                  case 2:
                    input = payload(
                      tx({
                        type: 'transfer',
                        amount: n,
                        walletId: action.reverse ? 'b' : 'a',
                        toWalletId: action.reverse ? 'a' : 'b',
                      }),
                    );
                    break;
                  case 3:
                    input = payload(
                      tx({
                        type: 'adjustment',
                        amount: n,
                        adjustmentSign: action.reverse ? -1 : 1,
                      }),
                    );
                    break;
                  case 4: {
                    const original = [...model].find(
                      ([id, r]) =>
                        r.type === 'expense' &&
                        [...model.values()]
                          .filter((r) => r.original === id)
                          .reduce((a, r) => a + r.amount, 0) < r.amount,
                    );
                    if (!original) break;
                    const used = [...model.values()]
                      .filter((r) => r.original === original[0])
                      .reduce((a, r) => a + r.amount, 0);
                    input = payload(
                      tx({
                        type: 'refund',
                        refundOf: original[0],
                        amount: Math.min(n, original[1].amount - used),
                      }),
                    );
                    break;
                  }
                  case 5: {
                    const row = [...model].find(
                      ([id, r]) =>
                        r.type === 'expense' && ![...model.values()].some((x) => x.original === id),
                    );
                    if (!row) break;
                    await c.saveTransaction(payload(tx({ amount: n })), crypto.randomUUID(), {
                      id: row[0],
                      revision: row[1].revision,
                    });
                    row[1].amount = n;
                    row[1].revision++;
                    break;
                  }
                  case 6: {
                    const row = [...model].find(
                      ([id]) => ![...model.values()].some((x) => x.original === id),
                    );
                    if (!row) break;
                    await c.deleteTransaction(row[0], row[1].revision);
                    await c.deleteTransaction(row[0], row[1].revision);
                    model.delete(row[0]);
                    break;
                  }
                  case 7:
                    if (last && model.has(last.id))
                      expect(await c.saveTransaction(last.input, last.op)).toBe(last.id);
                    break;
                  case 8: {
                    const row = [...model][0];
                    if (!row) break;
                    const before = await db.snapshot();
                    await expect(
                      c.saveTransaction(payload(tx({ amount: n })), crypto.randomUUID(), {
                        id: row[0],
                        revision: 0,
                      }),
                    ).rejects.toThrow();
                    expect(await db.snapshot()).toEqual(before);
                    break;
                  }
                }
                if (input) {
                  const op = crypto.randomUUID(),
                    id = await c.saveTransaction(input, op);
                  const kind = input.type as RecordModel['type'];
                  model.set(id, {
                    type: kind,
                    amount: Number(input.amount),
                    reverse:
                      kind === 'transfer'
                        ? input.walletId === 'b'
                        : kind === 'adjustment'
                          ? input.adjustmentSign === -1
                          : false,
                    original: kind === 'refund' ? String(input.refundOf) : undefined,
                    revision: 1,
                  });
                  last = { input, op, id };
                }
                let a = 8000000,
                  b = 40000000,
                  gross = 0,
                  income = 0,
                  refunds = 0;
                for (const r of model.values()) {
                  switch (r.type) {
                    case 'expense':
                      a -= r.amount;
                      gross += r.amount;
                      break;
                    case 'income':
                      a += r.amount;
                      income += r.amount;
                      break;
                    case 'transfer':
                      a += r.reverse ? r.amount : -r.amount;
                      b += r.reverse ? -r.amount : r.amount;
                      break;
                    case 'adjustment':
                      a += r.reverse ? -r.amount : r.amount;
                      break;
                    case 'refund':
                      a += r.amount;
                      refunds += r.amount;
                      break;
                  }
                }
                const s = await db.snapshot();
                expect([...balances(s).values()]).toEqual([a, b]);
                expect(report(s, s.periods[0])).toMatchObject({
                  grossIncome: income,
                  grossExpense: gross,
                  refunds,
                  netExpense: gross - refunds,
                });
              }
            } finally {
              if (db instanceof MoneyDB) {
                db.close();
                await db.delete();
              } else await db.close();
            }
          },
        ),
        { numRuns: 100, seed },
      );
    }, 60000);
for (const backend of ['indexeddb', 'sqlite'])
  it(
    'PROP-006 PROP-007 generated linked payment/refund/edit/delete and reserve exact transitions ' +
      backend,
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 1000000 }),
          fc.integer({ min: 1, max: 1000000 }),
          async (a, b) => {
            const db =
                backend === 'sqlite'
                  ? new NativeMoneyDB()
                  : new MoneyDB('links-' + crypto.randomUUID()),
              c = new Commands(db, clock);
            try {
              await c.replace(fixture());
              const pay = await c.saveTransaction(
                payload(tx({ amount: a, budgetClass: 'fixed', obligationId: 'rent' })),
                'pay',
              );
              const r = Math.min(a, b);
              const refund = await c.saveTransaction(
                payload(tx({ type: 'refund', refundOf: pay, budgetClass: 'fixed', amount: r })),
                'refund',
              );
              let s = await db.snapshot();
              expect(overview(s, s.periods[0], '2026-11-30').obligations).toBe(
                Math.max(0, 3000000 - a + r),
              );
              await c.deleteTransaction(refund, 1);
              await c.deleteTransaction(pay, 1);
              const tr = payload(
                tx({ type: 'transfer', toWalletId: 'b', reserveId: 'reserve', amount: a }),
              );
              const id = await c.saveTransaction(tr, 'transfer');
              await c.saveTransaction({ ...tr, amount: b }, 'edit', { id, revision: 1 });
              s = await db.snapshot();
              expect(overview(s, s.periods[0], '2026-11-30').reserves).toBe(
                Math.max(0, 1000000 - b),
              );
              expect([...balances(s).values()].reduce((a, b) => a + b, 0)).toBe(48000000);
              await c.deleteTransaction(id, 2);
              s = await db.snapshot();
              expect(overview(s, s.periods[0], '2026-11-30')).toMatchObject({
                reserves: 1000000,
                obligations: 3000000,
                assets: 48000000,
              });
            } finally {
              if (db instanceof MoneyDB) {
                db.close();
                await db.delete();
              } else await db.close();
            }
          },
        ),
        { numRuns: 1000, seed: 20261130 },
      );
    },
    60000,
  );
