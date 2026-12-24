// @vitest-environment jsdom
import { transactionSaveName } from '../transaction-ui';
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach, it, expect, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { TransactionForm } from '../../src/features/TransactionForm';
import { EntityForm } from '../../src/features/EntityForms';
import { Commands } from '../../src/application/commands';
import { MoneyDB } from '../../src/infrastructure/db';
import { flushDrafts } from '../../src/infrastructure/drafts';
import { fixture, clock, tx } from '../fixture';
import { balances } from '../../src/domain/finance';
const databases: MoneyDB[] = [];
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await flushDrafts();
  localStorage.clear();
  for (const db of databases.splice(0)) {
    db.close();
    await db.delete();
  }
});
function denyCleanup(key: string) {
  const original = Storage.prototype.removeItem;
  return vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (
    this: Storage,
    name: string,
  ) {
    if (name === key)
      throw new DOMException(
        'Synthetic cleanup denied after acknowledged commit',
        'QuotaExceededError',
      );
    return original.call(this, name);
  });
}
async function setup() {
  const s = fixture();
  s.obligations = [];
  s.reserves = [];
  const db = new MoneyDB('postcommit-' + crypto.randomUUID());
  databases.push(db);
  const commands = new Commands(db, clock);
  return { s, db, commands };
}
it.each(['create', 'edit'] as const)(
  'REG-0067 acknowledged transaction %s survives cleanup denial; truthful state and cleanup-only retry',
  async (mode) => {
    const { s, db, commands } = await setup();
    if (mode === 'edit') s.transactions = [tx({ id: 'existing', amount: 40000 })];
    await commands.replace(s);
    const write = vi.spyOn(commands, 'saveTransaction'),
      saved = vi.fn();
    const key = 'money-draft:' + (mode === 'edit' ? 'edit:existing' : 'transaction');
    const fault = denyCleanup(key);
    render(
      <TransactionForm
        s={s}
        commands={commands}
        intent={mode === 'edit' ? { edit: s.transactions[0] } : {}}
        onSaved={saved}
        onDirty={() => {}}
      />,
    );
    const input = screen.getByRole('textbox', { name: 'Số tiền (đ)' });
    fireEvent.change(input, { target: { value: '50000' } });
    fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
    const alert = await screen.findByRole('alert');
    const committed = await db.snapshot();
    expect(committed.transactions).toHaveLength(1);
    expect(committed.transactions[0]).toMatchObject({
      amount: 50000,
      revision: mode === 'edit' ? 2 : 1,
    });
    expect(balances(committed).get('a')).toBe(7950000);
    expect(committed.receipts).toHaveLength(1);
    expect(write).toHaveBeenCalledTimes(1);
    expect(saved).not.toHaveBeenCalled();
    expect(alert).toHaveTextContent('Đã lưu giao dịch');
    expect(alert).not.toHaveTextContent('Dữ liệu cũ được giữ nguyên');
    expect(input).toBeDisabled();
    fireEvent.change(input, { target: { value: '70000' } });
    expect(input).toHaveValue('50.000');
    fault.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: 'Hoàn tất giao dịch đã ghi' }));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(write).toHaveBeenCalledTimes(1);
    expect(await db.snapshot()).toEqual(committed);
    expect(localStorage.getItem(key)).toBeNull();
  },
);
it('REG-0067 acknowledged money entity cleanup retry never repeats the committed mutation', async () => {
  const { s, db, commands } = await setup();
  await commands.replace(s);
  const write = vi.spyOn(commands, 'saveEntity'),
    saved = vi.fn(),
    key = 'money-draft:entity:wallets:' + s.periods[0].id,
    fault = denyCleanup(key);
  render(
    <EntityForm
      s={s}
      p={s.periods[0]}
      commands={commands}
      intent={{ store: 'wallets' }}
      onSaved={saved}
      onDirty={() => {}}
    />,
  );
  fireEvent.change(screen.getByLabelText('Tên ví'), { target: { value: 'Ví đã ghi' } });
  fireEvent.change(screen.getByLabelText('Số dư đầu (đ)'), { target: { value: '1234567' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
  const alert = await screen.findByRole('alert');
  const committed = await db.snapshot();
  expect(committed.wallets).toHaveLength(3);
  expect(committed.wallets.find((w) => w.name === 'Ví đã ghi')).toMatchObject({
    openingBalance: 1234567,
  });
  expect(write).toHaveBeenCalledTimes(1);
  expect(saved).not.toHaveBeenCalled();
  expect(alert).toHaveTextContent('Đã lưu thay đổi');
  expect(screen.getByLabelText('Tên ví')).toBeDisabled();
  fault.mockRestore();
  fireEvent.click(screen.getByRole('button', { name: 'Hoàn tất thay đổi đã ghi' }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(write).toHaveBeenCalledTimes(1);
  expect(await db.snapshot()).toEqual(committed);
  expect(localStorage.getItem(key)).toBeNull();
});
it('REG-0068 entity input is frozen during delayed real save; newly typed unsent values cannot be discarded', async () => {
  const { s, db, commands } = await setup();
  await commands.replace(s);
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => {
      release = resolve;
    }),
    real = commands.saveEntity.bind(commands);
  vi.spyOn(commands, 'saveEntity').mockImplementation(async (...args) => {
    await barrier;
    return real(...args);
  });
  const saved = vi.fn();
  render(
    <EntityForm
      s={s}
      p={s.periods[0]}
      commands={commands}
      intent={{ store: 'wallets' }}
      onSaved={saved}
      onDirty={() => {}}
    />,
  );
  const name = screen.getByLabelText('Tên ví'),
    amount = screen.getByLabelText('Số dư đầu (đ)');
  fireEvent.change(name, { target: { value: 'Ví đã gửi' } });
  fireEvent.change(amount, { target: { value: '1234567' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
  try {
    await waitFor(() => expect(screen.getByRole('button', { name: 'Đang lưu…' })).toBeDisabled());
    expect(name).toBeDisabled();
    expect(amount).toBeDisabled();
    fireEvent.change(name, { target: { value: 'Không được sửa khi đang lưu' } });
    fireEvent.change(amount, { target: { value: '700000' } });
    expect(name).toHaveValue('Ví đã gửi');
    expect(amount).toHaveValue('1.234.567');
  } finally {
    release();
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  }
  expect((await db.snapshot()).wallets.find((w) => w.name === 'Ví đã gửi')).toMatchObject({
    openingBalance: 1234567,
  });
});
