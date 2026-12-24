// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach, it, expect, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { TransactionForm, type TransactionIntent } from '../../src/features/TransactionForm';
import { Commands } from '../../src/application/commands';
import { MoneyDB } from '../../src/infrastructure/db';
import { flushDrafts } from '../../src/infrastructure/drafts';
import { MoneyError } from '../../src/domain/model';
import { fixture, clock, tx } from '../fixture';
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
// Literal product labels are independent of the permissive shared selector and of production saveText.
const cases: [string, TransactionIntent, string, string][] = [
  ['expense', {}, 'Lưu chi tiêu', 'Lưu · 50.000\u00a0₫'],
  ['income', { type: 'income' }, 'Lưu thu nhập', 'Lưu thu nhập'],
  ['transfer', { type: 'transfer' }, 'Lưu chuyển tiền', 'Lưu chuyển tiền'],
  ['refund', { refund: tx({ id: 'original', amount: 100000 }) }, 'Lưu hoàn tiền', 'Lưu hoàn tiền'],
  ['edit', { edit: tx({ id: 'existing', amount: 40000 }) }, 'Lưu thay đổi', 'Lưu thay đổi'],
  ['bill', { obligationId: 'rent' }, 'Xác nhận đã trả', 'Xác nhận đã trả'],
  ['reserve', { reserveId: 'reserve' }, 'Lưu chuyển tiền', 'Lưu chuyển tiền'],
  [
    'adjustment edit',
    { edit: tx({ id: 'adjustment', type: 'adjustment', adjustmentSign: 1, amount: 40000 }) },
    'Lưu thay đổi',
    'Lưu thay đổi',
  ],
];
async function setup(intent: TransactionIntent) {
  const s = fixture();
  if (intent.refund) s.transactions = [intent.refund];
  if (intent.edit) s.transactions = [intent.edit];
  const db = new MoneyDB('save-labels-' + crypto.randomUUID());
  databases.push(db);
  const commands = new Commands(db, clock);
  await commands.replace(s);
  return { s, commands };
}
function mount(s: ReturnType<typeof fixture>, commands: Commands, intent: TransactionIntent) {
  render(
    <TransactionForm
      s={s}
      commands={commands}
      intent={intent}
      onSaved={() => {}}
      onDirty={() => {}}
    />,
  );
  return screen.getByRole('textbox', { name: 'Số tiền (đ)' });
}
it.each(cases)(
  'REG-0087 exact invalid and ready save labels: %s',
  async (_kind, intent, empty, ready) => {
    const { s, commands } = await setup(intent);
    const input = mount(s, commands, intent);
    fireEvent.change(input, { target: { value: '' } });
    const disabled = screen.getByRole('button', {
      name: intent.edit ? 'Lưu thay đổi giao dịch' : empty,
    });
    expect(disabled).toHaveTextContent(empty);
    expect(disabled).toBeDisabled();
    fireEvent.change(input, { target: { value: '50000' } });
    const button = screen.getByRole('button', {
      name: intent.edit ? 'Lưu thay đổi giao dịch' : ready,
    });
    expect(button.textContent).toBe(ready);
    expect(button).toBeEnabled();
  },
);
for (const state of ['pending', 'storage', 'unknown', 'committed'] as const)
  it.each(cases)('REG-0087 exact ' + state + ' save label: %s', async (_kind, intent) => {
    const { s, commands } = await setup(intent);
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    const write = vi.spyOn(commands, 'saveTransaction');
    if (state === 'pending')
      write.mockImplementation(async () => {
        await barrier;
        return 'synthetic';
      });
    else if (state === 'storage')
      write.mockRejectedValue(new MoneyError('storage', 'Synthetic storage failure'));
    else if (state === 'unknown')
      write.mockRejectedValue(new Error('Synthetic lost acknowledgement'));
    else {
      write.mockResolvedValue('synthetic');
      const original = Storage.prototype.removeItem;
      vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (
        this: Storage,
        key: string,
      ) {
        if (key.startsWith('money-draft:')) throw new Error('Synthetic cleanup denial');
        original.call(this, key);
      });
    }
    const input = mount(s, commands, intent);
    fireEvent.change(input, { target: { value: '50000' } });
    fireEvent.click(
      screen.getByRole('button', {
        name: intent.edit ? 'Lưu thay đổi giao dịch' : cases.find((c) => c[1] === intent)![3],
      }),
    );
    const label =
      state === 'pending'
        ? 'Đang lưu…'
        : state === 'committed'
          ? 'Hoàn tất giao dịch đã ghi'
          : 'Thử lại lưu';
    try {
      const button = await screen.findByRole('button', { name: label });
      expect(button.textContent).toBe(label);
      if (state === 'pending') expect(button).toBeDisabled();
      else expect(button).toBeEnabled();
    } finally {
      release();
      if (state === 'pending')
        await waitFor(() => expect(screen.queryByRole('button', { name: 'Đang lưu…' })).toBeNull());
    }
  });
