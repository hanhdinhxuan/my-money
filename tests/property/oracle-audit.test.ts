import 'fake-indexeddb/auto';
import { it, expect, vi } from 'vitest';
import fc from 'fast-check';
import { fixture, payload, tx, clock } from '../fixture';
import { MoneyDB } from '../../src/infrastructure/db';
import { NativeMoneyDB } from '../../src/infrastructure/native-sqlite';
import { Commands } from '../../src/application/commands';
import { periodFor } from '../../src/domain/model';
vi.mock('@capacitor-community/sqlite', () => import('../sqlite-driver'));
it('PROP-009 independent calendar oracle enumerates every day of 1000 generated months', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 2024, max: 2032 }),
      fc.integer({ min: 0, max: 11 }),
      fc.integer({ min: 1, max: 31 }),
      (year, month, cycle) => {
        const anchor = (offset: number) => {
          const last = new Date(Date.UTC(year, month + offset + 1, 0)).getUTCDate();
          return new Date(Date.UTC(year, month + offset, Math.min(cycle, last)))
            .toISOString()
            .slice(0, 10);
        };
        const first = anchor(0),
          previous = anchor(-1),
          next = anchor(1),
          lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
        for (let day = 1; day <= lastDay; day++) {
          const date = new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
          const expected =
            date >= first
              ? { start: first, endExclusive: next }
              : { start: previous, endExclusive: first };
          expect(periodFor(date, cycle)).toMatchObject(expected);
        }
      },
    ),
    { numRuns: 1000, seed: 20261201 },
  );
});
for (const backend of ['indexeddb', 'sqlite'])
  it(
    'PROP-012 invalid generated command preserves every persisted store ' + backend,
    async () => {
      const db =
          backend === 'sqlite'
            ? new NativeMoneyDB()
            : new MoneyDB('invalid-' + crypto.randomUUID()),
        c = new Commands(db, clock);
      await c.replace(fixture());
      const before = await db.snapshot();
      try {
        await fc.assert(
          fc.asyncProperty(
            fc.oneof(
              fc.integer({ min: -1000000, max: 0 }),
              fc.integer({ min: 1000000000001, max: 2000000000000 }),
              fc.double({ min: 0, max: 1000, noNaN: true }).filter((n) => !Number.isInteger(n)),
              fc.constantFrom(NaN, Infinity, -Infinity),
            ),
            async (amount) => {
              await expect(
                c.saveTransaction(payload(tx({ amount })), crypto.randomUUID()),
              ).rejects.toThrow();
              expect(await db.snapshot()).toEqual(before);
            },
          ),
          { numRuns: 1000, seed: 20261201 },
        );
      } finally {
        await db.close();
        if (db instanceof MoneyDB) await db.delete();
      }
    },
    30000,
  );
for (const backend of ['indexeddb', 'sqlite'])
  it(
    'PROP-012 generated invalid backup families reject actual restore without changing persisted stores ' +
      backend,
    async () => {
      const db =
          backend === 'sqlite'
            ? new NativeMoneyDB()
            : new MoneyDB('restore-invalid-' + crypto.randomUUID()),
        c = new Commands(db, clock);
      await c.replace(fixture());
      const before = await db.snapshot();
      try {
        await fc.assert(
          fc.asyncProperty(
            fc.integer({ min: 0, max: 7 }),
            fc.integer({ min: 1, max: 1000000 }),
            async (kind, amount) => {
              const invalid = fixture();
              switch (kind) {
                case 0:
                  invalid.wallets.push({ ...invalid.wallets[0] });
                  break;
                case 1:
                  invalid.transactions = [tx({ amount, walletId: 'missing' })];
                  break;
                case 2:
                  invalid.transactions = [tx({ type: 'transfer', amount, toWalletId: 'a' })];
                  break;
                case 3:
                  invalid.transactions = [
                    tx({ id: 'original', amount }),
                    tx({ type: 'refund', refundOf: 'original', amount: amount + 1 }),
                  ];
                  break;
                case 4:
                  invalid.periods.push({ ...invalid.periods[0], id: 'overlap' });
                  break;
                case 5:
                  invalid.wishlist = [
                    {
                      id: 'broken',
                      name: 'Broken',
                      estimatedAmount: amount,
                      createdAt: clock.now().toISOString(),
                      reviewAfter: clock.now().toISOString(),
                      status: 'purchased',
                      transactionId: 'missing',
                    },
                  ];
                  break;
                case 6:
                  invalid.transactions = [tx({ amount: amount + 0.5 })];
                  break;
                case 7:
                  invalid.categoryCaps = [
                    { id: 'cap', periodId: 'missing', categoryId: 'food', limit: amount },
                  ];
                  break;
              }
              const { exportJSON, parseBackup } = await import('../../src/infrastructure/backup');
              const raw = exportJSON(invalid, clock.now());
              await expect(async () => c.replace(parseBackup(raw, '2026-11-30'))).rejects.toThrow();
              expect(await db.snapshot()).toEqual(before);
            },
          ),
          { numRuns: 1000, seed: 20261202 },
        );
      } finally {
        await db.close();
        if (db instanceof MoneyDB) await db.delete();
      }
    },
  );
