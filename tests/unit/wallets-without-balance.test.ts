import { expect, it } from 'vitest';
import { balances, walletsWithoutBalance } from '../../src/domain/finance';
import { fixture, tx } from '../fixture';
const ids = (change: (s: ReturnType<typeof fixture>) => void) => {
  const s = fixture();
  s.wallets[0].openingBalance = 0;
  s.transactions = [tx({ id: 'spend', amount: 45000 })];
  change(s);
  const before = structuredClone(s);
  const result = [...walletsWithoutBalance(s)];
  expect(s).toEqual(before);
  return result;
};
it('a zero-opening spending wallet that only paid out counts as not entered; its ledger value is untouched', () => {
  expect(ids(() => {})).toEqual(['a']);
  const s = fixture();
  s.wallets[0].openingBalance = 0;
  s.transactions = [tx({ amount: 45000 })];
  expect(balances(s).get('a')).toBe(-45000);
});
it('any money received means the balance is real again, even when negative', () => {
  expect(ids((s) => s.transactions.push(tx({ id: 'in', type: 'income', amount: 1000 })))).toEqual(
    [],
  );
  expect(
    ids((s) =>
      s.transactions.push(tx({ id: 'fix', type: 'adjustment', adjustmentSign: -1, amount: 1000 })),
    ),
  ).toEqual([]);
  expect(
    ids((s) =>
      s.transactions.push(
        tx({ id: 'move', type: 'transfer', walletId: 'b', toWalletId: 'a', amount: 1000 }),
      ),
    ),
  ).toEqual([]);
});
it('moving money out of a wallet still needs a real balance, so total assets stay conserved', () => {
  expect(
    ids((s) =>
      s.transactions.push(
        tx({ id: 'out', type: 'transfer', walletId: 'a', toWalletId: 'b', amount: 1000 }),
      ),
    ),
  ).toEqual([]);
});
it('entered, protected, archived and untouched wallets are never treated as not entered', () => {
  expect(
    ids((s) => {
      s.wallets[0].openingBalance = 1000;
    }),
  ).toEqual([]);
  expect(
    ids((s) => {
      s.wallets[0].openingBalance = -1000;
    }),
  ).toEqual([]);
  expect(
    ids((s) => {
      s.wallets[0].protected = true;
    }),
  ).toEqual([]);
  expect(
    ids((s) => {
      s.wallets[0].archivedAt = '2026-11-30T00:00:00.000Z';
    }),
  ).toEqual([]);
  expect(
    ids((s) => {
      s.transactions = [];
    }),
  ).toEqual([]);
});
