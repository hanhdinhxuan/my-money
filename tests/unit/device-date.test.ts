import { it, expect } from 'vitest';
import { assertDeviceDate, DeviceDateError } from '../../src/application/device-date';
import { fixture, tx } from '../fixture';
it('REG-0090 clock guard distinguishes actual dates from legitimate future plan/audit dates', () => {
  const s = fixture();
  s.transactions = [tx({ createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z' })];
  s.periods.push({
    id: '2026-12-01',
    start: '2026-12-01',
    endExclusive: '2027-01-01',
    flexibleLimit: null,
  });
  s.obligations.push({
    id: 'future',
    periodId: '2026-12-01',
    name: 'Tương lai',
    plannedAmount: 100000,
    dueDate: '2026-12-15',
  });
  s.wishlist = [
    {
      id: 'future-wish',
      name: 'Chờ',
      estimatedAmount: 50000,
      createdAt: '2026-11-30T00:00:00Z',
      reviewAfter: '2027-01-01T00:00:00Z',
      status: 'pending',
    },
  ];
  expect(() => assertDeviceDate(s, '2026-11-30')).not.toThrow();
  expect(() => assertDeviceDate(s, '2026-11-29')).toThrow(DeviceDateError);
  s.transactions = [];
  s.wallets[0].openedOn = '2026-11-30';
  expect(() => assertDeviceDate(s, '2026-11-29')).toThrow(DeviceDateError);
});
