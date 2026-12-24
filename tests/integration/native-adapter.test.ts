import 'fake-indexeddb/auto';
import { it, expect, vi } from 'vitest';
import { fixture, payload, tx, clock } from '../fixture';
vi.mock('@capacitor-community/sqlite', () => import('../sqlite-driver'));
import { NativeMoneyDB } from '../../src/infrastructure/native-sqlite';
import { Commands } from '../../src/application/commands';
import { balances } from '../../src/domain/finance';
it('NATIVE-0010 SQLite adapter commits strict ledger and rejects stale/duplicate operations', async () => {
  const db = new NativeMoneyDB(),
    c = new Commands(db, clock);
  await c.replace(fixture());
  const p = payload(tx({}));
  const id = await c.saveTransaction(p, 'same');
  expect(await c.saveTransaction(p, 'same')).toBe(id);
  await expect(c.saveTransaction(p, 'edit', { id, revision: 0 })).rejects.toThrow();
  expect(balances(await db.snapshot()).get('a')).toBe(7950000);
});
it('NATIVE-0011 SQLite atomic session has read-your-writes parity', async () => {
  const db = new NativeMoneyDB();
  await db.open();
  await db.atomic(async (session) => {
    await session
      .table('wallets')
      .bulkPut(fixture().wallets as unknown as Record<string, unknown>[]);
    expect((await session.snapshot()).wallets).toEqual(fixture().wallets);
    await session.table('wallets').clear();
    expect((await session.snapshot()).wallets).toHaveLength(0);
  });
  expect((await db.snapshot()).wallets).toHaveLength(0);
});
it('NATIVE-0012 SQLite failure rolls back all preceding statements, queue remains usable', async () => {
  const db = new NativeMoneyDB(),
    c = new Commands(db, clock);
  await c.replace(fixture());
  const before = await db.snapshot();
  await expect(
    db.atomic(async (session) => {
      await session.table('wallets').clear();
      await session.table('receipts').bulkPut([
        { id: 'duplicate', resultId: '', fingerprint: '' },
        { id: 'other', data: undefined },
      ]);
      throw new Error('Injected precommit abort');
    }),
  ).rejects.toThrow();
  expect(await db.snapshot()).toEqual(before);
  await c.saveTransaction(payload(tx({})), 'after-failure');
  expect((await db.snapshot()).transactions).toHaveLength(1);
});
it('NATIVE-0013 SQLite serialized commands preserve concurrent refund bounds', async () => {
  const db = new NativeMoneyDB(),
    c = new Commands(db, clock);
  await c.replace(fixture());
  const id = await c.saveTransaction(payload(tx({ amount: 100000 })), 'expense');
  const p = payload(tx({ type: 'refund', refundOf: id, amount: 60000 }));
  const rs = await Promise.allSettled([c.saveTransaction(p, 'r1'), c.saveTransaction(p, 'r2')]);
  expect(rs.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect((await db.snapshot()).transactions).toHaveLength(2);
});
it('NATIVE-0011 EXT-0012 flushed committed writes notify once; rolled back writes never notify', async () => {
  const target = new EventTarget(),
    changed = vi.fn();
  vi.stubGlobal('window', target);
  target.addEventListener('money-native-change', changed);
  const db = new NativeMoneyDB();
  try {
    await db.atomic(async (s) => {
      await s.table('wallets').bulkPut(fixture().wallets as unknown as Record<string, unknown>[]);
      expect((await s.snapshot()).wallets).toHaveLength(2);
    });
    expect(changed).toHaveBeenCalledTimes(1);
    await expect(
      db.atomic(async (s) => {
        await s.table('wallets').clear();
        expect((await s.snapshot()).wallets).toHaveLength(0);
        throw new Error('abort after flush');
      }),
    ).rejects.toThrow();
    expect(changed).toHaveBeenCalledTimes(1);
    expect((await db.snapshot()).wallets).toHaveLength(2);
  } finally {
    vi.unstubAllGlobals();
    await db.close();
  }
});
for (const backend of ['sqlite', 'indexeddb'])
  it(
    'EXT-0015 historical cycle backfill never applies future cycle retroactively ' + backend,
    async () => {
      let db: import('../../src/infrastructure/persistence').MoneyRepository & {
        close: () => unknown;
      };
      let cleanup: () => Promise<void>;
      if (backend === 'sqlite') {
        db = new NativeMoneyDB();
        cleanup = async () => {
          await db.close();
        };
      } else {
        const { MoneyDB } = await import('../../src/infrastructure/db');
        const web = new MoneyDB('cycle-' + crypto.randomUUID());
        db = web;
        cleanup = async () => {
          web.close();
          await web.delete();
        };
      }
      try {
        const c = new Commands(db, clock);
        await c.replace(fixture());
        await c.changeCycle(15);
        const future = new Commands(db, { now: () => new Date('2026-12-20T03:00:00.000Z') });
        await future.tick();
        await future.saveTransaction(payload(tx({ date: '2026-10-10' })), 'backdated-after-cycle');
        const s = await db.snapshot();
        expect(s.periods[0]).toMatchObject({
          start: '2026-10-01',
          endExclusive: '2026-11-01',
          cycleDay: 1,
        });
        expect(s.periods.slice(1, 4).map((p) => [p.start, p.endExclusive])).toEqual([
          ['2026-11-01', '2026-12-01'],
          ['2026-12-01', '2026-12-15'],
          ['2026-12-15', '2027-01-15'],
        ]);
      } finally {
        await cleanup();
      }
    },
  );
for (const backend of ['sqlite', 'indexeddb'])
  it(
    'EXT-0020 REG-0020 entity replacement preserves template boundary and wishlist creation metadata ' +
      backend,
    async () => {
      let db: import('../../src/infrastructure/persistence').MoneyRepository & {
        close: () => unknown;
      };
      let cleanup: () => Promise<void>;
      if (backend === 'sqlite') {
        db = new NativeMoneyDB();
        cleanup = async () => {
          await db.close();
        };
      } else {
        const { MoneyDB } = await import('../../src/infrastructure/db');
        const web = new MoneyDB('metadata-' + crypto.randomUUID());
        db = web;
        cleanup = async () => {
          web.close();
          await web.delete();
        };
      }
      try {
        const c = new Commands(db, clock);
        await c.replace(fixture());
        const template = {
          id: 'boundary',
          name: 'Mới',
          defaultAmount: 100000,
          dayOfMonth: 1,
          active: true,
        };
        await c.saveEntity('templates', template);
        expect((await db.snapshot()).templates[0].startsOn).toBe('2026-12-01');
        await c.saveEntity('templates', { ...template, name: 'Sửa' });
        await c.saveTransaction(payload(tx({ date: '2026-10-10' })), 'historical-after-recovery');
        let s = await db.snapshot();
        expect(s.templates[0].startsOn).toBe('2026-12-01');
        expect(s.obligations.filter((o) => o.templateId === 'boundary')).toHaveLength(0);
        const wish = {
          id: 'stable-wish',
          name: 'Wishlist',
          estimatedAmount: 100000,
          createdAt: '2026-11-01T03:00:00.000Z',
          reviewAfter: '2026-11-03T03:00:00.000Z',
          status: 'pending' as const,
        };
        await c.saveEntity('wishlist', wish);
        await c.saveEntity('wishlist', {
          ...wish,
          name: 'Sửa wishlist',
          createdAt: '2026-11-30T03:00:00.000Z',
          reviewAfter: '2026-12-02T03:00:00.000Z',
        });
        s = await db.snapshot();
        expect(s.wishlist[0]).toMatchObject({
          name: 'Sửa wishlist',
          createdAt: wish.createdAt,
          reviewAfter: wish.reviewAfter,
        });
        expect(s.transactions).toHaveLength(1);
      } finally {
        await cleanup();
      }
    },
  );
it('REG-0108 native snapshot bounds bridge payload and preserves every page and store', async () => {
  const { Connection } = await import('../sqlite-driver'),
    original = Connection.prototype.query,
    counts: number[] = [];
  const spy = vi.spyOn(Connection.prototype, 'query').mockImplementation(async function (
    this: InstanceType<typeof Connection>,
    ...args: Parameters<typeof original>
  ) {
    const result = await original.apply(this, args);
    counts.push(result.values.length);
    return result;
  });
  const db = new NativeMoneyDB();
  try {
    await db.open();
    const rows = Array.from({ length: 2201 }, (_, i) =>
        tx({ id: 'page-' + i, operationId: 'op-' + i, amount: i + 1 }),
      ),
      receipts = rows.map((t) => ({
        id: t.operationId,
        resultId: t.id,
        fingerprint: 'test-' + t.id,
      }));
    await db.atomic(async (session) => {
      await session.table('transactions').bulkPut(rows as unknown as Record<string, unknown>[]);
      await session.table('receipts').bulkPut(receipts);
      await session
        .table('wallets')
        .bulkPut(fixture().wallets as unknown as Record<string, unknown>[]);
    });
    counts.length = 0;
    const actual = await db.snapshot();
    expect(actual.transactions.slice().sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      rows.slice().sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(actual.receipts.slice().sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      receipts.slice().sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(actual.wallets).toEqual(fixture().wallets);
    expect(Math.max(...counts)).toBeLessThanOrEqual(1000);
  } finally {
    spy.mockRestore();
    await db.close();
  }
});
it('REG-0108 native keyset pages respect SQLite order for BMP and supplementary Unicode IDs', async () => {
  const db = new NativeMoneyDB();
  try {
    await db.open();
    const rows = Array.from({ length: 1001 }, (_, i) => ({
      id: (i < 500 ? '\ue000' : '😀') + String(i).padStart(4, '0'),
      resultId: 'tx-' + i,
      fingerprint: 'unicode-' + i,
    }));
    await db.atomic(async (s) => {
      await s.table('receipts').bulkPut(rows);
    });
    const after = await db.snapshot();
    expect(after.receipts).toHaveLength(rows.length);
    expect(new Map(after.receipts.map((r) => [r.id, r]))).toEqual(
      new Map(rows.map((r) => [r.id, r])),
    );
  } finally {
    await db.close();
  }
});
it('REG-0108 native bulk writes bound bridge requests and roll back all earlier batches', async () => {
  const { Connection } = await import('../sqlite-driver'),
    original = Connection.prototype.executeSet,
    sizes: number[] = [];
  let fail = true;
  const spy = vi.spyOn(Connection.prototype, 'executeSet').mockImplementation(async function (
    this: InstanceType<typeof Connection>,
    set: Parameters<typeof original>[0],
  ) {
    sizes.push(set.length);
    const result = await original.call(this, set);
    if (fail && sizes.length === 2) throw new Error('Synthetic failure after actual second batch');
    return result;
  });
  const db = new NativeMoneyDB(),
    rows = Array.from({ length: 2201 }, (_, i) => ({
      id: 'bulk-' + i,
      resultId: 'tx-' + i,
      fingerprint: 'payload-' + i,
    }));
  try {
    await db.open();
    await expect(
      db.atomic(async (s) => {
        await s.table('receipts').bulkPut(rows);
      }),
    ).rejects.toThrow('Synthetic failure');
    expect((await db.snapshot()).receipts).toEqual([]);
    fail = false;
    sizes.length = 0;
    await db.atomic(async (s) => {
      await s.table('receipts').bulkPut(rows);
      expect((await s.snapshot()).receipts).toHaveLength(2201);
    });
    expect(new Map((await db.snapshot()).receipts.map((r) => [r.id, r]))).toEqual(
      new Map(rows.map((r) => [r.id, r])),
    );
    expect(Math.max(...sizes)).toBeLessThanOrEqual(1000);
    expect(sizes.length).toBeGreaterThan(1);
  } finally {
    spy.mockRestore();
    await db.close();
  }
});
