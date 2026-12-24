// @vitest-environment jsdom
import { transactionSaveName } from '../transaction-ui';
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { TransactionForm } from '../../src/features/TransactionForm';
import { EntityForm } from '../../src/features/EntityForms';
import { Commands } from '../../src/application/commands';
import { MoneyDB } from '../../src/infrastructure/db';
import { fixture, now, payload, tx } from '../fixture';
import { MoneyError } from '../../src/domain/model';
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
it('UX-007 UX-010 UX-011 UX-032 inputs reject invalid amounts and clear type-specific fields', () => {
  const c = new Commands(new MoneyDB('component'));
  render(
    <TransactionForm
      s={fixture()}
      commands={c}
      intent={{}}
      onSaved={() => {}}
      onDirty={() => {}}
    />,
  );
  const save = screen.getByRole('button', { name: transactionSaveName });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: 'Số tiền (đ)' }), {
    target: { value: '1.5' },
  });
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Chuyển ví' }));
  expect(screen.getByLabelText('Ví nhận')).toBeInTheDocument();
  expect(screen.queryByText('Tất cả danh mục')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Thu nhập' }));
  expect(screen.queryByLabelText('Ví nhận')).toBeNull();
  expect(screen.getByRole('button', { name: 'Lương' })).toBeInTheDocument();
});
it('UX-009 UX-034 failure retains draft and no success, quick double submit only once', async () => {
  const c = new Commands(new MoneyDB('component-fail'));
  const write = vi
    .spyOn(c, 'saveTransaction')
    .mockRejectedValue(new MoneyError('storage', 'Không đủ dung lượng'));
  const saved = vi.fn();
  render(
    <TransactionForm s={fixture()} commands={c} intent={{}} onSaved={saved} onDirty={() => {}} />,
  );
  fireEvent.change(screen.getByRole('textbox', { name: 'Số tiền (đ)' }), {
    target: { value: '50000' },
  });
  const save = screen.getByRole('button', { name: transactionSaveName });
  fireEvent.click(save);
  fireEvent.click(save);
  await screen.findByRole('alert');
  expect(write).toHaveBeenCalledTimes(1);
  expect(saved).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox', { name: 'Số tiền (đ)' })).toHaveValue('50.000');
  expect(JSON.parse(localStorage.getItem('money-draft:transaction')!).amount).toBe('50000');
});
it('EXT-0004 REG-0004 archived category/default and invalid draft repaired before quick expense', async () => {
  const s = fixture();
  s.categories[0].archivedAt = now;
  s.categories.push({ ...s.categories[0], id: 'active', name: 'Mới', archivedAt: undefined });
  s.settings.push({ key: 'defaultCategory', value: 'food' });
  localStorage.setItem(
    'money-draft:transaction',
    JSON.stringify({ categoryId: 'food', walletId: 'missing' }),
  );
  const c = new Commands(new MoneyDB('component-default'));
  render(<TransactionForm s={s} commands={c} intent={{}} onSaved={() => {}} onDirty={() => {}} />);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Mới' })).toHaveAttribute('aria-pressed', 'true'),
  );
  expect(screen.getByRole('button', { name: /^Ví\s/ })).toHaveTextContent('Ngân hàng');
});
it('EXT-0018 REG-0018 committed response lost then remount retries once; changed attempted payload conflicts', async () => {
  const db = new MoneyDB('component-lost-response-' + crypto.randomUUID()),
    c = new Commands(db);
  await c.replace(fixture());
  const realSave = c.saveTransaction.bind(c);
  const save = vi.spyOn(c, 'saveTransaction').mockImplementationOnce(async (...args) => {
    await realSave(...args);
    throw new MoneyError('storage', 'Synthetic response lost after commit');
  });
  const saved = vi.fn();
  const props = { s: fixture(), commands: c, intent: {}, onSaved: saved, onDirty: () => {} };
  let view = render(<TransactionForm {...props} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Số tiền (đ)' }), {
    target: { value: '50000' },
  });
  fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
  await screen.findByRole('alert');
  expect((await db.snapshot()).transactions).toHaveLength(1);
  const operationId = (await db.snapshot()).transactions[0].operationId;
  expect(JSON.parse(localStorage.getItem('money-draft:transaction')!).saveAttempted).toBe('true');
  view.unmount();
  view = render(<TransactionForm {...props} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Số tiền (đ)' }), {
    target: { value: '60000' },
  });
  fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
  await screen.findByRole('alert');
  expect((await db.snapshot()).transactions).toHaveLength(1);
  expect((await db.snapshot()).transactions[0].amount).toBe(50000);
  expect(saved).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox', { name: 'Số tiền (đ)' }), {
    target: { value: '50000' },
  });
  fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect((await db.snapshot()).transactions).toHaveLength(1);
  expect((await db.snapshot()).transactions[0].operationId).toBe(operationId);
  expect(save).toHaveBeenCalledTimes(3);
  expect(localStorage.getItem('money-draft:transaction')).toBeNull();
  view.unmount();
  db.close();
  await db.delete();
});

