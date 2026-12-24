import { it, expect } from 'vitest';
import { fixture, tx } from '../fixture';
import { projectTransactionBalances } from '../../src/domain/finance';
it('REG-0029 replacement removes old transfer effect and warns for its newly negative destination', () => {
  const s = fixture();
  s.wallets[0].openingBalance = 1000000;
  s.wallets[1].openingBalance = 0;
  s.transactions = [tx({ id: 'old', type: 'transfer', toWalletId: 'b', amount: 200000 })];
  const before = structuredClone(s);
  const p = projectTransactionBalances(
    s,
    tx({ id: 'old', type: 'transfer', walletId: 'b', toWalletId: 'a', amount: 200000 }),
    'old',
  );
  expect([...p.before.values()]).toEqual([800000, 200000]);
  expect([...p.after.values()]).toEqual([1200000, -200000]);
  expect(p.worsenedNegativeWallets).toEqual([{ walletId: 'b', before: 200000, after: -200000 }]);
  expect(s).toEqual(before);
});
it.each(['income', 'refund'] as const)(
  'REG-0029 moving %s checks old recipient even when new wallet stays positive',
  (type) => {
    const s = fixture();
    s.wallets[0].openingBalance = 0;
    s.wallets[1].openingBalance = 1000000;
    s.transactions = [
      ...(type === 'refund' ? [tx({ id: 'original', walletId: 'b', amount: 600000 })] : []),
      tx({
        id: 'old',
        type,
        amount: 600000,
        ...(type === 'refund' ? { refundOf: 'original' } : {}),
      }),
      tx({ amount: 500000 }),
    ];
    const p = projectTransactionBalances(
      s,
      tx({
        id: 'old',
        type,
        walletId: 'b',
        amount: 600000,
        ...(type === 'refund' ? { refundOf: 'original' } : {}),
      }),
      'old',
    );
    expect([...p.before.values()]).toEqual(
      type === 'refund' ? [100000, 400000] : [100000, 1000000],
    );
    expect([...p.after.values()]).toEqual(
      type === 'refund' ? [-500000, 1000000] : [-500000, 1600000],
    );
    expect(p.worsenedNegativeWallets).toEqual([{ walletId: 'a', before: 100000, after: -500000 }]);
  },
);
it.each([600000, 500000, 1100000])(
  'REG-0029 expense replacement %s uses projected balance instead of subtracting twice',
  (amount) => {
    const s = fixture();
    s.wallets[0].openingBalance = 1000000;
    s.transactions = [tx({ id: 'old', amount: 600000 })];
    const p = projectTransactionBalances(s, tx({ id: 'old', amount }), 'old');
    const expected = new Map([
      [600000, 400000],
      [500000, 500000],
      [1100000, -100000],
    ]).get(amount)!;
    expect(p.after.get('a')).toBe(expected);
    expect(p.worsenedNegativeWallets).toEqual(
      amount === 1100000 ? [{ walletId: 'a', before: 400000, after: -100000 }] : [],
    );
  },
);
it('REG-0029 unchanged/improved negative wallet does not falsely require new confirmation', () => {
  const s = fixture();
  s.wallets[0].openingBalance = 0;
  s.transactions = [tx({ id: 'old', amount: 100000 })];
  expect(
    projectTransactionBalances(s, tx({ id: 'old', amount: 100000, note: 'only note' }), 'old')
      .worsenedNegativeWallets,
  ).toEqual([]);
  expect(
    projectTransactionBalances(s, tx({ id: 'old', amount: 50000 }), 'old').worsenedNegativeWallets,
  ).toEqual([]);
  expect(
    projectTransactionBalances(s, tx({ id: 'new', amount: 1 })).worsenedNegativeWallets,
  ).toEqual([{ walletId: 'a', before: -100000, after: -100001 }]);
});
it('REG-0029 missing replacement and unsafe aggregate are rejected without mutation', () => {
  const s = fixture();
  const before = structuredClone(s);
  expect(() => projectTransactionBalances(s, tx({}), 'missing')).toThrow(/thay đổi/);
  expect(s).toEqual(before);
  s.wallets[0].openingBalance = Number.MAX_SAFE_INTEGER;
  expect(() => projectTransactionBalances(s, tx({ type: 'income', amount: 1 }))).toThrow(/an toàn/);
});
