// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { EntityForm } from '../../src/features/EntityForms';
import { Commands } from '../../src/application/commands';
import { MoneyDB } from '../../src/infrastructure/db';
import { fixture, now } from '../fixture';
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
it('REG-0076 wishlist waits exactly48h from one injected clock instant despite1ms wall clock drift; edit keeps original timestamps', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(now));
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(now) + 1);
  let instant = now;
  const db = new MoneyDB('wishlist-clock-' + crypto.randomUUID());
  const c = new Commands(db, { now: () => new Date(instant) });
  await c.replace(fixture());
  const saved = vi.fn();
  let s = await db.snapshot();
  let view = render(
    <EntityForm
      s={s}
      p={s.periods[0]}
      commands={c}
      intent={{ store: 'wishlist' }}
      onSaved={saved}
      onDirty={() => {}}
    />,
  );
  fireEvent.change(screen.getByLabelText('Món đang cân nhắc'), {
    target: { value: 'Đồng hồ thử nghiệm' },
  });
  fireEvent.change(screen.getByLabelText('Giá dự kiến (đ)'), { target: { value: '1234567' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  s = await db.snapshot();
  expect(s.wishlist).toHaveLength(1);
  const original = s.wishlist[0];
  expect(original.createdAt).toBe(now);
  expect(Date.parse(original.reviewAfter) - Date.parse(original.createdAt)).toBe(172800000);
  expect(s.transactions).toEqual([]);
  expect(s.wallets).toEqual(fixture().wallets);
  view.unmount();
  instant = '2026-12-07T03:00:00.000Z';
  vi.setSystemTime(new Date('2027-01-01T00:00:00.000Z'));
  view = render(
    <EntityForm
      s={s}
      p={s.periods[0]}
      commands={c}
      intent={{ store: 'wishlist', id: original.id }}
      onSaved={saved}
      onDirty={() => {}}
    />,
  );
  fireEvent.change(screen.getByLabelText('Món đang cân nhắc'), {
    target: { value: 'Đổi tên sau bảy ngày' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
  const after = await db.snapshot();
  expect(after.wishlist[0]).toMatchObject({
    id: original.id,
    createdAt: original.createdAt,
    reviewAfter: original.reviewAfter,
    name: 'Đổi tên sau bảy ngày',
  });
  expect(after.transactions).toEqual([]);
  expect(after.wallets).toEqual(s.wallets);
  view.unmount();
  db.close();
  await db.delete();
});

it.each(['2026-11-23T03:00:00.000Z', '2026-12-07T03:00:00.000Z'])(
  'REG-0076 creation uses injected clock when wall clock is %s',
  async (wall) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(wall));
    const db = new MoneyDB('wishlist-injected-' + crypto.randomUUID());
    const c = new Commands(db, { now: () => new Date(now) });
    await c.replace(fixture());
    const saved = vi.fn(),
      s = await db.snapshot();
    const view = render(
      <EntityForm
        s={s}
        p={s.periods[0]}
        commands={c}
        intent={{ store: 'wishlist' }}
        onSaved={saved}
        onDirty={() => {}}
      />,
    );
    fireEvent.change(screen.getByLabelText('Món đang cân nhắc'), {
      target: { value: 'Clock độc lập' },
    });
    fireEvent.change(screen.getByLabelText('Giá dự kiến (đ)'), { target: { value: '100000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(saved).toHaveBeenCalledOnce());
    const after = await db.snapshot();
    expect(after.wishlist).toHaveLength(1);
    expect(after.wishlist[0]).toMatchObject({
      createdAt: '2026-11-30T03:00:00.000Z',
      reviewAfter: '2026-12-02T03:00:00.000Z',
      status: 'pending',
    });
    expect(after.transactions).toEqual([]);
    view.unmount();
    db.close();
    await db.delete();
  },
);
