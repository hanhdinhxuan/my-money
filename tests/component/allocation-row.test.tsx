// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, it, expect } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { AllocationRow } from '../../src/components/AllocationRow';
afterEach(cleanup);
it.each([
  {
    name: 'unallocated',
    cap: 4500000,
    caps: [{ limit: 1500000 }],
    label: 'Chưa phân bổ',
    amount: '3.000.000\u00a0₫',
    danger: false,
  },
  {
    name: 'fully allocated',
    cap: 4500000,
    caps: [{ limit: 4500000 }],
    label: 'Chưa phân bổ',
    amount: '0\u00a0₫',
    danger: false,
  },
  {
    name: 'over budget',
    cap: 4500000,
    caps: [{ limit: 3000000 }, { limit: 2000000 }],
    label: 'Giới hạn danh mục vượt ngân sách',
    amount: '500.000\u00a0₫',
    danger: true,
  },
  {
    name: 'zero cap',
    cap: 0,
    caps: [{ limit: 50000 }],
    label: 'Giới hạn danh mục vượt ngân sách',
    amount: '50.000\u00a0₫',
    danger: true,
  },
  {
    name: 'null cap',
    cap: null,
    caps: [{ limit: 1500000 }, { limit: 500000 }],
    label: 'Tổng giới hạn danh mục',
    amount: '2.000.000\u00a0₫',
    danger: false,
  },
])(
  'REG-0088 AllocationRow renders $name with exact independent amount',
  ({ cap, caps, label, amount, danger }) => {
    const before = structuredClone(caps);
    const { container } = render(<AllocationRow cap={cap} caps={caps} />);
    expect(screen.getByText(label, { exact: true })).toBeVisible();
    expect(container.querySelector('.money-amount')).toBeVisible();
    expect(container.querySelector('.money-amount')?.textContent).toBe(amount);
    expect(container.querySelector('.danger') !== null).toBe(danger);
    expect(screen.queryByRole('status')).toBeNull();
    if (cap === null)
      expect(screen.getByText('Chưa đặt ngân sách chung', { exact: true })).toBeVisible();
    else expect(screen.queryByText('Chưa đặt ngân sách chung')).toBeNull();
    expect(caps).toEqual(before);
  },
);
it('REG-0088 AllocationRow unsafe aggregate exposes advisory status without a fabricated total', () => {
  const caps = Array.from({ length: 10000 }, () => ({ limit: 1000000000000 })),
    before = structuredClone(caps);
  const { container } = render(<AllocationRow cap={4500000} caps={caps} />);
  expect(screen.getByRole('status').textContent).toBe(
    'Không thể tính tổng giới hạn danh mục vì vượt giới hạn số an toàn. Các giới hạn này chỉ để tham khảo.',
  );
  expect(container.textContent).not.toContain('₫');
  expect(screen.queryByText('Chưa phân bổ')).toBeNull();
  expect(caps).toEqual(before);
});