it.each(['templates', 'wishlist'] as const)(
  'EXT-0019 REG-0019 recovered entity create preserves metadata and links %s',
  async (store) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));
    const db = new MoneyDB('entity-lost-' + crypto.randomUUID()),
      c = new Commands(db);
    await c.replace(fixture());
    const realSave = c.saveEntity.bind(c);
    vi.spyOn(c, 'saveEntity').mockImplementationOnce(async (...args) => {
      await realSave(...args);
      throw new MoneyError('storage', 'Synthetic entity acknowledgment lost');
    });
    const saved = vi.fn();
    let s = await db.snapshot();
    const intent = { store };
    let view = render(
      <EntityForm
        s={s}
        p={s.periods[0]}
        commands={c}
        intent={intent}
        onSaved={saved}
        onDirty={() => {}}
      />,
    );
    fireEvent.change(screen.getByLabelText(store === 'templates' ? 'Tên' : 'Món đang cân nhắc'), {
      target: { value: 'Metadata recovery' },
    });
    fireEvent.change(
      screen.getByLabelText(store === 'templates' ? 'Số tiền dự kiến (đ)' : 'Giá dự kiến (đ)'),
      { target: { value: '100000' } },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await screen.findByRole('alert');
    s = await db.snapshot();
    expect(s[store]).toHaveLength(1);
    const original = { ...s[store][0] };
    view.unmount();
    vi.setSystemTime(new Date('2026-11-30T04:00:00.000Z'));
    if (store === 'wishlist')
      await c.saveTransaction(
        payload(tx({ wishlistId: original.id, amount: 50000 })),
        'purchase-before-retry',
      );
    s = await db.snapshot();
    view = render(
      <EntityForm
        s={s}
        p={s.periods[0]}
        commands={c}
        intent={intent}
        onSaved={saved}
        onDirty={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    const after = await db.snapshot();
    expect(after[store]).toHaveLength(1);
    if (store === 'templates') {
      expect(after.templates[0].startsOn).toBe('2026-12-01');
      expect(after.templates[0]).toEqual(original);
      expect(after.transactions).toHaveLength(0);
    } else {
      const wish = original as import('../../src/domain/model').Wish;
      expect(after.wishlist[0]).toMatchObject({
        createdAt: wish.createdAt,
        reviewAfter: wish.reviewAfter,
        status: 'purchased',
        transactionId: s.transactions[0].id,
      });
      expect(after.transactions).toEqual(s.transactions);
    }
    view.unmount();
    db.close();
    await db.delete();
  },
);
it.each(['grid', 'picker'] as const)(
  'EXT-0023 REG-0023 category defaults are identical via %s and explicit overrides persist',
  async (mode) => {
    const s = fixture();
    s.categories.push({
      ...s.categories[0],
      id: 'fixed',
      name: 'Tiền điện',
      defaultBudgetClass: 'fixed',
      defaultNecessity: 'discretionary',
    });
    const c = new Commands(new MoneyDB('category-ui-' + crypto.randomUUID()));
    const save = vi.spyOn(c, 'saveTransaction').mockResolvedValue('saved');
    render(
      <TransactionForm s={s} commands={c} intent={{}} onSaved={() => {}} onDirty={() => {}} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Tùy chọn khác/ }));
    expect(screen.getByLabelText('Mức cần thiết')).toHaveValue('essential');
    expect(screen.getByLabelText('Loại chi')).toHaveValue('flexible');
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Số tiền (đ)' }), {
      target: { value: '1234567' },
    });
    expect(screen.getByRole('textbox', { name: 'Số tiền (đ)' })).toHaveValue('1.234.567');
    expect(document.querySelector('.amount-preview')).toHaveTextContent(/^1\.234\.567\s₫$/);
    if (mode === 'grid') fireEvent.click(screen.getByRole('button', { name: 'Tiền điện' }));
    else {
      fireEvent.click(screen.getByRole('button', { name: 'Tất cả' }));
      fireEvent.click(screen.getAllByRole('button', { name: 'Tiền điện' }).at(-1)!);
    }
    fireEvent.click(screen.getByRole('button', { name: /Tùy chọn khác/ }));
    expect(screen.getByLabelText('Loại chi')).toHaveValue('fixed');
    expect(screen.getByLabelText('Mức cần thiết')).toHaveValue('discretionary');
    fireEvent.change(screen.getByLabelText('Loại chi'), { target: { value: 'flexible' } });
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }));
    fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][0]).toMatchObject({
      amount: 1234567,
      categoryId: 'fixed',
      budgetClass: 'flexible',
      necessity: 'discretionary',
    });
  },
);
