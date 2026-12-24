// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
const native = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
  open: vi.fn(),
  snapshot: vi.fn(),
  atomic: vi.fn(),
  download: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@capacitor/preferences', () => ({ Preferences: { get: native.get, set: native.set } }));
vi.mock('../../src/infrastructure/runtime', () => ({
  isNative: true,
  db: { open: native.open, snapshot: native.snapshot, atomic: native.atomic },
}));
vi.mock('../../src/infrastructure/backup', async (original) => ({
  ...(await original<typeof import('../../src/infrastructure/backup')>()),
  download: native.download,
}));
import App from '../../src/app/App';
import { MoneyDB } from '../../src/infrastructure/db';
import { Commands } from '../../src/application/commands';
import { initializeDrafts, readDraft } from '../../src/infrastructure/drafts';
import { fixture, tx, clock } from '../fixture';
let db: MoneyDB;
let prefs: Map<string, string>;
beforeEach(async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T03:00:00Z'));
  prefs = new Map();
  native.get.mockImplementation(async ({ key }: { key: string }) => ({
    value: prefs.get(key) ?? null,
  }));
  native.set.mockImplementation(async ({ key, value }: { key: string; value: string }) => {
    prefs.set(key, value);
  });
  native.download.mockResolvedValue(undefined);
  db = new MoneyDB('startup-recovery-' + crypto.randomUUID());
  const s = fixture();
  s.transactions = [tx({ id: 'recorded', amount: 50000 })];
  s.receipts = [{ id: 'attempted', resultId: 'recorded', fingerprint: 'sentinel' }];
  await new Commands(db, clock).replace(s);
  native.open.mockImplementation(() => db.open());
  native.snapshot.mockImplementation(() => db.snapshot());
  native.atomic.mockImplementation(db.atomic.bind(db));
});
afterEach(async () => {
  cleanup();
  db.close();
  await db.delete();
  localStorage.clear();
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it.each([
  '{',
  'null',
  '[]',
  '{"money-draft:transaction":123}',
  ...[
    '{',
    'null',
    '[]',
    '{"saveAttempted":true,"operationId":"attempted"}',
    '{"saveAttempted":"true","operationId":123}',
    '{"saveAttempted":"true"}',
  ].map((raw) => JSON.stringify({ 'money-draft:transaction': raw })),
])(
  'REG-0089 corrupt native draft %s allows backup without mutating ledger or raw draft',
  async (raw) => {
    prefs.set('money-draft-state-v1', raw);
    const before = await db.snapshot();
    render(<App />);
    await screen.findByRole('button', { name: 'Xuất backup dữ liệu' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Xuất backup dữ liệu' })).toBeEnabled(),
    );
    expect(screen.getByRole('heading', { name: 'Khôi phục truy cập dữ liệu' })).toBeVisible();
    expect(document.querySelector('.money-amount')).toBeVisible();
    expect(document.querySelector('.money-amount')?.textContent).toBe('50.000\u00a0₫');
    fireEvent.click(screen.getByRole('button', { name: 'Xuất backup dữ liệu' }));
    await waitFor(() => expect(native.download).toHaveBeenCalledTimes(1));
    expect(JSON.parse(native.download.mock.calls[0][0]).data).toEqual(before);
    expect(await db.snapshot()).toEqual(before);
    expect(prefs.get('money-draft-state-v1')).toBe(raw);
    expect(native.atomic).not.toHaveBeenCalled();
  },
);
it('REG-0089 quarantine requires successful backup and explicit review, preserves exact raw bytes and every receipt', async () => {
  const raw = '{"money-draft:transaction":"attempted operation unreadable';
  prefs.set('money-draft-state-v1', raw);
  const before = await db.snapshot();
  render(<App />);
  const recover = await screen.findByRole('button', { name: 'Giữ riêng bản nháp lỗi và tiếp tục' });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Xuất backup dữ liệu' })).toBeEnabled(),
  );
  expect(recover).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: /Tôi đã kiểm tra các giao dịch đã ghi/ }));
  expect(recover).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Xuất backup dữ liệu' }));
  await waitFor(() => expect(recover).toBeEnabled());
  fireEvent.click(recover);
  await screen.findByRole('heading', { name: 'Tổng quan' });
  expect(await db.snapshot()).toEqual(before);
  expect(prefs.get('money-draft-state-v1')).toBe('{}');
  expect(
    [...prefs].filter(([key]) => key.startsWith('money-draft-recovery:')).map(([, value]) => value),
  ).toEqual([raw]);
});
it('REG-0089 failed backup never enables dropping active draft', async () => {
  prefs.set('money-draft-state-v1', '{');
  native.download.mockRejectedValue(new Error('Synthetic file write denied'));
  render(<App />);
  await screen.findByRole('button', { name: 'Xuất backup dữ liệu' });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Xuất backup dữ liệu' })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole('checkbox', { name: /Tôi đã kiểm tra các giao dịch đã ghi/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Xuất backup dữ liệu' }));
  await waitFor(() => expect(native.download).toHaveBeenCalled());
  expect(screen.getByRole('button', { name: 'Giữ riêng bản nháp lỗi và tiếp tục' })).toBeDisabled();
  expect(prefs.get('money-draft-state-v1')).toBe('{');
});
it('REG-0089 valid attempted draft remains unchanged across retry initialization', async () => {
  const saved = JSON.stringify({
    amount: '50000',
    saveAttempted: 'true',
    operationId: 'attempted',
  });
  prefs.set('money-draft-state-v1', JSON.stringify({ 'money-draft:transaction': saved }));
  await initializeDrafts();
  expect(readDraft('money-draft:transaction')).toBe(saved);
  prefs.set('money-draft-state-v1', '[]');
  await expect(initializeDrafts()).rejects.toThrow();
  expect(readDraft('money-draft:transaction')).toBe(saved);
});
it('REG-0090 clock rollback keeps all stores read-only and exportable; correcting clock recovers', async () => {
  vi.setSystemTime(new Date('2026-11-29T03:00:00Z'));
  const before = await db.snapshot();
  render(<App />);
  await screen.findByRole('button', { name: 'Xuất backup dữ liệu' });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Xuất backup dữ liệu' })).toBeEnabled(),
  );
  expect(screen.getByRole('alert')).toHaveTextContent('ngày giờ');
  fireEvent.click(screen.getByRole('button', { name: 'Xuất backup dữ liệu' }));
  await waitFor(() => expect(native.download).toHaveBeenCalledTimes(1));
  expect(JSON.parse(native.download.mock.calls[0][0]).data).toEqual(before);
  expect(await db.snapshot()).toEqual(before);
  vi.setSystemTime(new Date('2026-11-30T03:00:00Z'));
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  await screen.findByRole('heading', { name: 'Tổng quan' });
  expect(await db.snapshot()).toEqual(before);
});
it.each(['quarantine-write', 'quarantine-readback', 'active-changed', 'active-write'])(
  'REG-0089 recovery failure %s preserves ledger and remains blocked',
  async (failure) => {
    const raw = '{';
    prefs.set('money-draft-state-v1', raw);
    const before = await db.snapshot();
    render(<App />);
    await screen.findByRole('button', { name: 'Xuất backup dữ liệu' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Xuất backup dữ liệu' })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Xuất backup dữ liệu' }));
    await screen.findByRole('status');
    fireEvent.click(screen.getByRole('checkbox', { name: /Tôi đã kiểm tra các giao dịch đã ghi/ }));
    const realSet = native.set.getMockImplementation()!,
      realGet = native.get.getMockImplementation()!;
    if (failure === 'quarantine-write')
      native.set.mockImplementation(async (options) => {
        if (options.key.startsWith('money-draft-recovery:'))
          throw new Error('Synthetic quarantine disk error');
        return realSet(options);
      });
    if (failure === 'quarantine-readback')
      native.get.mockImplementation(async (options) =>
        options.key.startsWith('money-draft-recovery:') ? { value: 'different' } : realGet(options),
      );
    if (failure === 'active-changed') {
      let activeReads = 0;
      native.get.mockImplementation(async (options) => {
        if (options.key === 'money-draft-state-v1' && ++activeReads === 2) {
          prefs.set(options.key, '[changed]');
        }
        return realGet(options);
      });
    }
    if (failure === 'active-write')
      native.set.mockImplementation(async (options) => {
        if (options.key === 'money-draft-state-v1')
          throw new Error('Synthetic active write denied');
        return realSet(options);
      });
    fireEvent.click(screen.getByRole('button', { name: 'Giữ riêng bản nháp lỗi và tiếp tục' }));
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    expect(await db.snapshot()).toEqual(before);
    expect(screen.queryByRole('heading', { name: 'Tổng quan' })).toBeNull();
    expect(prefs.get('money-draft-state-v1')).toBe(
      failure === 'active-changed' ? '[changed]' : raw,
    );
  },
);

