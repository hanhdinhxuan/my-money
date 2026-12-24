// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { it, expect, afterEach, vi } from 'vitest';
import { MoneyDB } from '../../src/infrastructure/db';
import { Commands } from '../../src/application/commands';
import { replaceData } from '../../src/application/replace-data';
import {
  writeDraft,
  readDraft,
  snapshotDrafts,
  flushDrafts,
} from '../../src/infrastructure/drafts';
import { emptySnapshot } from '../../src/domain/model';
import { fixture, tx, clock } from '../fixture';
const databases: MoneyDB[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await flushDrafts();
  localStorage.clear();
  for (const db of databases.splice(0)) {
    db.close();
    await db.delete();
  }
});
async function setup() {
  const db = new MoneyDB('replace-safe-' + crypto.randomUUID());
  databases.push(db);
  const c = new Commands(db, clock);
  await c.replace(fixture());
  writeDraft(
    'money-draft:transaction',
    JSON.stringify({ amount: '50000', operationId: 'attempt', saveAttempted: 'true' }),
  );
  writeDraft('money-draft:entity:test', 'draft2');
  localStorage.setItem('unrelated', 'kept');
  return { db, c, before: await db.snapshot(), drafts: snapshotDrafts() };
}
it.each(['restore', 'reset'])(
  'REG-0046 %s draft clear failure never commits replacement and retains all ledger stores',
  async (action) => {
    const { db, c, before, drafts } = await setup();
    const original = Storage.prototype.removeItem;
    const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (
      this: Storage,
      key: string,
    ) {
      if (key === 'money-draft:entity:test')
        throw new DOMException('Synthetic denied draft cleanup', 'SecurityError');
      return original.call(this, key);
    });
    const error = await replaceData(
      c,
      action === 'reset' ? emptySnapshot() : { ...fixture(), transactions: [tx({ id: 'new' })] },
    ).catch((error) => error);
    expect(await db.snapshot()).toEqual(before);
    expect(error).toMatchObject({ code: 'storage' });
    expect(error.message).toMatch(/Dữ liệu chính chưa thay đổi/);
    expect(snapshotDrafts()).toEqual(drafts);
    expect(localStorage.getItem('unrelated')).toBe('kept');
    remove.mockRestore();
    await flushDrafts();
    expect(readDraft('money-draft:entity:test')).toBe('draft2');
  },
);
it('REG-0046 mid-transaction failure restores prior drafts and rolls back every DB store', async () => {
  const { db, c, before, drafts } = await setup();
  const fault = () => {
    throw new DOMException('Synthetic DB quota', 'QuotaExceededError');
  };
  db.table('transactions').hook('creating', fault);
  try {
    await expect(
      replaceData(c, { ...fixture(), transactions: [tx({ id: 'new' })] }),
    ).rejects.toThrow();
    expect(await db.snapshot()).toEqual(before);
    expect(snapshotDrafts()).toEqual(drafts);
  } finally {
    db.table('transactions').hook('creating').unsubscribe(fault);
  }
});
it('REG-0046 successful replacement clears only drafts and retains unrelated local storage', async () => {
  const { db, c } = await setup();
  const next = { ...fixture(), transactions: [tx({ id: 'new' })] };
  await replaceData(c, next);
  expect(await db.snapshot()).toEqual(next);
  expect(snapshotDrafts()).toEqual({});
  expect(localStorage.getItem('unrelated')).toBe('kept');
});
