import { it, expect } from 'vitest';
import { periodFor, nextAnchor, daysBetween } from '../../src/domain/model';
it('TIME-001 complete exact November30 and December1 end-exclusive classification', () => {
  expect(periodFor('2026-11-30', 1)).toMatchObject({
    start: '2026-11-01',
    endExclusive: '2026-12-01',
  });
  expect(periodFor('2026-12-01', 1)).toMatchObject({
    start: '2026-12-01',
    endExclusive: '2027-01-01',
  });
});
it.each([
  { id: 'TIME-004', day: 30, jan: '2026-01-30', feb: '2026-02-28', mar: '2026-03-30' },
  { id: 'TIME-005', day: 29, jan: '2026-01-29', feb: '2026-02-28', mar: '2026-03-29' },
])('$id complete independent clamp/recovery anchor triplet', ({ day, jan, feb, mar }) => {
  expect(periodFor(jan, day)).toMatchObject({ start: jan, endExclusive: feb });
  expect(nextAnchor(feb, day)).toBe(mar);
  expect(periodFor(feb, day)).toMatchObject({ start: feb, endExclusive: mar });
});
it('TIME-006 complete December to January inclusive remaining-day oracle', () => {
  const p = periodFor('2026-12-31', 1);
  expect(p).toMatchObject({ start: '2026-12-01', endExclusive: '2027-01-01' });
  expect(daysBetween('2026-12-31', p.endExclusive)).toBe(1);
  expect(daysBetween('2026-12-01', p.endExclusive)).toBe(31);
});