it('REG-0089 invalid legacy localStorage draft is not migrated or replaced before recovery', async () => {
  const raw = JSON.stringify({ saveAttempted: 'true', operationId: 123 });
  localStorage.setItem('money-draft:transaction', raw);
  await expect(initializeDrafts()).rejects.toThrow();
  expect(localStorage.getItem('money-draft:transaction')).toBe(raw);
  expect(prefs.has('money-draft-state-v1')).toBe(false);
});

it.each(['TRUE', 'false', 'unexpected', ''])(
  'REG-0111 corrupt attempted marker %s cannot discard a committed operation ID',
  async (marker) => {
    const raw = JSON.stringify({
      'money-draft:transaction': JSON.stringify({
        amount: '50000',
        operationId: 'attempted',
        saveAttempted: marker,
      }),
    });
    prefs.set('money-draft-state-v1', raw);
    const before = await db.snapshot();
    render(<App />);
    await screen.findByRole('heading', { name: 'Khôi phục truy cập dữ liệu' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Xuất backup dữ liệu' })).toBeEnabled(),
    );
    expect(await db.snapshot()).toEqual(before);
    expect(before.transactions).toMatchObject([{ amount: 50000 }]);
    expect(before.receipts).toHaveLength(1);
    expect(prefs.get('money-draft-state-v1')).toBe(raw);
    expect(screen.queryByRole('button', { name: 'Thêm' })).toBeNull();
  },
);
it.each([-1, 1] as const)(
  'REG-0089 recovery shows exact adjustment sign %i without mutating ledger',
  async (adjustmentSign) => {
    const data = await db.snapshot();
    data.transactions = [tx({ id: 'recorded', type: 'adjustment', adjustmentSign, amount: 50000 })];
    await new Commands(db, clock).replace(data);
    prefs.set('money-draft-state-v1', '{');
    const before = await db.snapshot();
    render(<App />);
    await screen.findByRole('heading', { name: 'Khôi phục truy cập dữ liệu' });
    await waitFor(() => expect(document.querySelector('.money-amount')).toBeVisible());
    expect(document.querySelector('.money-amount')?.textContent).toBe(
      adjustmentSign === -1 ? '-50.000\u00a0₫' : '50.000\u00a0₫',
    );
    expect(screen.getByText('Điều chỉnh', { exact: true })).toBeVisible();
    expect(await db.snapshot()).toEqual(before);
  },
);
