import 'fake-indexeddb/auto';
import { it, expect, afterEach } from 'vitest';
import { Commands, canonical } from '../../src/application/commands';
import { MoneyDB } from '../../src/infrastructure/db';
import { clock } from '../fixture';
import { balances, report } from '../../src/domain/finance';
import { setting } from '../../src/domain/model';
const databases: MoneyDB[] = [];
function setup() {
  const db = new MoneyDB('onboarding-v5-' + crypto.randomUUID());
  databases.push(db);
  return { db, commands: new Commands(db, clock) };
}
afterEach(async () => {
  for (const db of databases.splice(0)) {
    db.close();
    await db.delete();
  }
});
it('REG-0033 chosen wallet kind/protection and first cycle persist; opening never becomes income', async () => {
  const { db, commands } = setup();
  const id = await commands.onboard('Tiền mặt', 8000000, 4500000, 'setup', {
    kind: 'cash',
    protected: false,
    cycleDay: 5,
  });
  const s = await db.snapshot();
  expect(s.wallets).toHaveLength(1);
  expect(s.wallets[0]).toMatchObject({
    id,
    name: 'Tiền mặt',
    kind: 'cash',
    protected: false,
    openingBalance: 8000000,
    openedOn: '2026-11-30',
  });
  expect(s.transactions).toEqual([]);
  expect([...balances(s).values()]).toEqual([8000000]);
  expect(report(s, s.periods[0])).toMatchObject({ grossIncome: 0, grossExpense: 0 });
  expect(setting(s, 'cycleDay')).toBe(5);
  expect(s.periods).toEqual([
    {
      id: '2026-11-05',
      start: '2026-11-05',
      endExclusive: '2026-12-05',
      flexibleLimit: 4500000,
      cycleDay: 5,
    },
  ]);
  expect(
    await commands.onboard('Tiền mặt', 8000000, 4500000, 'setup', {
      kind: 'cash',
      protected: false,
      cycleDay: 5,
    }),
  ).toBe(id);
  expect(await db.snapshot()).toEqual(s);
  await expect(
    commands.onboard('Tiền mặt', 8000000, 4500000, 'setup', {
      kind: 'bank',
      protected: false,
      cycleDay: 5,
    }),
  ).rejects.toThrow();
  expect(await db.snapshot()).toEqual(s);
});
it('REG-0033 legacy default onboarding receipt remains compatible with explicit wizard defaults', async () => {
  const { db, commands } = setup();
  const id = await commands.onboard('Ngân hàng', 1000000, null, 'legacy');
  const s = await db.snapshot();
  expect(s.receipts[0].fingerprint).toBe(canonical(['Ngân hàng', 1000000, null]));
  expect(
    await commands.onboard('Ngân hàng', 1000000, null, 'legacy', {
      kind: 'bank',
      protected: false,
      cycleDay: 1,
    }),
  ).toBe(id);
  expect(await db.snapshot()).toEqual(s);
});
it('REG-0033 protected opening is actual cash, not income or liquid allowance; invalid cycle rolls back', async () => {
  const { db, commands } = setup();
  const before = await db.snapshot();
  await expect(
    commands.onboard('Ví', 1000000, null, 'bad', { kind: 'bank', protected: true, cycleDay: 0 }),
  ).rejects.toThrow();
  expect(await db.snapshot()).toEqual(before);
  await commands.onboard('Ví', 1000000, null, 'good', {
    kind: 'bank',
    protected: true,
    cycleDay: 31,
  });
  const s = await db.snapshot();
  expect(s.wallets[0].protected).toBe(true);
  expect(balances(s).get(s.wallets[0].id)).toBe(1000000);
  expect(report(s, s.periods[0]).grossIncome).toBe(0);
  expect(s.transactions).toHaveLength(0);
  expect(s.periods[0]).toMatchObject({
    start: '2026-11-30',
    endExclusive: '2026-12-31',
    flexibleLimit: null,
    cycleDay: 31,
  });
});
