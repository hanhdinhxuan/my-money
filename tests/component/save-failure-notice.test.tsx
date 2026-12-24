// @vitest-environment jsdom
import { transactionSaveName } from '../transaction-ui';
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach, it, expect, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { TransactionForm } from '../../src/features/TransactionForm';
import { Commands } from '../../src/application/commands';
import { MoneyDB } from '../../src/infrastructure/db';
import { flushDrafts } from '../../src/infrastructure/drafts';
import { MoneyError } from '../../src/domain/model';
import { balances } from '../../src/domain/finance';
import { fixture, clock } from '../fixture';
const databases: MoneyDB[] = [];
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await flushDrafts().catch(() => undefined);
  localStorage.clear();
  for (const db of databases.splice(0)) {
    db.close();
    await db.delete();
  }
});
async function setup() {
  const s = fixture();
  s.obligations = [];
  s.reserves = [];
  const db = new MoneyDB('save-notice-' + crypto.randomUUID());
  databases.push(db);
  const commands = new Commands(db, clock);
  await commands.replace(s);
  return { s, db, commands };
}
function enter(s: ReturnType<typeof fixture>, commands: Commands, saved: () => void) {
  render(
    <TransactionForm s={s} commands={commands} intent={{}} onSaved={saved} onDirty={() => {}} />,
  );
  fireEvent.change(screen.getByRole('textbox', { name: 'Số tiền (đ)' }), {
    target: { value: '50000' },
  });
  fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
  return screen.findByRole('alert');
}

it('REG-0084 DOM-R01 unknown outcome after real commit is not called unsaved; retry records exactly one transaction', async () => {
  const { s, db, commands } = await setup();
  const real = commands.saveTransaction.bind(commands);
  const write = vi.spyOn(commands, 'saveTransaction').mockImplementationOnce(async (...args) => {
    await real(...args);
    throw new Error('Synthetic native commit acknowledged but bridge failed');
  });
  const saved = vi.fn();
  const alert = await enter(s, commands, saved);
  expect(alert).toHaveTextContent('Chưa xác nhận được kết quả lưu');
  expect(alert).not.toHaveTextContent('Chưa lưu được giao dịch');
  expect(alert).toHaveTextContent('không ghi trùng');
  expect(saved).not.toHaveBeenCalled();
  expect(JSON.parse(localStorage.getItem('money-draft:transaction')!).amount).toBe('50000');
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại lưu' }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(write).toHaveBeenCalledTimes(2);
  const after = await db.snapshot();
  expect(after.transactions).toHaveLength(1);
  expect(after.transactions[0]).toMatchObject({ amount: 50000 });
  expect(after.receipts).toHaveLength(1);
  expect(balances(after).get('a')).toBe(balances(s).get('a')! - 50000);
  expect(localStorage.getItem('money-draft:transaction')).toBeNull();
});
it('REG-0084 storage failure is definitely unsaved and offers same-operation retry', async () => {
  const { s, db, commands } = await setup();
  vi.spyOn(commands, 'saveTransaction').mockRejectedValueOnce(
    new MoneyError('storage', 'Không đủ dung lượng'),
  );
  const saved = vi.fn();
  const alert = await enter(s, commands, saved);
  expect(alert).toHaveTextContent('Chưa lưu được giao dịch');
  expect(alert).toHaveTextContent('Bản nháp được giữ để thử lại cùng thao tác.');
  expect(screen.getByRole('button', { name: 'Thử lại lưu' })).toBeEnabled();
  expect((await db.snapshot()).transactions).toHaveLength(0);
});
it('REG-0084 DOM-R03 conflict is unsaved without promising that an identical retry will work', async () => {
  const { s, db, commands } = await setup();
  vi.spyOn(commands, 'saveTransaction').mockRejectedValueOnce(
    new MoneyError('conflict', 'Dữ liệu đã thay đổi ở nơi khác.'),
  );
  const saved = vi.fn();
  const alert = await enter(s, commands, saved);
  expect(alert).toHaveTextContent('Chưa lưu được giao dịch');
  expect(alert).toHaveTextContent('Bản nháp vẫn được giữ trên thiết bị.');
  expect(alert).not.toHaveTextContent('thử lại cùng thao tác');
  expect(screen.queryByRole('button', { name: 'Thử lại lưu' })).toBeNull();
  expect((await db.snapshot()).transactions).toHaveLength(0);
});
it('REG-0084 DOM-R02 draft persistence failure does not claim the draft is stored on the device', async () => {
  const { s, db, commands } = await setup();
  const write = vi.spyOn(commands, 'saveTransaction');
  const original = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
    this: Storage,
    key: string,
    value: string,
  ) {
    if (key.startsWith('money-draft:'))
      throw new DOMException('Synthetic draft quota', 'QuotaExceededError');
    return original.call(this, key, value);
  });
  const saved = vi.fn();
  const alert = await enter(s, commands, saved);
  expect(alert).toHaveTextContent('Chưa lưu được giao dịch');
  expect(alert).toHaveTextContent('chỉ còn trong phiên này');
  expect(alert).not.toHaveTextContent('Bản nháp được giữ để thử lại');
  expect(write).not.toHaveBeenCalled();
  expect((await db.snapshot()).transactions).toHaveLength(0);
});

it('REG-0085 DOM-S01 changed amount after lost acknowledgement keeps receipt conflict outcome unknown', async () => {
  const { s, db, commands } = await setup();
  const real = commands.saveTransaction.bind(commands);
  const write = vi.spyOn(commands, 'saveTransaction').mockImplementationOnce(async (...args) => {
    await real(...args);
    throw new Error('Synthetic lost acknowledgement');
  });
  const saved = vi.fn();
  await enter(s, commands, saved);
  fireEvent.change(screen.getByRole('textbox', { name: 'Số tiền (đ)' }), {
    target: { value: '70000' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại lưu' }));
  await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('Operation ID đã dùng cho thao tác khác'),
  );
  const alert = screen.getByRole('alert');
  expect(alert).not.toHaveTextContent('Chưa lưu được giao dịch');
  expect(alert).toHaveTextContent('Chưa xác nhận được kết quả lưu');
  expect(alert).toHaveTextContent('có thể đã ghi');
  expect(alert).toHaveTextContent('kiểm tra danh sách giao dịch');
  expect(saved).not.toHaveBeenCalled();
  const after = await db.snapshot();
  expect(after.transactions).toHaveLength(1);
  expect(after.transactions[0]).toMatchObject({ amount: 50000 });
  expect(after.receipts).toHaveLength(1);
  expect(balances(after).get('a')).toBe(7950000);
});
it('REG-0090 lost acknowledgement then clock rollback never calls a committed operation unsaved', async () => {
  const { s, db, commands } = await setup(),
    real = commands.saveTransaction.bind(commands);
  vi.spyOn(commands, 'saveTransaction').mockImplementationOnce(async (...args) => {
    await real(...args);
    throw new Error('Synthetic lost acknowledgement');
  });
  const saved = vi.fn();
  await enter(s, commands, saved);
  const before = await db.snapshot();
  vi.spyOn(commands, 'today').mockReturnValue('2026-11-29');
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại lưu' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('ngày giờ'));
  expect(screen.getByRole('alert')).not.toHaveTextContent('Chưa lưu được giao dịch');
  expect(screen.getByRole('alert')).toHaveTextContent('Chưa xác nhận được kết quả lưu');
  expect(await db.snapshot()).toEqual(before);
  expect(before.transactions).toMatchObject([{ amount: 50000 }]);
  expect(before.receipts).toHaveLength(1);
});
