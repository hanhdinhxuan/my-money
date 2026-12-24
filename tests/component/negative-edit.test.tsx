// @vitest-environment jsdom
import { transactionSaveName } from '../transaction-ui';
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TransactionForm } from '../../src/features/TransactionForm';
import { Commands } from '../../src/application/commands';
import { MoneyDB } from '../../src/infrastructure/db';
import { balances, report } from '../../src/domain/finance';
import { fixture, clock, tx } from '../fixture';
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
async function setup(type: 'transfer' | 'expense') {
  const s = fixture();
  s.wallets[0].openingBalance = 1000000;
  s.wallets[1].openingBalance = 0;
  s.obligations = [];
  s.reserves = [];
  s.transactions = [
    tx(
      type === 'transfer'
        ? { id: 'existing', type: 'transfer', toWalletId: 'b', amount: 200000 }
        : { id: 'existing', amount: 600000 },
    ),
  ];
  const db = new MoneyDB('negative-edit-' + crypto.randomUUID());
  databases.push(db);
  const commands = new Commands(db, clock);
  await commands.replace(s);
  const saved = vi.fn();
  render(
    <TransactionForm
      s={s}
      commands={commands}
      intent={{ edit: s.transactions[0] }}
      onSaved={saved}
      onDirty={() => {}}
    />,
  );
  return { s, db, saved, commands };
}
it('LED-008 REG-0029 reverse existing transfer requires confirmation; cancel unchanged and confirm exact balances', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const { db, saved } = await setup('transfer');
  const before = await db.snapshot();
  expect([...balances(before).values()]).toEqual([800000, 200000]);
  fireEvent.change(screen.getByLabelText('Ví nguồn'), { target: { value: 'b' } });
  fireEvent.change(screen.getByLabelText('Ví nhận'), { target: { value: 'a' } });
  expect(screen.getByText('+400.000 ₫')).toBeInTheDocument();
  expect(screen.getByText('-400.000 ₫')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  expect(await db.snapshot()).toEqual(before);
  expect(saved).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  const after = await db.snapshot();
  expect([...balances(after).values()]).toEqual([1200000, -200000]);
  expect(after.transactions).toHaveLength(1);
  expect(after.transactions[0]).toMatchObject({
    id: 'existing',
    type: 'transfer',
    walletId: 'b',
    toWalletId: 'a',
    amount: 200000,
    revision: 2,
  });
  expect(after.receipts).toHaveLength(1);
  expect(report(after, after.periods[0])).toMatchObject({
    grossIncome: 0,
    grossExpense: 0,
    netExpense: 0,
  });
});
it('REG-0029 note-only expense edit does not falsely warn or change balance', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const { db, saved } = await setup('expense');
  fireEvent.change(screen.getByLabelText('Ghi chú (không bắt buộc)'), {
    target: { value: 'Chỉ sửa ghi chú' },
  });
  fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(confirm).not.toHaveBeenCalled();
  const after = await db.snapshot();
  expect(balances(after).get('a')).toBe(400000);
  expect(after.transactions).toHaveLength(1);
  expect(after.transactions[0]).toMatchObject({
    amount: 600000,
    note: 'Chỉ sửa ghi chú',
    revision: 2,
  });
  expect(report(after, after.periods[0]).grossExpense).toBe(600000);
});
it('REG-0029 REG-0038 fresh committed snapshot after lost response retries without double projection and changed payload still conflicts', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const s = fixture();
  s.wallets[0].openingBalance = 1000000;
  s.obligations = [];
  s.reserves = [];
  const db = new MoneyDB('negative-retry-' + crypto.randomUUID());
  databases.push(db);
  const commands = new Commands(db, clock);
  await commands.replace(s);
  const realSave = commands.saveTransaction.bind(commands);
  const write = vi.spyOn(commands, 'saveTransaction').mockImplementationOnce(async (...args) => {
    await realSave(...args);
    throw new Error('Synthetic lost acknowledgment after commit');
  });
  const saved = vi.fn();
  let view = render(
    <TransactionForm s={s} commands={commands} intent={{}} onSaved={saved} onDirty={() => {}} />,
  );
  fireEvent.change(screen.getByRole('textbox', { name: 'Số tiền (đ)' }), {
    target: { value: '600000' },
  });
  fireEvent.click(screen.getByRole('button', { name: /Tùy chọn khác/ }));
  fireEvent.change(screen.getByLabelText('Ngày'), { target: { value: commands.today() } });
  fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }));
  expect(screen.getByRole('button', { name: transactionSaveName })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
  await screen.findByRole('alert');
  expect(write).toHaveBeenCalledTimes(1);
  const committed = await db.snapshot();
  expect(committed.transactions).toHaveLength(1);
  expect(balances(committed).get('a')).toBe(400000);
  view.unmount();
  view = render(
    <TransactionForm
      s={committed}
      commands={commands}
      intent={{}}
      onSaved={saved}
      onDirty={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(confirm).not.toHaveBeenCalled();
  expect(await db.snapshot()).toEqual(committed);
  expect(write).toHaveBeenCalledTimes(2);
  view.unmount();
  // A recovered attempted draft with a changed payload must reach the command's fingerprint rejection.
  const operationId = committed.receipts.at(-1)!.id;
  localStorage.setItem(
    'money-draft:transaction',
    JSON.stringify({
      type: 'expense',
      amount: '700000',
      walletId: 'a',
      categoryId: 'food',
      date: clock.now().toISOString().slice(0, 10),
      note: '',
      budgetClass: 'flexible',
      necessity: 'essential',
      operationId,
      saveAttempted: 'true',
    }),
  );
  render(
    <TransactionForm
      s={committed}
      commands={commands}
      intent={{}}
      onSaved={saved}
      onDirty={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
  await screen.findByRole('alert');
  expect(confirm).not.toHaveBeenCalled();
  expect(saved).toHaveBeenCalledTimes(1);
  expect(write).toHaveBeenCalledTimes(3);
  expect(await db.snapshot()).toEqual(committed);
});
it('REG-0061 delayed save freezes fields and preserves the exact submitted operation', async () => {
  const { db, saved, commands } = await setup('expense');
  const form = screen.getByRole('button', { name: transactionSaveName }).closest('form')!;
  const input = screen.getByRole('textbox', { name: 'Số tiền (đ)' });
  // Delay the submitted command; assertions inspect the real repository after release.
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  const realSave = commands.saveTransaction.bind(commands);
  vi.spyOn(commands, 'saveTransaction').mockImplementation(async (...args) => {
    await barrier;
    return realSave(...args);
  });
  fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
  await waitFor(() => expect(form).toHaveAttribute('aria-busy', 'true'));
  expect(input).toBeDisabled();
  expect(screen.getByLabelText('Ghi chú (không bắt buộc)')).toBeDisabled();
  fireEvent.change(input, { target: { value: '700000' } });
  expect(input).toHaveValue('600.000');
  expect(saved).not.toHaveBeenCalled();
  release();
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect((await db.snapshot()).transactions[0]).toMatchObject({ amount: 600000, revision: 2 });
});

it('REG-0062 moving refund to another period discloses old-period overspend before any commit', async () => {
  const s = fixture();
  s.obligations = [];
  s.reserves = [];
  s.periods[0].flexibleLimit = 100000;
  s.periods.push({
    id: '2026-12-01',
    start: '2026-12-01',
    endExclusive: '2027-01-01',
    flexibleLimit: null,
  });
  const expense = tx({ id: 'expense', amount: 150000 }),
    refund = tx({ id: 'refund', type: 'refund', refundOf: 'expense', amount: 100000 });
  s.transactions = [expense, refund];
  const db = new MoneyDB('refund-warning-' + crypto.randomUUID());
  databases.push(db);
  const commands = new Commands(db, { now: () => new Date('2026-12-01T03:00:00.000Z') });
  await commands.replace(s);
  const saved = vi.fn();
  render(
    <TransactionForm
      s={s}
      commands={commands}
      intent={{ edit: refund }}
      onSaved={saved}
      onDirty={() => {}}
    />,
  );
  fireEvent.change(screen.getByLabelText('Ngày'), { target: { value: '2026-12-01' } });
  fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
  await screen.findByRole('heading', { name: 'Vượt ngân sách kỳ' });
  expect(screen.getByText(/Kỳ bắt đầu 01\/11\/2026/)).toHaveTextContent('150.000');
  expect(await db.snapshot()).toEqual(s);
  fireEvent.click(screen.getByRole('button', { name: 'Quay lại sửa' }));
  expect(await db.snapshot()).toEqual(s);
  expect(saved).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
  fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận ghi thực tế' }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect((await db.snapshot()).transactions.find((t) => t.id === 'refund')).toMatchObject({
    date: '2026-12-01',
    revision: 2,
  });
});
