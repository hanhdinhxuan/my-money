// @vitest-environment jsdom
import { transactionSaveName } from '../transaction-ui';
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { it, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { TransactionForm } from '../../src/features/TransactionForm';
import { Commands } from '../../src/application/commands';
import { MoneyDB } from '../../src/infrastructure/db';
import { fixture, clock } from '../fixture';
import {
  balances,
  obligationPaid,
  reserveFulfilled,
  report,
  overview,
} from '../../src/domain/finance';
const databases: MoneyDB[] = [];
afterEach(async () => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  for (const db of databases.splice(0)) {
    db.close();
    await db.delete();
  }
});
it('UXV-12 bill payment presets fixed linkage; category selection preserves it and commits once', async () => {
  const s = fixture();
  s.categories.push({ ...s.categories[0], id: 'housing', name: 'Nhà ở' });
  const db = new MoneyDB('v5-bill-' + crypto.randomUUID());
  databases.push(db);
  const commands = new Commands(db, clock);
  await commands.replace(s);
  const saved = vi.fn();
  render(
    <TransactionForm
      s={s}
      commands={commands}
      intent={{ obligationId: 'rent' }}
      onSaved={saved}
      onDirty={() => {}}
    />,
  );
  expect(screen.getByRole('textbox', { name: 'Số tiền (đ)' })).toHaveValue('3.000.000');
  expect(screen.getByLabelText('Loại chi')).toHaveValue('fixed');
  expect(screen.getByLabelText('Loại chi')).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Thu nhập' })).toBeNull();
  fireEvent.change(screen.getByRole('combobox', { name: 'Danh mục' }), {
    target: { value: 'housing' },
  });
  expect(screen.getByLabelText('Loại chi')).toHaveValue('fixed');
  const save = screen.getByRole('button', { name: transactionSaveName });
  fireEvent.click(save);
  fireEvent.click(save);
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  const after = await db.snapshot();
  expect(after.transactions).toHaveLength(1);
  expect(after.transactions[0]).toMatchObject({
    type: 'expense',
    amount: 3000000,
    categoryId: 'housing',
    budgetClass: 'fixed',
    obligationId: 'rent',
    walletId: 'a',
  });
  expect(obligationPaid(after, 'rent')).toBe(3000000);
  expect(balances(after).get('a')).toBe(5000000);
  expect(overview(after, after.periods[0], commands.today()).available).toBe(4000000);
});
it('UXV-13 reserve contribution presets liquid→protected, exact progress and no expense', async () => {
  const s = fixture();
  const db = new MoneyDB('v5-reserve-' + crypto.randomUUID());
  databases.push(db);
  const commands = new Commands(db, clock);
  await commands.replace(s);
  const saved = vi.fn();
  render(
    <TransactionForm
      s={s}
      commands={commands}
      intent={{ reserveId: 'reserve' }}
      onSaved={saved}
      onDirty={() => {}}
    />,
  );
  expect(screen.getByLabelText('Ví nguồn')).toHaveValue('a');
  expect(screen.getByLabelText('Ví nhận')).toHaveValue('b');
  expect(screen.getByRole('textbox', { name: 'Số tiền (đ)' })).toHaveValue('1.000.000');
  expect(screen.queryByRole('button', { name: 'Chi tiêu' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  const after = await db.snapshot();
  expect(after.transactions).toHaveLength(1);
  expect(after.transactions[0]).toMatchObject({
    type: 'transfer',
    amount: 1000000,
    walletId: 'a',
    toWalletId: 'b',
    reserveId: 'reserve',
  });
  expect([...balances(after).values()]).toEqual([7000000, 41000000]);
  expect(reserveFulfilled(after, 'reserve')).toBe(1000000);
  expect(report(after, after.periods[0])).toMatchObject({
    grossIncome: 0,
    grossExpense: 0,
    netExpense: 0,
  });
  expect(overview(after, after.periods[0], commands.today()).available).toBe(4000000);
});
